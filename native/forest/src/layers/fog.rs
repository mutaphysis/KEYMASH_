//! layers/fog.ts: the ground fog, as thick as the climate's fog. Three veils at their depths, each a band across the
//! view (fog.vert, fog.frag): the far one at floor.back, in front of the hill; the middle one at the first front
//! tree's tree.behind; the near one at floor.front, thin over the front moss. Their banks drift on the one wind.
use crate::ground::Terrain;
use crate::gpu::{Bindings, Program};
use crate::trees::Tree;

use super::{buffer, Anchor, Draw, Frame, Kit, Layer, Use};

/// each veil, back to front: opacity, its banks' height and its noise's scale, how fast the breeze moves it, how far
/// under the floor's curve it shows, whether the front moss hides it
struct Veil {
    amount: f64,
    height: f64,
    scale: f64,
    speed: f64,
    clip: f64,
    hide: f64,
}

const VEILS: [Veil; 3] = [
    Veil { amount: 0.85, height: 1.5, scale: 1.5, speed: 0.6, clip: 40.0, hide: 0.0 },
    Veil { amount: 0.75, height: 1.1, scale: 1.1, speed: 1.0, clip: 60.0, hide: 1.0 },
    Veil { amount: 0.55, height: 0.5, scale: 0.75, speed: 1.5, clip: 24.0, hide: 0.0 },
];
const FOG_BACK: f64 = 0.45;
const BANK: [f64; 2] = [130.0, 210.0];
const SAMPLE: f64 = 30.0;
const PAST: f64 = 60.0;

pub struct Fog {
    draw: Draw,
    veils: [Use; 3],
    /// the tree the middle veil stands behind (None: it goes at floor.front)
    middle: Option<usize>,
    seed: f64,
    terrain: Terrain,
    /// whether each veil shows this frame
    shown: [bool; 3],
    ibo: wgpu::Buffer,
}

impl Fog {
    pub fn new(kit: &Kit, terrain: &Terrain, trees: &[Tree]) -> Result<Fog, String> {
        let draw = Draw::layer(kit, "fog", &[], &kit.stock.textures())?;
        let tex = kit.stock.textures();
        let veils = [draw.fork(kit.device, &tex), draw.fork(kit.device, &tex), draw.fork(kit.device, &tex)];
        let mut middle: Option<usize> = None;
        for (i, t) in trees.iter().enumerate() {
            if t.depth < FOG_BACK && middle.is_none_or(|m| t.depth > trees[m].depth) {
                middle = Some(i);
            }
        }
        // fog.vert makes its band's corners from the vertex's number as a fan: 0 1 2, 0 2 3
        let ibo = buffer(kit.device, kit.queue, "fog", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&[0u16, 1, 2, 0, 2, 3]));
        Ok(Fog { draw, veils, middle, seed: terrain.drift[0] / 100.0, terrain: terrain.clone(), shown: [false; 3], ibo })
    }

    fn veil(&self, pass: &mut wgpu::RenderPass, v: usize) {
        if !self.shown[v] {
            return;
        }
        self.draw.bind_use(pass, &self.veils[v]);
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        pass.draw_indexed(0..6, 0, 0..1);
    }
}

impl Layer for Fog {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let fog = f.now.c.fog;
        // the floor's lowest and highest across what the camera sees
        let [x, _, hw, _] = f.cam;
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut px = x - hw - PAST;
        while px < x + hw + PAST {
            let y = self.terrain.height_at(px);
            lo = lo.min(y);
            hi = hi.max(y);
            px += SAMPLE;
        }
        for (v, veil) in VEILS.iter().enumerate() {
            self.shown[v] = fog > 0.0;
            if fog <= 0.0 {
                continue;
            }
            let height = (BANK[0] + (BANK[1] - BANK[0]) * fog) * veil.height;
            let band = [lo - veil.clip.min(2.0 * height), hi + 4.0 * height];
            let w = [fog * veil.amount, height, veil.scale, self.seed + v as f64 * 17.3];
            let own: [(&str, &[f64]); 6] =
                [("uBand", &band), ("uVeil", &w), ("uSpeed", &[veil.speed]), ("uClip", &[veil.clip]), ("uHide", &[veil.hide]), ("uAspect", &[f.view_aspect(), 1.0])];
            self.draw.set_use(&mut self.veils[v], queue, &f.shared, &own);
        }
    }

    fn id(&self) -> &'static str {
        "fog"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::FloorBack, Anchor::TreeBehind, Anchor::FloorFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, tree: usize, _f: &Frame) {
        match at {
            Anchor::FloorBack => self.veil(pass, 0),
            Anchor::TreeBehind => {
                if self.middle == Some(tree) {
                    self.veil(pass, 1)
                }
            }
            _ => {
                if self.middle.is_none() {
                    self.veil(pass, 1);
                }
                self.veil(pass, 2);
            }
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.veils.iter().map(|u| (&self.draw.program, &u.bind)).collect()
    }
}
