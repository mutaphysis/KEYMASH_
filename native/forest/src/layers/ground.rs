//! layers/ground.ts: the forest floor, the moss-and-soil strip along the curve and the soil horizons below it, their
//! bend baked once per ground (soilbend.frag), a texel per hex vertex.
use crate::assets::{gain, mean_color, Assets};
use crate::floor::{self, Floor, COL, MARGIN, STRIDE};
use crate::ground::{Terrain, SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS, STRIP_TILE, WORLD};
use crate::render::Common;

use super::{buffer, Draw, Frame, Kit, Layer, Lit, SCENE};

/// the soil horizons' hex grid (space.ts HORIZON)
const HEX_K: f64 = 3.4641016;
const HEX_PATCH: f64 = 1.0;
/// the strip gives way to the soil from v FADE[0] to FADE[1], the line rising and dipping by up to FADE[2] / 2
pub const FADE: [f64; 3] = [0.6, 0.98, 0.5];
pub const SOILS: [&str; 4] = ["soil-0", "soil-1", "soil-2", "soil-3"];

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

/// what the ground's kind measures in its pictures (GroundKind.upload) and gives every layer: the strip's colour
/// where it meets the soil, the soil's gain to match it, the moss carpets' tile; and the floor's own values
pub fn common(assets: &Assets, terrain: &Terrain, c: &mut Common) {
    let ground = assets.get("ground");
    let earth = mean_color(ground, FADE[0], 1.0);
    let mut put = |k: &str, v: Vec<f64>| {
        c.insert(k.into(), v);
    };
    put("uSoilGain", gain(earth, &[mean_color(assets.get("soil-3"), 0.0, 1.0)], 0.6, 1.6).to_vec());
    put("uEarth", earth.to_vec());
    put("uMossTile", vec![assets.get("moss-0").width() as f64 * STRIP_TILE / ground.width() as f64]);
    put("uCellSeed", vec![0.0]);
    put("uGroundCols", vec![WORLD.x0 - MARGIN, COL]);
    put("uMossV", vec![STRIP_MOSS]);
    put("uLift", vec![STRIP_LIFT * STRIP_H]);
    put("uSoilTile", vec![SOIL_TILE]);
    put("uBands", terrain.bands.to_vec());
    put("uDrift", terrain.drift.to_vec());
}

pub struct Ground {
    draw: Lit,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    count: u32,
    bend_at: [f64; 2],
}

impl Ground {
    /// `common`: the shared values so far, which the bake reads too
    pub fn new(kit: &Kit, terrain: &Terrain, common: &Common) -> Result<Ground, String> {
        let (device, queue) = (kit.device, kit.queue);
        let strip = kit.assets.texture(device, queue, &["ground"]).create_view(&Default::default());
        let soil = kit.assets.texture(device, queue, &SOILS).create_view(&Default::default());
        let (at, bw, bh) = bend_grid();
        let bend_at = [at[0] as f64, at[1] as f64];
        let bend = device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("soil bend"),
                size: wgpu::Extent3d { width: bw, height: bh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: SCENE,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default());
        let s = kit.stock;
        let mut textures = s.textures();
        textures.insert("uStrip", (&strip, &s.clamp));
        textures.insert("uSoil", (&soil, &s.repeat));

        // the soil's bend, baked once per ground: a texel a hex vertex (soilbend.frag). soil.glsl declares the bend
        // it reads, so the bake declares it too, while drawing into it: WebGL lets that pass while nothing reads it,
        // wgpu doesn't. The shade texel stands in
        let mut bake = Draw::new(device, kit.shaders, "soilBend", None, &[], None)?;
        textures.insert("uSoilBend", (&s.shade, &s.nearest));
        bake.bind_textures(device, &textures);
        let shared: Vec<(&str, Vec<f64>)> = common.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
        bake.set(queue, &shared, &[("uSoilBendAt", &bend_at)]);
        let mut enc = device.create_command_encoder(&Default::default());
        bake.screen(&mut crate::render::pass(&mut enc, &bend, "soil bend", wgpu::Color::TRANSPARENT));
        queue.submit([enc.finish()]);

        textures.insert("uSoilBend", (&bend, &s.nearest));
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32, 3 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = Lit::new(kit, "ground", &[Some(layout)], &textures)?;
        let idx = floor::row_triangles();
        let ibo = buffer(device, queue, "floor", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&idx));
        let Floor { verts, .. } = floor::build(terrain);
        let vbo = buffer(device, queue, "floor", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&verts));
        Ok(Ground { draw, vbo, ibo, count: idx.len() as u32, bend_at })
    }
}

impl Layer for Ground {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        self.draw.set(queue, &f.shared, &[("uFade", &FADE), ("uMoss", &[STRIP_MOSS]), ("uSoilBendAt", &self.bend_at)]);
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, f: &Frame) {
        self.draw.pick(f).bind(pass);
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        pass.draw_indexed(0..self.count, 0, 0..1);
    }

    fn draws(&self) -> Vec<&Draw> {
        self.draw.0.iter().collect()
    }
}
