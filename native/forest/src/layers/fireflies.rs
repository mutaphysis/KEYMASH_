//! layers/fireflies.ts: fireflies at air.front, nearer than every leaf: on warm nights only, drifting between the
//! trunks over the floor, each flashing on its own beat. Nothing is built: firefly.vert makes six vertices a fly from
//! its number, its home from the forest's own seed, its height from the floor.
use crate::climate::ClimateNow;
use crate::ease::smoothstep;
use crate::ground::{Terrain, WORLD};
use crate::gpu::{Bindings, Program};

use super::{Anchor, Draw, Frame, Kit, Layer};

const FLIES: u32 = 52;
const LIGHT: [f64; 3] = [0.85, 1.0, 0.38];
const DUSK: f64 = 0.4;
const SPRING: [f64; 2] = [3.55, 3.85];
const TURN: [f64; 2] = [0.8, 1.3];
const RAIN_DOWN: f64 = 0.3;
const PACK_DOWN: f64 = 0.2;

/// how much the flies are out: by the night, the season, not in rain (a few in a drizzle), in snow falling or lying
pub fn flies_out(now: &ClimateNow) -> f64 {
    let c = &now.c;
    let y = c.year;
    let season = if y >= 3.0 { smoothstep(SPRING[0], SPRING[1], y) } else { 1.0 - smoothstep(TURN[0], TURN[1], y) };
    let weather = (1.0 - smoothstep(0.0, RAIN_DOWN, c.rain)) * (1.0 - c.snow) * (1.0 - smoothstep(0.0, PACK_DOWN, now.pack));
    smoothstep(DUSK, 1.0, c.night) * season * weather
}

pub struct Fireflies {
    draw: Draw,
    seed: f64,
    shown: f64,
}

impl Fireflies {
    pub fn new(kit: &Kit, terrain: &Terrain) -> Result<Fireflies, String> {
        Ok(Fireflies { draw: Draw::layer(kit, "firefly", &[], &kit.stock.textures())?, seed: terrain.drift[0] / 100.0, shown: 0.0 })
    }
}

impl Layer for Fireflies {
    fn id(&self) -> &'static str {
        "fireflies"
    }

    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        self.shown = flies_out(f.now);
        let time = if f.gentle { 0.0 } else { f.time };
        let own: [(&str, &[f64]); 5] = [("uFly", &LIGHT), ("uShow", &[self.shown]), ("uTime", &[time]), ("uSeed", &[self.seed]), ("uSpan", &[WORLD.x0, WORLD.x1 - WORLD.x0])];
        self.draw.set(queue, &f.shared, &own);
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::AirFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, _f: &Frame) {
        if self.shown <= 0.0 {
            return;
        }
        self.draw.bind(pass);
        pass.draw(0..FLIES * 6, 0..1);
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        vec![self.draw.bindings()]
    }
}
