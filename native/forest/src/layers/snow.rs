//! layers/snow.ts: what falls, as hard as the climate's snow, and what lies, as deep as its pack. Falling: full screen
//! at three depths (flakes.frag): far flakes right after the sky, small sharp ones at air.back, bigger ones up to
//! soft blurs at air.front. Lying (snowpack.frag): a ribbon over the hill's cushions right after the hill, one over the
//! floor at floor.front, each a vertex under its curve and one over it per column; the shader cuts the snow's outline.
use crate::floor::{COL, COLS, MARGIN};
use crate::ground::{Terrain, STRIP_LIFT, WORLD};
use crate::gpu::{Bindings, Program};

use super::growth::PACK_DEPTH;
use super::{buffer, Anchor, Draw, Frame, Kit, Layer};

const UNDER: [f64; 2] = [45.0, 520.0];
const OVER: f64 = 120.0;
const BURY: f64 = 30.0;
const TUFTS: f64 = 0.8;
/// floats per vertex: position, the curve's y
const STRIDE: usize = 3;
/// flakes.frag's passes
const BACK: f64 = 0.0;
const FRONT: f64 = 1.0;
const JOURNEY: f64 = 2.0;

/// the floor's ribbon, then the hill's: per column a vertex under the curve and one over it
pub fn build(g: &Terrain, strip_h: f64) -> Vec<f32> {
    let tufts = TUFTS * STRIP_LIFT * strip_h;
    let mut v = vec![0f32; COLS * 2 * 2 * STRIDE];
    for r in 0..2 {
        for i in 0..COLS {
            let x = WORLD.x0 - MARGIN + i as f64 * COL;
            let y = if r == 0 { g.height_at(x) } else { g.ridge_at(x) + tufts };
            let bottom = if r == 0 { y - UNDER[0] } else { y.min((y - UNDER[1]).max(g.height_at(x) - BURY)) };
            let at = (r * COLS + i) * 2 * STRIDE;
            v[at..at + 6].copy_from_slice(&[x, bottom, y, x, y + OVER, y].map(|f| f as f32));
        }
    }
    v
}

pub struct Snow {
    /// snowpack (the floor's), snowHill; flakesFar, flakes at air.back, at air.front
    pack: [Draw; 2],
    /// and the near flakes through a journey
    flakes: [Draw; 4],
    count: u32,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    lies: bool,
    falls: bool,
}

impl Snow {
    pub fn new(kit: &Kit, terrain: &Terrain, strip_h: f64) -> Result<Snow, String> {
        let mut tris: Vec<u16> = vec![];
        for r in [0, COLS * 2] {
            for i in 0..COLS - 1 {
                let a = (r + i * 2) as u16;
                tris.extend([a, a + 1, a + 2, a + 2, a + 1, a + 3]);
            }
        }
        let count = (tris.len() / 2) as u32;
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let tex = kit.stock.textures();
        let pack = [Draw::layer(kit, "snowpack", &[Some(layout.clone())], &tex)?, Draw::layer(kit, "snowHill", &[Some(layout)], &tex)?];
        let flakes = [Draw::layer(kit, "flakesFar", &[], &tex)?, Draw::layer(kit, "flakes", &[], &tex)?, Draw::layer(kit, "flakes", &[], &tex)?, Draw::layer(kit, "flakes", &[], &tex)?];
        let vbo = buffer(kit.device, kit.queue, "snow", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&build(terrain, strip_h)));
        let ibo = buffer(kit.device, kit.queue, "snow", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&tris));
        Ok(Snow { pack, flakes, count, vbo, ibo, lies: false, falls: false })
    }
}

impl Layer for Snow {
    fn id(&self) -> &'static str {
        "snow"
    }

    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let c = &f.now.c;
        let time = if f.gentle { 0.0 } else { f.time };
        self.lies = f.now.pack > 0.0;
        self.falls = c.snow > 0.0;
        if self.lies {
            let look = if f.gentle { 0.0 } else { f.cam[0] };
            let own: [(&str, &[f64]); 3] = [("uDepth", &[PACK_DEPTH * f.now.pack]), ("uTime", &[time]), ("uLook", &[look])];
            for d in &mut self.pack {
                d.set(queue, &f.shared, &own);
            }
        }
        if self.falls {
            let base: [(&str, &[f64]); 2] = [("uSnow", &[c.snow]), ("uTime", &[time])];
            self.flakes[0].set(queue, &f.still, &base);
            for (d, part) in self.flakes[1..3].iter_mut().zip([BACK, FRONT]) {
                let part = [part];
                let own = [&base[..], &[("uPart", &part[..])]].concat();
                d.set(queue, &f.shared, &own);
            }
            let snow = [c.snow * f.journey];
            let own = [("uSnow", &snow[..]), base[1], ("uPart", &[JOURNEY][..])];
            self.flakes[3].set(queue, &f.still, &own);
        }
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Sky, Anchor::Ridge, Anchor::AirBack, Anchor::FloorFront, Anchor::AirFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, _tree: usize, _f: &Frame) {
        match at {
            Anchor::Ridge | Anchor::FloorFront => {
                if !self.lies {
                    return;
                }
                let hill = at == Anchor::Ridge;
                pass.set_vertex_buffer(0, self.vbo.slice(..));
                pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
                self.pack[hill as usize].bind(pass);
                let first = if hill { self.count } else { 0 };
                pass.draw_indexed(first..first + self.count, 0, 0..1);
            }
            _ => {
                if !self.falls {
                    return;
                }
                let i = match at {
                    Anchor::Sky => 0,
                    Anchor::AirBack => 1,
                    _ => 2,
                };
                self.flakes[i].screen(pass);
            }
        }
    }

    /// the near flakes the journey's frame shows no forest carrying, over everything
    fn journey(&self, pass: &mut wgpu::RenderPass, f: &Frame) {
        if self.falls && f.journey > 0.0 {
            self.flakes[3].screen(pass);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.pack.iter().chain(&self.flakes).map(Draw::bindings).collect()
    }
}
