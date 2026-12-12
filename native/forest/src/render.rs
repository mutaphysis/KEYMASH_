//! The picture, a layer at a time as render.ts draws it. So far the forest floor alone (layers/ground.ts): the
//! moss-and-soil strip along the curve, the soil horizons below, their bend baked once per ground (soilbend.frag).
//! The light, the air and the wind are the climate's (climate.rs), stepped by whoever runs the frames.
use std::collections::HashMap;
use std::path::Path;

use crate::climate::{self, ClimateNow};
use crate::crown::{fleck_light, fleck_share, Flecks};
use crate::floor::{self, Floor, COL, COLS, MARGIN, STRIDE};
use crate::ground::{Terrain, SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS, STRIP_TILE, WORLD};
use crate::gpu::{self, Bindings, Program};
use crate::world::World;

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
    /// what layers/ground.ts measures in them: the strip's colour where it meets the soil, the soil's gain to match it,
    /// the moss carpets' tile
    pub earth: [f64; 3],
    pub soil_gain: [f64; 3],
    pub moss_tile: f64,
}

impl Pictures {
    /// the strip and the four soil horizons from the mode's assets folder
    pub fn load(assets: &Path) -> Result<Pictures, String> {
        let open = |f: &str| image::open(assets.join(f)).map(|i| i.to_rgba8()).map_err(|e| format!("{f}: {e}"));
        let ground = open("tex-ground.webp")?;
        let soils = (0..4).map(|i| open(&format!("tex-soil-{i}.webp"))).collect::<Result<Vec<_>, _>>()?;
        let (moss_w, _) = image::image_dimensions(assets.join("tex-moss-0.webp")).map_err(|e| format!("tex-moss-0.webp: {e}"))?;
        let earth = mean_color(&ground, FADE[0], 1.0);
        let soil_gain = gain(earth, &[mean_color(&soils[3], 0.0, 1.0)], 0.6, 1.6);
        let moss_tile = moss_w as f64 * STRIP_TILE / ground.width() as f64;
        Ok(Pictures { ground: premultiply(ground), soils: soils.into_iter().map(premultiply).collect(), earth, soil_gain, moss_tile })
    }
}

/// the colour of a band of rows (0 … 1 from the top) between its bright bits, as layers/picture.ts measures it: the
/// band drawn into 64 × 64, a geometric mean per channel, so a few light pebbles don't pull it up. Straight colour.
/// How the band is shrunk matters, the mean being geometric: averaging all of it gives a third more for the strip than
/// one bilinear sample per texel, which is what headless Chromium's drawImage takes (within 2 %); other browsers and
/// GPU canvases land between
fn mean_color(img: &image::RgbaImage, y0: f64, y1: f64) -> [f64; 3] {
    const N: u32 = 64;
    let (w, h) = (img.width() as f64, img.height() as f64);
    // premultiplied, as the decoded picture is
    let texel = |x: i64, y: i64| {
        let p = img.get_pixel(x.clamp(0, w as i64 - 1) as u32, y.clamp(0, h as i64 - 1) as u32);
        let a = p[3] as f64 / 255.0;
        [p[0] as f64 * a, p[1] as f64 * a, p[2] as f64 * a, p[3] as f64]
    };
    let mut sum = [0.0; 3];
    for j in 0..N {
        for i in 0..N {
            let x = (i as f64 + 0.5) * w / N as f64 - 0.5;
            let y = h * y0 + (j as f64 + 0.5) * h * (y1 - y0) / N as f64 - 0.5;
            let (xf, yf) = (x.floor(), y.floor());
            let (fx, fy) = (x - xf, y - yf);
            let mut c = [0.0; 4];
            for (dx, dy, k) in [(0, 0, (1.0 - fx) * (1.0 - fy)), (1, 0, fx * (1.0 - fy)), (0, 1, (1.0 - fx) * fy), (1, 1, fx * fy)] {
                let t = texel(xf as i64 + dx, yf as i64 + dy);
                for n in 0..4 {
                    c[n] += t[n] * k;
                }
            }
            for k in 0..3 {
                // getImageData gives it back straight, in bytes
                let straight = if c[3] > 0.0 { (c[k] * 255.0 / c[3]).round().min(255.0) } else { 0.0 };
                sum[k] += ((straight + 1.0) / 256.0).ln();
            }
        }
    }
    sum.map(|v| (v / (N * N) as f64).exp())
}

/// `to` over the mean of `from` per channel, kept within lo … hi (picture.ts gain)
fn gain(to: [f64; 3], from: &[[f64; 3]], lo: f64, hi: f64) -> [f64; 3] {
    std::array::from_fn(|k| {
        let mean = from.iter().map(|c| c[k]).sum::<f64>() / from.len() as f64;
        (to[k] / mean.max(0.01)).clamp(lo, hi)
    })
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

/// a program ready to draw: its pipeline, uniforms and textures
struct Draw {
    program: Program,
    pipe: wgpu::RenderPipeline,
    bind: Bindings,
    group: wgpu::BindGroup,
}

pub struct Renderer {
    /// the floor plain, and its WEATHER twin (shaders/index.ts): a frame draws with the twin while the climate brings
    /// any weather to the surfaces (night, wet, snow), as slice.ts does
    ground: [Draw; 2],
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    count: u32,
    bend_at: [i32; 2],
    pub terrain: Terrain,
    flecks: Flecks,
    /// the shared values that stay as they are: the ground's, the pictures', the shade map's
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
        world: &World,
    ) -> Result<Renderer, String> {
        let terrain = world.terrain.clone();
        let mut common = Common::new();
        // what the ground's kind and its slice set in the shared values (layers/ground.ts GroundKind, slice.ts)
        common.insert("uCellSeed".into(), vec![0.0]);
        common.insert("uGroundCols".into(), vec![WORLD.x0 - MARGIN, COL]);
        common.insert("uMossV".into(), vec![STRIP_MOSS]);
        common.insert("uLift".into(), vec![STRIP_LIFT * STRIP_H]);
        common.insert("uSoilTile".into(), vec![SOIL_TILE]);
        common.insert("uBands".into(), terrain.bands.to_vec());
        common.insert("uDrift".into(), terrain.drift.to_vec());
        common.insert("uEarth".into(), pictures.earth.to_vec());
        common.insert("uSoilGain".into(), pictures.soil_gain.to_vec());
        common.insert("uMossTile".into(), vec![pictures.moss_tile]);
        // the shade map is a single texel until the canopy is ported: every tile of it is that one
        common.insert("uShadeRect".into(), vec![WORLD.x0, WORLD.bottom, 0.0, 0.0]);
        common.insert("uShadeGrid".into(), vec![1.0, 1.0, 0.5, 0.5]);
        common.insert("uRays".into(), vec![0.0, 0.0, 0.0]);
        common.insert("uFloorShade".into(), vec![0.0, 0.0, 0.0]);
        let now = climate::settled(&world.climate);
        for (k, v) in climate::uniforms(&now) {
            common.entry(k.into()).or_insert(v);
        }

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

        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32, 3 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = |name: &str| -> Result<Draw, String> {
            let program = Program::load(device, shaders, name, &[])?;
            // premultiplied, as render.ts blends every layer: ONE, ONE_MINUS_SRC_ALPHA
            let pipe = program.pipeline(device, format, &[Some(layout.clone())], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING));
            let bind = program.bindings(device);
            let group = program.bind_group(device, &bind, &textures);
            Ok(Draw { program, pipe, bind, group })
        };
        let ground = [draw("ground")?, draw("groundWeather")?];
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
        let flecks = world.flecks;
        Ok(Renderer { ground, vbo, ibo, count: idx.len() as u32, bend_at, terrain, flecks, common, cam })
    }

    /// uniforms no one has set: printed once, so a missing shared value doesn't pass as black
    pub fn report_unset(&self) {
        for (d, name) in self.ground.iter().zip(["ground", "groundWeather"]) {
            let unset: Vec<_> = d.program.unset(&d.bind).collect();
            if !unset.is_empty() {
                eprintln!("{name}: unset uniforms {unset:?}");
            }
        }
    }

    /// one frame into `target`, in the climate `now`
    pub fn frame(&mut self, queue: &wgpu::Queue, device: &wgpu::Device, target: &wgpu::TextureView, now: &ClimateNow) {
        let shared = climate::uniforms(now);
        let flecks = [self.flecks[0], fleck_share(&self.flecks, now.c.season), fleck_light(now.c.rain)];
        let bend_at = [self.bend_at[0] as f64, self.bend_at[1] as f64];
        // both kept up to date, so the frame the weather comes or goes draws with everything set
        for d in &mut self.ground {
            let (g, b) = (&d.program, &mut d.bind);
            for (k, v) in self.common.iter().map(|(k, v)| (k.as_str(), v)).chain(shared.iter().map(|(k, v)| (*k, v))) {
                g.set(b, k, v);
            }
            g.set(b, "uFlecks", &flecks);
            g.set(b, "uCam", &self.cam);
            g.set(b, "uForward", &[0.0]);
            g.set(b, "uReach", &[0.0]);
            g.set(b, "uFade", &FADE);
            g.set(b, "uMoss", &[STRIP_MOSS]);
            g.set(b, "uSoilBendAt", &bend_at);
            b.upload(queue);
        }
        let d = &self.ground[climate::weathered(now) as usize];
        let sky = climate::air_of(now).sky_low;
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
            pass.set_pipeline(&d.pipe);
            pass.set_bind_group(0, &d.group, &[]);
            pass.set_vertex_buffer(0, self.vbo.slice(..));
            pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
            pass.draw_indexed(0..self.count, 0, 0..1);
        }
        queue.submit([enc.finish()]);
    }
}
