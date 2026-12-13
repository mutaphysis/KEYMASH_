//! layers/rain.ts: rain as hard as the climate's, full screen at three depths (rain.frag). Far streaks right after the
//! sky (rainFar); behind every trunk and leaf (air.back) the streaks into the moss, drips from the crowns, the veil;
//! in front of everything (air.front) the nearest streaks and the splashes on the front moss. Made of the climate,
//! the wind and the floor; with reduced motion it stands still.
use crate::gpu::{Bindings, Program};
use crate::wind::slant_at;

use super::{Anchor, Draw, Frame, Kit, Layer};

const FALL: f64 = 500.0;
const SLANT_TIME: f64 = 1.5;
const RAIN_WRAP: f64 = 600.0;
/// rain.frag's passes
const BACK: f64 = 0.0;
const FRONT: f64 = 1.0;
const JOURNEY: f64 = 2.0;

pub struct Rain {
    /// rainFar, then rain at air.back, at air.front and through a journey (each its own uniforms: the pass)
    draws: [Draw; 4],
    /// the wind's slant as the rain follows it; None until the first frame, which takes it as it is
    slant: Option<f64>,
    on: bool,
}

impl Rain {
    pub fn new(kit: &Kit) -> Result<Rain, String> {
        let tex = kit.stock.textures();
        Ok(Rain { draws: [Draw::layer(kit, "rainFar", &[], &tex)?, Draw::layer(kit, "rain", &[], &tex)?, Draw::layer(kit, "rain", &[], &tex)?, Draw::layer(kit, "rain", &[], &tex)?], slant: None, on: false })
    }
}

impl Layer for Rain {
    fn id(&self) -> &'static str {
        "rain"
    }

    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let c = &f.now.c;
        self.on = c.rain > 0.0;
        if !self.on {
            return;
        }
        // once a frame: the wind where the camera looks, eased toward
        let wind = slant_at(f.now, f.cam[0], FALL);
        let slant = match self.slant {
            Some(s) if !f.gentle => s + (wind - s) * (1.0 - (-f.dt / SLANT_TIME).exp()),
            _ => wind,
        };
        self.slant = Some(slant);
        let time = if f.gentle { 0.0 } else { f.time };
        let moving = if f.gentle { 0.0 } else { 1.0 };
        let base: [(&str, &[f64]); 5] = [("uRain", &[c.rain]), ("uSlant", &[slant]), ("uRainTime", &[time % RAIN_WRAP]), ("uCurtainTime", &[time]), ("uMoving", &[moving])];
        self.draws[0].set(queue, &f.still, &base);
        for (d, part) in self.draws[1..3].iter_mut().zip([BACK, FRONT]) {
            let part = [part];
            let own = [&base[..], &[("uPart", &part[..])]].concat();
            d.set(queue, &f.shared, &own);
        }
        // set when no journey is on too: a few bytes, and nothing left unset
        let rain = [c.rain * f.journey];
        let own = [&base[1..], &[("uRain", &rain[..]), ("uPart", &[JOURNEY][..])]].concat();
        self.draws[3].set(queue, &f.still, &own);
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Sky, Anchor::AirBack, Anchor::AirFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, _tree: usize, _f: &Frame) {
        if !self.on {
            return;
        }
        let i = match at {
            Anchor::Sky => 0,
            Anchor::AirBack => 1,
            _ => 2,
        };
        self.draws[i].screen(pass);
    }

    /// what fell on the forest that the journey's frame shows none of, over everything, on no floor
    fn journey(&self, pass: &mut wgpu::RenderPass, f: &Frame) {
        if self.on && f.journey > 0.0 {
            self.draws[3].screen(pass);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.draws.iter().map(Draw::bindings).collect()
    }
}
