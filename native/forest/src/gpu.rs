//! Programs on wgpu, as src/engine/gl.ts has them on WebGL: a program's stages and what it reads come from the
//! `shaders` tool (`<name>.vert.wgsl`, `.frag.wgsl`, `<name>.json`); uniforms are set by name, whichever stage's block
//! holds them; a texture is bound by its GLSL name with the sampler beside it.
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Deserialize;

#[derive(Deserialize)]
struct Reflection {
    blocks: BTreeMap<String, Block>,
    textures: BTreeMap<String, TextureRef>,
}

#[derive(Deserialize)]
struct Block {
    binding: u32,
    size: u32,
    members: Vec<Member>,
}

#[derive(Deserialize)]
struct Member {
    name: String,
    offset: u32,
    ty: String,
    size: u32,
}

#[derive(Deserialize)]
struct TextureRef {
    binding: u32,
    sampler: Option<u32>,
    dim: String,
    kind: String,
}

/// a program: its stages, what it reads and how; a clone is the same program (every slice draws with the one)
#[derive(Clone)]
pub struct Program {
    pub name: String,
    vs: wgpu::ShaderModule,
    fs: wgpu::ShaderModule,
    layout: wgpu::BindGroupLayout,
    pipeline_layout: wgpu::PipelineLayout,
    refl: Arc<Reflection>,
}

/// the shaders tool's folder, and the programs and pipelines made from it, each made once: every slice draws with
/// the same ones, and making them anew (the WGSL parsed and checked, Metal compiling each pipeline) cost a new slice
/// some 80 ms on an M-series Mac, more on an Apple TV
pub struct Shaders {
    pub dir: PathBuf,
    programs: Mutex<HashMap<String, Program>>,
    pipelines: Mutex<HashMap<String, wgpu::RenderPipeline>>,
}

impl Shaders {
    pub fn new(dir: &Path) -> Shaders {
        Shaders { dir: dir.into(), programs: Default::default(), pipelines: Default::default() }
    }

    /// program `name` (Program::load), made the first time it is asked for
    pub fn program(&self, device: &wgpu::Device, name: &str, unfilterable: &[&str]) -> Result<Program, String> {
        let mut programs = self.programs.lock().unwrap();
        if let Some(p) = programs.get(name) {
            return Ok(p.clone());
        }
        let p = Program::load(device, &self.dir, name, unfilterable)?;
        programs.insert(name.into(), p.clone());
        Ok(p)
    }

    /// `p`'s pipeline as Program::pipeline makes it, made the first time one so is asked for
    pub fn pipeline(
        &self,
        device: &wgpu::Device,
        p: &Program,
        format: wgpu::TextureFormat,
        buffers: &[Option<wgpu::VertexBufferLayout>],
        blend: Option<wgpu::BlendState>,
        target: bool,
        depth_stencil: Option<wgpu::DepthStencilState>,
    ) -> wgpu::RenderPipeline {
        let key = format!("{} {format:?} {target} {blend:?} {depth_stencil:?} {buffers:?}", p.name);
        let mut pipelines = self.pipelines.lock().unwrap();
        pipelines.entry(key).or_insert_with(|| p.pipeline(device, format, buffers, blend, target, depth_stencil)).clone()
    }
}

impl Program {
    /// `unfilterable`: textures of 32-bit floats (read with texelFetch), which most GPUs can't filter
    pub fn load(device: &wgpu::Device, dir: &Path, name: &str, unfilterable: &[&str]) -> Result<Program, String> {
        let read = |f: String| std::fs::read_to_string(dir.join(&f)).map_err(|e| format!("{f}: {e} (cargo run -p shaders)"));
        let refl: Arc<Reflection> = Arc::new(serde_json::from_str(&read(format!("{name}.json"))?).map_err(|e| e.to_string())?);
        let module = |stage: &str| -> Result<wgpu::ShaderModule, String> {
            let src = read(format!("{name}.{stage}.wgsl"))?;
            Ok(device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(&format!("{name}.{stage}")),
                source: wgpu::ShaderSource::Wgsl(src.into()),
            }))
        };
        let (vs, fs) = (module("vert")?, module("frag")?);
        let both = wgpu::ShaderStages::VERTEX_FRAGMENT;
        let mut entries: Vec<wgpu::BindGroupLayoutEntry> = refl
            .blocks
            .values()
            .map(|b| wgpu::BindGroupLayoutEntry {
                binding: b.binding,
                visibility: both,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            })
            .collect();
        for (tname, t) in &refl.textures {
            let filterable = !unfilterable.contains(&tname.as_str());
            let sample_type = match t.kind.as_str() {
                "Sint" => wgpu::TextureSampleType::Sint,
                "Uint" => wgpu::TextureSampleType::Uint,
                _ => wgpu::TextureSampleType::Float { filterable },
            };
            let view_dimension = match t.dim.as_str() {
                "D2Array" => wgpu::TextureViewDimension::D2Array,
                "D3" => wgpu::TextureViewDimension::D3,
                "Cube" => wgpu::TextureViewDimension::Cube,
                _ => wgpu::TextureViewDimension::D2,
            };
            entries.push(wgpu::BindGroupLayoutEntry {
                binding: t.binding,
                visibility: both,
                ty: wgpu::BindingType::Texture { sample_type, view_dimension, multisampled: false },
                count: None,
            });
            if let Some(s) = t.sampler {
                let kind = if filterable { wgpu::SamplerBindingType::Filtering } else { wgpu::SamplerBindingType::NonFiltering };
                entries.push(wgpu::BindGroupLayoutEntry { binding: s, visibility: both, ty: wgpu::BindingType::Sampler(kind), count: None });
            }
        }
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(name), entries: &entries });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some(name),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        Ok(Program { name: name.into(), vs, fs, layout, pipeline_layout, refl })
    }

    /// a pipeline drawing this program into `format`, its vertices from `buffers`; `target`: into a texture something
    /// reads again, whose rows it then stores bottom-up as WebGL does (the shaders tool's FLIP_Y), not onto the screen
    pub fn pipeline(
        &self,
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        buffers: &[Option<wgpu::VertexBufferLayout>],
        blend: Option<wgpu::BlendState>,
        target: bool,
        depth_stencil: Option<wgpu::DepthStencilState>,
    ) -> wgpu::RenderPipeline {
        let flip: &[(&str, f64)] = if target { &[("FLIP_Y", -1.0)] } else { &[] };
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(&self.name),
            layout: Some(&self.pipeline_layout),
            vertex: wgpu::VertexState {
                module: &self.vs,
                entry_point: Some("main"),
                compilation_options: wgpu::PipelineCompilationOptions { constants: flip, ..Default::default() },
                buffers,
            },
            fragment: Some(wgpu::FragmentState {
                module: &self.fs,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        })
    }

    /// what a draw with this program binds: its uniform blocks' bytes and buffers
    pub fn bindings(&self, device: &wgpu::Device) -> Bindings {
        let blocks = self
            .refl
            .blocks
            .values()
            .map(|b| {
                let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some(&self.name),
                    size: b.size.max(16).next_multiple_of(16) as u64,
                    usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                (b.binding, vec![0u8; buffer.size() as usize], buffer)
            })
            .collect();
        Bindings { blocks, unset: self.refl.blocks.values().flat_map(|b| b.members.iter().map(|m| m.name.clone())).collect() }
    }

    /// a bind group over `b`'s buffers and the textures by GLSL name; a texture the program reads must be given
    pub fn bind_group(&self, device: &wgpu::Device, b: &Bindings, textures: &HashMap<&str, (&wgpu::TextureView, &wgpu::Sampler)>) -> wgpu::BindGroup {
        let mut entries: Vec<wgpu::BindGroupEntry> =
            b.blocks.iter().map(|(binding, _, buf)| wgpu::BindGroupEntry { binding: *binding, resource: buf.as_entire_binding() }).collect();
        for (name, t) in &self.refl.textures {
            let Some((view, sampler)) = textures.get(name.as_str()) else {
                panic!("{}: no texture {name}", self.name);
            };
            entries.push(wgpu::BindGroupEntry { binding: t.binding, resource: wgpu::BindingResource::TextureView(view) });
            if let Some(s) = t.sampler {
                entries.push(wgpu::BindGroupEntry { binding: s, resource: wgpu::BindingResource::Sampler(sampler) });
            }
        }
        device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some(&self.name), layout: &self.layout, entries: &entries })
    }

    /// sets uniform `name` in `b` from numbers (ints where the GLSL has ints); a name neither stage declares is
    /// ignored, as the shared values are given to every program (src/engine/gl.ts's `use(shared, own)`)
    pub fn set(&self, b: &mut Bindings, name: &str, values: &[f64]) {
        for (block, (_, bytes, _)) in self.refl.blocks.values().zip(b.blocks.iter_mut()) {
            let Some(m) = block.members.iter().find(|m| m.name == name) else { continue };
            b.unset.remove(name);
            // an array's elements stride evenly over its size (std140: a vec4 apart)
            let (ty, count) = match m.ty.strip_prefix("array<").and_then(|t| t.strip_suffix('>')).and_then(|t| t.rsplit_once(", ")) {
                Some((el, n)) => (el.to_string(), n.parse::<u32>().unwrap_or(1)),
                None => (m.ty.clone(), 1),
            };
            let comps = if ty.starts_with("vec2") { 2 } else if ty.starts_with("vec3") { 3 } else if ty.starts_with("vec4") { 4 } else { 1 };
            let int = ty.contains("i32");
            let uint = ty.contains("u32");
            let stride = m.size / count;
            for (k, v) in values.iter().enumerate().take((comps * count) as usize) {
                let (el, c) = (k as u32 / comps, k as u32 % comps);
                let at = (m.offset + el * stride + c * 4) as usize;
                let word = if int {
                    (*v as i32).to_le_bytes()
                } else if uint {
                    (*v as u32).to_le_bytes()
                } else {
                    (*v as f32).to_le_bytes()
                };
                bytes[at..at + 4].copy_from_slice(&word);
            }
        }
    }

    /// the uniforms no `set` has reached yet: left at 0, which is seldom what a shader wants
    pub fn unset<'a>(&self, b: &'a Bindings) -> impl Iterator<Item = &'a String> {
        b.unset.iter()
    }
}

pub struct Bindings {
    blocks: Vec<(u32, Vec<u8>, wgpu::Buffer)>,
    unset: std::collections::BTreeSet<String>,
}

impl Bindings {
    /// the uniform bytes to the GPU, before a draw
    pub fn upload(&self, queue: &wgpu::Queue) {
        for (_, bytes, buf) in &self.blocks {
            queue.write_buffer(buf, 0, bytes);
        }
    }
}

/// a picture as gl.ts uploads one: RGBA8 (not sRGB: WebGL samples the bytes as they are), its mip chain made here
/// (WebGL's generateMipmap), one or more layers of one size
pub fn picture(device: &wgpu::Device, queue: &wgpu::Queue, name: &str, layers: &[image::RgbaImage]) -> wgpu::Texture {
    let (w, h) = layers[0].dimensions();
    let levels = 32 - w.max(h).leading_zeros();
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(name),
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: layers.len() as u32 },
        mip_level_count: levels,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: Some(if layers.len() > 1 { wgpu::TextureViewDimension::D2Array } else { wgpu::TextureViewDimension::D2 }),
    });
    for (z, img) in layers.iter().enumerate() {
        let mut level = img.clone();
        for mip in 0..levels {
            let (lw, lh) = level.dimensions();
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &tex, mip_level: mip, origin: wgpu::Origin3d { x: 0, y: 0, z: z as u32 }, aspect: Default::default() },
                &level,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4 * lw), rows_per_image: Some(lh) },
                wgpu::Extent3d { width: lw, height: lh, depth_or_array_layers: 1 },
            );
            level = image::imageops::resize(&level, (lw / 2).max(1), (lh / 2).max(1), image::imageops::FilterType::Triangle);
        }
    }
    tex
}

/// gl.ts's wraps: 'clamp', 'repeat', 'mirror'; trilinear, as LINEAR_MIPMAP_LINEAR
pub fn sampler(device: &wgpu::Device, wrap_s: &str, wrap_t: &str) -> wgpu::Sampler {
    let mode = |w: &str| match w {
        "repeat" => wgpu::AddressMode::Repeat,
        "mirror" => wgpu::AddressMode::MirrorRepeat,
        _ => wgpu::AddressMode::ClampToEdge,
    };
    device.create_sampler(&wgpu::SamplerDescriptor {
        address_mode_u: mode(wrap_s),
        address_mode_v: mode(wrap_t),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::MipmapFilterMode::Linear,
        ..Default::default()
    })
}

/// nearest and unfiltered: for textures read exactly (texelFetch), which WebGL leaves at NEAREST
pub fn nearest(device: &wgpu::Device) -> wgpu::Sampler {
    device.create_sampler(&wgpu::SamplerDescriptor::default())
}
