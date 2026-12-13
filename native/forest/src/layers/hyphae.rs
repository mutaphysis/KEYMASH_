//! layers/hyphae.ts: the mycelium at the soil.fungi anchor, over the roots it sheathes: a ribbon per strand, as wide
//! as its thread and glow, growing in by the second each point grows at on its slice's clock. The threads first, then
//! their light over all of them (hyphaeGlow): the same ribbons twice. Where the net comes up, light builds along the
//! cord toward the moment its mushroom comes up (uFruit). The piano's notes swell its light by band (uBeat, uBands), its beads run at the music's pace (uRun), and the net grows a little ahead or behind its clock with them (uGrow).
use crate::ground::Terrain;
use crate::gpu::{Bindings, Program};
use crate::hyphae::{coverage, Hyphae, HYPHAE_POINTS, HYPHAE_STRANDS, HYPHA_STRIDE, RISES};
use crate::ribbon::{Reach, Ribbons};
use crate::undergrowth::Shroom;

use super::roots::{ribbon_attributes, ribbon_buffers};
use super::{Anchor, Frame, Kit, Layer, Lit};

const GLOW: f64 = 7.0;
const THREAD: [f64; 3] = [0.82, 0.79, 0.68];
const LIGHT: [f64; 3] = [0.24, 0.56, 0.44];
const SAP: [f64; 3] = [0.95, 0.6, 0.2];
const EXTRA: usize = HYPHA_STRIDE - 3;

pub struct HyphaeLayer {
    /// the threads and their glow, each with its weather twin (whose night glow and spill they are)
    draws: [Lit; 2],
    fruit: [f64; RISES],
    births: Hyphae,
    tris: u32,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    /// how far the net has grown, at the last frame
    age: f64,
}

impl HyphaeLayer {
    pub fn new(kit: &Kit, terrain: &Terrain, net: &Hyphae, shrooms: &[Shroom]) -> Result<HyphaeLayer, String> {
        let mut r = Ribbons::new(HYPHAE_POINTS, HYPHAE_STRANDS, EXTRA, true);
        for &(first, count) in &net.strands {
            if r.add(terrain, &net.pts, first, count, Reach { widen: 1.0, pad: GLOW }, 0.0).is_none() {
                break;
            }
        }
        let attrs = ribbon_attributes(EXTRA);
        let layout = wgpu::VertexBufferLayout { array_stride: (r.stride * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let tex = kit.stock.textures();
        let draws = [Lit::new(kit, "hyphae", &[Some(layout.clone())], &tex)?, Lit::new(kit, "hyphaeGlow", &[Some(layout)], &tex)?];
        // when each rise fruits: its first mushroom's start (-1: it doesn't)
        let mut fruit = [-1.0; RISES];
        for m in shrooms {
            if m.rise < RISES {
                fruit[m.rise] = if fruit[m.rise] < 0.0 { m.delay } else { fruit[m.rise].min(m.delay) };
            }
        }
        let (vbo, ibo) = ribbon_buffers(kit, "hyphae", &r);
        Ok(HyphaeLayer { draws, fruit, births: net.clone(), tris: r.tri_count as u32, vbo, ibo, age: 0.0 })
    }

    /// how much of the net has grown (what decides when the forest moves on)
    pub fn coverage(&self) -> f64 {
        coverage(&self.births, self.age)
    }
}

impl Layer for HyphaeLayer {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        self.age = if f.gentle { 1e9 } else { f.age };
        let (grow, age, pulse) = if f.gentle { (1e9, 1e9, 0.0) } else { (f.age + f.piano.ahead, f.age, 1.0) };
        let (beat, bands) = if f.gentle { (0.0, [0.0; 3]) } else { (f.piano.beat, f.piano.bands) };
        let own: [(&str, &[f64]); 11] = [
            ("uGrow", &[grow]),
            ("uAge", &[age]),
            ("uPulse", &[pulse]),
            ("uBeat", &[beat]),
            ("uBands", &bands),
            ("uRun", &[f.piano.run]),
            ("uThread", &THREAD),
            ("uGlow", &LIGHT),
            ("uSap", &SAP),
            ("uFruit", &self.fruit),
            ("uGlowPad", &[GLOW]),
        ];
        for d in &mut self.draws {
            d.set(queue, &f.shared, &own);
        }
    }

    fn id(&self) -> &'static str {
        "hyphae"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::SoilFungi]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, f: &Frame) {
        if self.tris == 0 {
            return;
        }
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        for d in &self.draws {
            d.pick(f).bind(pass);
            pass.draw_indexed(0..self.tris, 0, 0..1);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.draws.iter().flat_map(Lit::bindings).collect()
    }
}
