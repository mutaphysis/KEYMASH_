//! layers/rays.ts: sun shafts slanting through the canopy's gaps, dust drifting in them (rays.frag). Full screen at
//! air.back, behind every trunk and leaf, and at far, a few wide far beams in the far woods' air (raysFar). Made of the
//! climate's sun and the canopy, baked into the shade map's ray tiles. None without a sun.
use crate::climate::Climate;
use crate::ease::smoothstep;
use crate::gpu::{Bindings, Program};

use super::{Anchor, Draw, Frame, Kit, Layer};

const RAY_DUSK: f64 = 0.25;
const RAY_RAIN: f64 = 1.0;
const RAY_SNOW: f64 = 0.7;

/// the shafts' share of their light, 0 … 1, in this climate
pub fn ray_light(c: &Climate) -> f64 {
    let dusk = 1.0 - RAY_DUSK * smoothstep(0.2, 0.55, c.night);
    (dusk * (1.0 - RAY_RAIN * c.rain) * (1.0 - RAY_SNOW * c.snow)).max(0.0)
}

pub struct Rays {
    /// raysFar, rays
    draws: [Draw; 2],
    on: bool,
}

impl Rays {
    pub fn new(kit: &Kit) -> Result<Rays, String> {
        let tex = kit.stock.textures();
        Ok(Rays { draws: [Draw::layer(kit, "raysFar", &[], &tex)?, Draw::layer(kit, "rays", &[], &tex)?], on: false })
    }
}

impl Layer for Rays {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let light = ray_light(&f.now.c);
        self.on = f.now.c.sun.strength > 0.0 && light > 0.0;
        // the far shafts are the background's, through the camera as it is
        self.draws[0].set(queue, &f.still, &[("uRayLight", &[light])]);
        self.draws[1].set(queue, &f.shared, &[("uRayLight", &[light])]);
    }

    fn id(&self) -> &'static str {
        "rays"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Far, Anchor::AirBack]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, _tree: usize, _f: &Frame) {
        if self.on {
            self.draws[(at != Anchor::Far) as usize].screen(pass);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.draws.iter().map(Draw::bindings).collect()
    }
}
