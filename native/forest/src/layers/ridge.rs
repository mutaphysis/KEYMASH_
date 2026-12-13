//! layers/ridge.ts: the mossy hill behind the floor, rounded moss cushions whose tops clear the floor (ridgeAt), a
//! second strip's moss band handing over to a hex-tiled moss carpet below.
use crate::assets::{gain, mean_color};
use crate::floor::{inward, row_triangles, COL, COLS, MARGIN};
use crate::ground::{Terrain, STRIP_LIFT, STRIP_TILE, WORLD};
use crate::gpu::{Bindings, Program};

use super::{buffer, Anchor, Frame, Kit, Layer, Lit, MOSSES};

/// where the moss ends in the hill's strip picture (tex-ground-c.webp: green down to about here, then stones)
const RIDGE_MOSS: f64 = 0.38;
/// how far below the floor's top the hill's moss body reaches: behind the floor's opaque moss, where it is hidden
const RIDGE_BURY: f64 = 30.0;
/// the hill is a little darker: further back, more shaded
const RIDGE_SHADE: f64 = 0.82;
/// the hill's strip cells are seeded apart from the floor's, so their seams don't line up
const RIDGE_SEED: f64 = 17.0;

pub struct Ridge {
    draw: Lit,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    count: u32,
    moss_gain: [f64; 3],
}

/// per column its top on ridgeAt, the bottom of its moss band along the normal, and straight below that the bottom
/// of its body, RIDGE_BURY under the floor's top (or the band's bottom, if that is lower already: then the floor
/// hides it all and the body is empty); position, uv. As RidgeLayer.build, in f32 as its Float32Array holds them
pub fn build(g: &Terrain, strip_h: f64) -> Vec<f32> {
    let mut v = vec![0f32; COLS * 3 * 4];
    let lift = STRIP_LIFT * strip_h;
    let band = RIDGE_MOSS * strip_h;
    let (mut arc, mut u0, mut px, mut py) = (0.0, 0.0, 0.0, 0.0);
    for i in 0..COLS {
        let x = WORLD.x0 - MARGIN + i as f64 * COL;
        let y = g.ridge_at(x) + lift;
        if i > 0 {
            arc += (x - px).hypot(y - py);
        }
        if x <= 0.0 {
            u0 = arc;
        }
        (px, py) = (x, y);
        let [nx, ny] = inward(|x| g.ridge_at(x), x);
        let (bx, by) = (x + nx * band, y + ny * band);
        let fy = by.min(g.height_at(bx) - RIDGE_BURY);
        let col = [x, y, arc, 0.0, bx, by, arc, 1.0, bx, fy, arc, 1.0 + (by - fy) / band];
        for (k, c) in col.iter().enumerate() {
            v[i * 12 + k] = *c as f32;
        }
    }
    for i in 0..COLS * 3 {
        v[i * 4 + 2] = ((v[i * 4 + 2] as f64 - u0) / STRIP_TILE) as f32;
    }
    v
}

/// the hill's strip's height (view units): its picture at STRIP_TILE wide
pub fn strip_h(assets: &crate::assets::Assets) -> f64 {
    let pic = assets.get("ground-c");
    STRIP_TILE * pic.height() as f64 / pic.width() as f64
}

impl Ridge {
    pub fn new(kit: &Kit, terrain: &Terrain) -> Result<Ridge, String> {
        let (device, queue) = (kit.device, kit.queue);
        let pic = kit.assets.get("ground-c");
        let strip_h = strip_h(kit.assets);
        // the moss carpets' colour matched to the band's moss (rows 15–34 % of the picture: under the tufts, above
        // the stones)
        let carpets: Vec<_> = MOSSES.iter().map(|m| mean_color(&kit.assets.get(m), 0.0, 1.0)).collect();
        let moss_gain = gain(mean_color(&pic, 0.15, 0.34), &carpets, 0.5, 1.5);
        let strip = kit.assets.texture(device, queue, &["ground-c"]).create_view(&Default::default());
        let mut textures = kit.stock.textures();
        textures.insert("uStrip", (&strip, &kit.stock.clamp));
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2];
        let layout = wgpu::VertexBufferLayout { array_stride: 16, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = Lit::new(kit, "ridge", &[Some(layout)], &textures)?;
        let idx = row_triangles();
        let ibo = buffer(device, queue, "ridge", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&idx));
        let vbo = buffer(device, queue, "ridge", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&build(terrain, strip_h)));
        Ok(Ridge { draw, vbo, ibo, count: idx.len() as u32, moss_gain })
    }
}

impl Layer for Ridge {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let own: [(&str, &[f64]); 4] = [("uCellSeed", &[RIDGE_SEED]), ("uMossEnd", &[RIDGE_MOSS]), ("uShade", &[RIDGE_SHADE]), ("uMossGain", &self.moss_gain)];
        self.draw.set(queue, &f.shared, &own);
    }

    fn id(&self) -> &'static str {
        "ridge"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Ridge]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, f: &Frame) {
        self.draw.pick(f).bind(pass);
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        pass.draw_indexed(0..self.count, 0, 0..1);
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.draw.bindings()
    }
}
