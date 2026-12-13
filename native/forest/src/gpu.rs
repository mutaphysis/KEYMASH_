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
    /// where each uniform lies (in either stage's block, or both), worked out once: `set` runs for every shared
    /// value of every draw of every frame
    slots: Arc<Names<Vec<Slot>>>,
    /// the uniforms' names, by the index Bindings tracks them under, and where each one's bytes lie (block, from, to)
    members: Arc<Vec<String>>,
    spans: Arc<Vec<Vec<(usize, usize, usize)>>>,
    /// where its blocks' bytes live (every program's: the Shaders' one)
    uniforms: Arc<Uniforms>,
}

/// by uniform name, hashed with FNV-1a: the names are short, and `set` looks one up for every shared value of every
/// draw of every frame; the standard hasher (SipHash, made to withstand chosen keys) took most of its time
type Names<V> = HashMap<String, V, std::hash::BuildHasherDefault<Fnv>>;

#[derive(Default)]
struct Fnv(u64);

impl std::hash::Hasher for Fnv {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        let mut h = if self.0 == 0 { 0xcbf2_9ce4_8422_2325 } else { self.0 };
        for b in bytes {
            h = (h ^ *b as u64).wrapping_mul(0x0100_0000_01b3);
        }
        self.0 = h;
    }
}

/// a uniform in a block: its numbers at `offset`, `comps` to an element, `count` elements `stride` bytes apart
#[derive(Clone, Copy)]
struct Slot {
    block: usize,
    member: usize,
    offset: u32,
    comps: u32,
    count: u32,
    stride: u32,
    kind: Kind,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    F32,
    I32,
    U32,
}

impl Slot {
    /// member `m` of block `block` (`member`: its index among the program's names), from its WGSL type
    fn of(block: usize, member: usize, m: &Member) -> Slot {
        // an array's elements stride evenly over its size (std140: a vec4 apart)
        let (ty, count) = match m.ty.strip_prefix("array<").and_then(|t| t.strip_suffix('>')).and_then(|t| t.rsplit_once(", ")) {
            Some((el, n)) => (el, n.parse::<u32>().unwrap_or(1)),
            None => (m.ty.as_str(), 1),
        };
        let comps = if ty.starts_with("vec2") { 2 } else if ty.starts_with("vec3") { 3 } else if ty.starts_with("vec4") { 4 } else { 1 };
        let kind = if ty.contains("i32") { Kind::I32 } else if ty.contains("u32") { Kind::U32 } else { Kind::F32 };
        Slot { block, member, offset: m.offset, comps, count, stride: m.size / count, kind }
    }
}

/// the shaders tool's folder, and the programs and pipelines made from it, each made once: every slice draws with
/// the same ones, and making them anew (the WGSL parsed and checked, Metal compiling each pipeline) cost a new slice
/// some 80 ms on an M-series Mac, more on an Apple TV
pub struct Shaders {
    pub dir: PathBuf,
    programs: Mutex<HashMap<String, Program>>,
    pipelines: Mutex<HashMap<String, wgpu::RenderPipeline>>,
    /// the uniform blocks of every program made here
    pub uniforms: Arc<Uniforms>,
}

impl Shaders {
    pub fn new(dir: &Path) -> Shaders {
        Shaders { dir: dir.into(), programs: Default::default(), pipelines: Default::default(), uniforms: Default::default() }
    }

    /// program `name` (Program::load), made the first time it is asked for
    pub fn program(&self, device: &wgpu::Device, name: &str, unfilterable: &[&str]) -> Result<Program, String> {
        let mut programs = self.programs.lock().unwrap();
        if let Some(p) = programs.get(name) {
            return Ok(p.clone());
        }
        let p = Program::load(device, &self.dir, name, unfilterable, self.uniforms.clone())?;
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
    /// `uniforms`: where its blocks will live
    pub fn load(device: &wgpu::Device, dir: &Path, name: &str, unfilterable: &[&str], uniforms: Arc<Uniforms>) -> Result<Program, String> {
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
        let mut slots: Names<Vec<Slot>> = Names::default();
        let mut members = vec![];
        let mut spans: Vec<Vec<(usize, usize, usize)>> = vec![];
        for (k, b) in refl.blocks.values().enumerate() {
            for m in &b.members {
                let i = members.iter().position(|n| *n == m.name).unwrap_or_else(|| {
                    members.push(m.name.clone());
                    spans.push(vec![]);
                    members.len() - 1
                });
                slots.entry(m.name.clone()).or_default().push(Slot::of(k, i, m));
                spans[i].push((k, m.offset as usize, (m.offset + m.size) as usize));
            }
        }
        Ok(Program { name: name.into(), vs, fs, layout, pipeline_layout, refl, slots: Arc::new(slots), members: Arc::new(members), spans: Arc::new(spans), uniforms })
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

    /// what a draw with this program binds: its uniform blocks, each with a place of its own in the uniforms' buffers
    pub fn bindings(&self, device: &wgpu::Device) -> Bindings {
        let blocks = self
            .refl
            .blocks
            .values()
            .map(|b| {
                let size = b.size.max(16).next_multiple_of(16) as usize;
                (b.binding, vec![0u8; size], self.uniforms.place(device, size as u64))
            })
            .collect();
        Bindings { blocks, set: vec![false; self.members.len()] }
    }

    /// a bind group over `b`'s buffers and the textures by GLSL name; a texture the program reads must be given
    pub fn bind_group(&self, device: &wgpu::Device, b: &Bindings, textures: &HashMap<&str, (&wgpu::TextureView, &wgpu::Sampler)>) -> wgpu::BindGroup {
        let mut entries: Vec<wgpu::BindGroupEntry> = b.blocks.iter().map(|(binding, _, at)| wgpu::BindGroupEntry { binding: *binding, resource: at.binding() }).collect();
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
        let Some(slots) = self.slots.get(name) else { return };
        for s in slots {
            b.set[s.member] = true;
            let bytes = &mut b.blocks[s.block].1;
            for (k, v) in values.iter().enumerate().take((s.comps * s.count) as usize) {
                let (el, c) = (k as u32 / s.comps, k as u32 % s.comps);
                let at = (s.offset + el * s.stride + c * 4) as usize;
                let word = match s.kind {
                    Kind::F32 => (*v as f32).to_le_bytes(),
                    Kind::I32 => (*v as i32).to_le_bytes(),
                    Kind::U32 => (*v as u32).to_le_bytes(),
                };
                bytes[at..at + 4].copy_from_slice(&word);
            }
        }
    }

    /// into `b`, every uniform `from` has set (both this program's), as it holds it: the shared values set once
    /// into one, copied into many. What `b` holds besides stays
    pub fn copy_set(&self, b: &mut Bindings, from: &Bindings) {
        for (i, spans) in self.spans.iter().enumerate() {
            if !from.set[i] {
                continue;
            }
            b.set[i] = true;
            for &(k, x, y) in spans {
                b.blocks[k].1[x..y].copy_from_slice(&from.blocks[k].1[x..y]);
            }
        }
    }

    /// where its uniform blocks live: flush them before a submit that draws with it
    pub fn uniforms(&self) -> &Uniforms {
        &self.uniforms
    }

    /// the uniforms no `set` has reached yet: left at 0, which is seldom what a shader wants
    pub fn unset<'a>(&'a self, b: &'a Bindings) -> impl Iterator<Item = &'a String> {
        self.members.iter().zip(&b.set).filter(|(_, set)| !**set).map(|(n, _)| n)
    }
}

pub struct Bindings {
    /// per uniform block: its binding, its bytes, its place
    blocks: Vec<(u32, Vec<u8>, Place)>,
    /// which of the program's uniforms a `set` has reached (by Program::members)
    set: Vec<bool>,
}

impl Bindings {
    /// the uniform bytes into their place, for the next submit to take (Uniforms::flush)
    pub fn upload(&self) {
        for (_, bytes, at) in &self.blocks {
            at.write(bytes);
        }
    }
}

/// every program's uniform blocks, in a few large buffers, each block at a place of its own, bound there once. A frame
/// writes its blocks' bytes into a copy of their buffer here, and each buffer's changed span goes to the GPU in one
/// write before a submit (flush): a write per block had wgpu make and free a staging buffer for each, half the main
/// thread's frame. A place goes back to its buffer when its draw goes; a buffer is never made again or larger
#[derive(Default)]
pub struct Uniforms {
    chunks: Mutex<Vec<Arc<Chunk>>>,
}

/// a uniform buffer's bytes per chunk (a block larger gets a chunk of its own)
const CHUNK: u64 = 256 * 1024;

struct Chunk {
    buffer: wgpu::Buffer,
    state: Mutex<ChunkState>,
}

struct ChunkState {
    /// the buffer's bytes as they'll be
    bytes: Vec<u8>,
    /// the span written since the last flush
    dirty: Option<(usize, usize)>,
    /// the spans no block holds, in order, apart (offset, size)
    free: Vec<(u64, u64)>,
}

impl Uniforms {
    /// a place for a block of `size` bytes: the first free span that holds it, else a new buffer
    fn place(&self, device: &wgpu::Device, size: u64) -> Place {
        let size = size.next_multiple_of(device.limits().min_uniform_buffer_offset_alignment as u64);
        let mut chunks = self.chunks.lock().unwrap();
        for c in chunks.iter() {
            let mut st = c.state.lock().unwrap();
            if let Some(i) = st.free.iter().position(|f| f.1 >= size) {
                let at = st.free[i].0;
                st.free[i] = (at + size, st.free[i].1 - size);
                if st.free[i].1 == 0 {
                    st.free.remove(i);
                }
                return Place { chunk: c.clone(), offset: at, size };
            }
        }
        let len = CHUNK.max(size);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("uniforms"),
            size: len,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let free = if len > size { vec![(size, len - size)] } else { vec![] };
        let c = Arc::new(Chunk { buffer, state: Mutex::new(ChunkState { bytes: vec![0; len as usize], dirty: None, free }) });
        chunks.push(c.clone());
        Place { chunk: c, offset: 0, size }
    }

    /// what the blocks wrote since the last flush, to the GPU: a write per buffer, of its span that changed. Before
    /// every submit whose draws read uniforms
    pub fn flush(&self, queue: &wgpu::Queue) {
        for c in self.chunks.lock().unwrap().iter() {
            let mut st = c.state.lock().unwrap();
            if let Some((a, b)) = st.dirty.take() {
                queue.write_buffer(&c.buffer, a as u64, &st.bytes[a..b]);
            }
        }
    }
}

/// a uniform block's place in one of the Uniforms' buffers, its own until it is dropped
struct Place {
    chunk: Arc<Chunk>,
    offset: u64,
    size: u64,
}

impl Place {
    fn binding(&self) -> wgpu::BindingResource<'_> {
        wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer: &self.chunk.buffer, offset: self.offset, size: wgpu::BufferSize::new(self.size) })
    }

    /// `bytes` here (no further than the place): the span marked to go with the next flush, unless nothing changed
    fn write(&self, bytes: &[u8]) {
        let a = self.offset as usize;
        let b = a + bytes.len().min(self.size as usize);
        let mut st = self.chunk.state.lock().unwrap();
        if st.bytes[a..b] == bytes[..b - a] {
            return;
        }
        st.bytes[a..b].copy_from_slice(&bytes[..b - a]);
        st.dirty = Some(st.dirty.map_or((a, b), |(x, y)| (x.min(a), y.max(b))));
    }
}

impl Drop for Place {
    /// back to its buffer's free spans, joined with the ones beside it
    fn drop(&mut self) {
        let mut st = self.chunk.state.lock().unwrap();
        let free = &mut st.free;
        let i = free.partition_point(|f| f.0 < self.offset);
        free.insert(i, (self.offset, self.size));
        if i + 1 < free.len() && free[i].0 + free[i].1 == free[i + 1].0 {
            free[i].1 += free[i + 1].1;
            free.remove(i + 1);
        }
        if i > 0 && free[i - 1].0 + free[i - 1].1 == free[i].0 {
            free[i - 1].1 += free[i].1;
            free.remove(i);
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
