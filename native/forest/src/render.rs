//! The picture, a layer at a time as render.ts draws it. So far the forest floor alone (layers/ground.ts): the
//! moss-and-soil strip along the curve, the soil horizons below, their bend baked once per ground (soilbend.frag).
//! The light, sky and wind come as the web's shared uniforms (`Common`) until the climate is ported.
use std::collections::HashMap;
use std::path::Path;

use crate::floor::{self, Floor, COL, COLS, MARGIN, STRIDE};
use crate::ground::{Terrain, SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS, WORLD};
use crate::gpu::{self, Bindings, Program};

/// the shared uniforms by name (layer.ts Shared), as numbers
pub type Common = HashMap<String, Vec<f64>>;

/// the soil horizons' hex grid (space.ts HORIZON)
const HEX_K: f64 = 3.4641016;
const HEX_PATCH: f64 = 1.0;
/// the strip gives way to the soil from v FADE[0] to FADE[1], the line rising and dipping by up to FADE[2] / 2
const FADE: [f64; 3] = [0.6, 0.98, 0.5];

/// the hex vertices the floor's mesh can reach (layers/ground.ts BEND): the first, and how many either way
fn bend_grid() -> ([i32; 2], u32, u32) {
    let k = HEX_K / HEX_PATCH / SOIL_TILE;
    let (mut i0, mut j0, mut i1, mut j1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for x in [WORLD.x0 - MARGIN - SOIL_TILE, WORLD.x1 + MARGIN + SOIL_TILE] {
        for y in [WORLD.bottom - SOIL_TILE, WORLD.top + SOIL_TILE] {
            let (sx, sy) = (x * k, -y * k);
            let (i, j) = (sx - 0.57735027 * sy, 1.15470054 * sy);
            (i0, j0, i1, j1) = (i0.min(i), j0.min(j), i1.max(i), j1.max(j));
        }
    }
    let at = [i0.floor() as i32 - 1, j0.floor() as i32 - 1];
    (at, (i1.ceil() as i32 + 2 - at[0]) as u32, (j1.ceil() as i32 + 2 - at[1]) as u32)
}

pub struct Pictures {
    pub ground: image::RgbaImage,
    pub soils: Vec<image::RgbaImage>,
}

impl Pictures {
    /// the strip and the four soil horizons from the mode's assets folder
    pub fn load(assets: &Path) -> Result<Pictures, String> {
        let open = |f: &str| image::open(assets.join(f)).map(|i| premultiply(i.to_rgba8())).map_err(|e| format!("{f}: {e}"));
        Ok(Pictures { ground: open("tex-ground.webp")?, soils: (0..4).map(|i| open(&format!("tex-soil-{i}.webp"))).collect::<Result<_, _>>()? })
    }
}

/// as the web decodes every picture (assets.ts: premultiplyAlpha 'premultiply'): the shaders take its colours
/// premultiplied, and the mip chain is made from them, so a clear texel's colour never bleeds into an edge
fn premultiply(mut img: image::RgbaImage) -> image::RgbaImage {
    for p in img.pixels_mut() {
        let a = p[3] as u32;
        for c in 0..3 {
            p[c] = ((p[c] as u32 * a + 127) / 255) as u8;
        }
    }
    img
}

pub struct Renderer {
    ground: Program,
    ground_pipe: wgpu::RenderPipeline,
    ground_bind: Bindings,
    ground_group: wgpu::BindGroup,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    count: u32,
    bend_at: [i32; 2],
    pub terrain: Terrain,
    pub common: Common,
    /// the camera: centre x, y; half width, half height, in view units
    pub cam: [f64; 4],
}

impl Renderer {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        shaders: &Path,
        pictures: &Pictures,
        terrain: Terrain,
        mut common: Common,
    ) -> Result<Renderer, String> {
        // what the ground's kind and its slice set in the shared values (layers/ground.ts GroundKind, slice.ts)
        common.insert("uCellSeed".into(), vec![0.0]);
        common.insert("uGroundCols".into(), vec![WORLD.x0 - MARGIN, COL]);
        common.insert("uMossV".into(), vec![STRIP_MOSS]);
        common.insert("uLift".into(), vec![STRIP_LIFT * STRIP_H]);
        common.insert("uSoilTile".into(), vec![SOIL_TILE]);
        common.insert("uBands".into(), terrain.bands.to_vec());
        common.insert("uDrift".into(), terrain.drift.to_vec());

        let strip = gpu::picture(device, queue, "strip", std::slice::from_ref(&pictures.ground));
        let soil = gpu::picture(device, queue, "soil", &pictures.soils);
        // no canopy yet: a shade map that shades nothing (red: the sky's light left, green: what shows)
        let shade = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shade"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            shade.as_image_copy(),
            &[255, 255, 0, 255],
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: None },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
        );
        let (bend_at, bw, bh) = bend_grid();
        let bend = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("soil bend"),
            size: wgpu::Extent3d { width: bw, height: bh, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let views = |t: &wgpu::Texture| t.create_view(&Default::default());
        let (strip_v, soil_v, shade_v, bend_v) = (views(&strip), views(&soil), views(&shade), views(&bend));
        let (clamp, repeat, near) = (gpu::sampler(device, "clamp", "clamp"), gpu::sampler(device, "repeat", "repeat"), gpu::nearest(device));
        let textures: HashMap<&str, (&wgpu::TextureView, &wgpu::Sampler)> = HashMap::from([
            ("uStrip", (&strip_v, &clamp)),
            ("uSoil", (&soil_v, &repeat)),
            ("uShadeMap", (&shade_v, &clamp)),
            ("uSoilBend", (&bend_v, &near)),
        ]);

        // the soil's bend, baked once per ground: a texel a hex vertex (soilbend.frag)
        let bake = Program::load(device, shaders, "soilBend", &[])?;
        let bake_pipe = bake.pipeline(device, wgpu::TextureFormat::Rgba8Unorm, &[], None);
        let mut bake_bind = bake.bindings(device);
        for (k, v) in &common {
            bake.set(&mut bake_bind, k, v);
        }
        bake.set(&mut bake_bind, "uSoilBendAt", &[bend_at[0] as f64, bend_at[1] as f64]);
        bake_bind.upload(queue);
        // soil.glsl declares the bend it reads, so the bake declares it too, while drawing into it: WebGL lets that
        // pass while nothing reads it, wgpu doesn't. The shade texel stands in
        let mut bake_textures = textures.clone();
        bake_textures.insert("uSoilBend", (&shade_v, &near));
        let bake_group = bake.bind_group(device, &bake_bind, &bake_textures);
        let mut enc = device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("soil bend"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &bend_v,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&bake_pipe);
            pass.set_bind_group(0, &bake_group, &[]);
            pass.draw(0..3, 0..1);
        }
        queue.submit([enc.finish()]);

        let ground = Program::load(device, shaders, "ground", &[])?;
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32, 3 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let ground_pipe = // premultiplied, as render.ts blends every layer: ONE, ONE_MINUS_SRC_ALPHA
        ground.pipeline(device, format, &[Some(layout)], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING));
        let ground_bind = ground.bindings(device);
        let ground_group = ground.bind_group(device, &ground_bind, &textures);
        let vbo = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("floor"),
            size: (COLS * 3 * STRIDE * 4) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let idx = floor::row_triangles();
        let ibo = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("floor"),
            size: (idx.len() * 2).next_multiple_of(4) as u64,
            usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut padded: Vec<u8> = bytemuck::cast_slice(&idx).to_vec();
        padded.resize(ibo.size() as usize, 0);
        queue.write_buffer(&ibo, 0, &padded);
        let Floor { verts, .. } = floor::build(&terrain);
        queue.write_buffer(&vbo, 0, bytemuck::cast_slice(&verts));

        let cam = [0.0, terrain.height_at(0.0) - 40.0, 320.0, 180.0];
        Ok(Renderer { ground, ground_pipe, ground_bind, ground_group, vbo, ibo, count: idx.len() as u32, bend_at, terrain, common, cam })
    }

    /// uniforms no one has set: printed once, so a missing shared value doesn't pass as black
    pub fn report_unset(&self) {
        let unset: Vec<_> = self.ground.unset(&self.ground_bind).collect();
        if !unset.is_empty() {
            eprintln!("ground: unset uniforms {unset:?}");
        }
    }

    /// one frame into `target`
    pub fn frame(&mut self, queue: &wgpu::Queue, device: &wgpu::Device, target: &wgpu::TextureView) {
        let (g, b) = (&self.ground, &mut self.ground_bind);
        for (k, v) in &self.common {
            g.set(b, k, v);
        }
        g.set(b, "uCam", &self.cam);
        g.set(b, "uForward", &[0.0]);
        g.set(b, "uReach", &[0.0]);
        g.set(b, "uFade", &FADE);
        g.set(b, "uMoss", &[STRIP_MOSS]);
        g.set(b, "uSoilBendAt", &[self.bend_at[0] as f64, self.bend_at[1] as f64]);
        b.upload(queue);
        let sky = self.common.get("uSkyLow").cloned().unwrap_or(vec![0.5, 0.6, 0.5]);
        let mut enc = device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("forest"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color { r: sky[0], g: sky[1], b: sky[2], a: 1.0 }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.ground_pipe);
            pass.set_bind_group(0, &self.ground_group, &[]);
            pass.set_vertex_buffer(0, self.vbo.slice(..));
            pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
            pass.draw_indexed(0..self.count, 0, 0..1);
        }
        queue.submit([enc.finish()]);
    }
}
