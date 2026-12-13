//! fall.ts: falling leaves. Now and then a leaf lets go of a crown's underside and comes down on the one wind,
//! swinging like a pendulum or tumbling over and over; under a turning maple a seed spins down. Each gust shakes more
//! loose, a storm a flurry; rain knocks them down faster. What lands lies in the moss a while, then sinks into it. The
//! season decides how many: a few in summer, a flurry in autumn, the last dry ones in winter. Pure: layers/fall.rs
//! gives it the crowns' undersides and the floor, and draws what it holds.
use std::f64::consts::PI;

use crate::climate::ClimateNow;
use crate::ease::{smooth, smoothstep};
use crate::ground::WORLD;
use crate::rng::Mulberry32;
use crate::wind::{gust_at, wind_at, CALM_WIND};

/// per kind of leaves (trees.rs LEAVES: birch, oak, beech, maple) its litter sprites on the ground atlas, the second
/// the dry one for late in the year; then the maple's seed
pub const FALL_FRAMES: [&[&str]; 4] = [&["litter/04"], &["litter/00", "litter/01"], &["litter/02", "litter/05"], &["litter/03"]];
pub const SEED_FRAME: &str = "litter/11";
/// at most this many leaves at once, in the air and on the floor
pub const FALL_MAX: usize = 1100;

/// a crown piece's underside, where leaves let go (fall.ts Spawn)
#[derive(Clone, Debug)]
pub struct Spawn {
    pub cx: f64,
    pub cy: f64,
    pub left: f64,
    pub right: f64,
    pub ry: f64,
    pub round: f64,
    pub tree: usize,
    pub kind: usize,
    pub season: f64,
    pub depth: f64,
}

#[derive(Clone, Debug)]
pub struct Leaf {
    pub x: f64,
    pub y: f64,
    pub kind: usize,
    /// its kind's leaf (0 or 1: the dry one), or the maple's seed (2)
    pub frame: u8,
    pub season: f64,
    pub size: f64,
    pub rot: f64,
    pub turn: f64,
    pub squash: f64,
    pub sink: f64,
    pub front: bool,
    pub near: bool,
    pub haze: f64,
    pub alpha: f64,
    pub resting: bool,
    phase: f64,
    swing: f64,
    rate: f64,
    speed: f64,
    spin: f64,
    pub tumble: bool,
    age: f64,
    rest: f64,
    above: f64,
    pub settle: f64,
    landed: [f64; 2],
    lies: [f64; 3],
}

const RATE: [f64; 4] = [1.5, 7.0, 12.0, 3.5];
const GUST_RATE: f64 = 3.5;
const FLURRY: f64 = 2.0;
const SNOW_STOP: f64 = 0.15;
const FALL_SPEED: [f64; 2] = [30.0, 52.0];
const SWING: [f64; 2] = [18.0, 46.0];
const RAIN_DROP: f64 = 1.2;
const RAIN_SWING: f64 = 0.6;
const NEAR: f64 = 0.04;
const NEAR_FADE: f64 = 240.0;
const REST: [f64; 2] = [20.0, 45.0];
const SINK_AWAY: f64 = 4.0;
const SETTLE: f64 = 0.7;
const ROOM: usize = 120;
/// so the scene opens on a forest that has been shedding a while: this many seconds run before the first frame
const PREWARM: f64 = 70.0;
const STEP: f64 = 1.0 / 15.0;
/// the leaves falling with no forest under them are all out from this many a second
const FAR_FULL: f64 = 60.0;

/// how strong the gust at x is, against a calm gust's peak
fn gust(air: &ClimateNow, x: f64) -> f64 {
    gust_at(air, x) / CALM_WIND.1
}

/// leaves per second now: by the season, more in a gust, a flurry in a storm, none in snow
fn rate_of(air: &ClimateNow, g: f64) -> f64 {
    let s = air.c.season.clamp(0.0, 3.0);
    let a = (s.floor() as usize).min(2);
    let base = RATE[a] + (RATE[a + 1] - RATE[a]) * (s - a as f64);
    let storm = ((air.c.wind.gust - CALM_WIND.1) / (1.0 - CALM_WIND.1)).max(0.0);
    let bare = 1.0 - smoothstep(0.0, SNOW_STOP, air.c.snow.max(air.pack));
    base * (1.0 + GUST_RATE * g) * (1.0 + FLURRY * storm) * bare
}

/// how many of the leaves with no forest under them fall here, 0 … 1
pub fn fall_share(air: &ClimateNow) -> f64 {
    (rate_of(air, gust(air, 0.0)) / FAR_FULL).min(1.0)
}

/// how wide leaf l shows, -1 … 1 (below 0 its back): a seed's and a tumbling leaf's turn is an angle in flight
pub fn shows_of(l: &Leaf) -> f64 {
    if !l.resting && (l.frame == 2 || l.tumble) {
        l.turn.cos()
    } else {
        l.turn.clamp(-1.0, 1.0)
    }
}

pub struct Fall {
    pub leaves: Vec<Leaf>,
    pub shed: usize,
    spawns: Vec<Spawn>,
    r: Mulberry32,
    due: f64,
}

impl Fall {
    /// a fall from `spawns` that has not started (reset() starts it)
    pub fn new(spawns: Vec<Spawn>) -> Fall {
        Fall { leaves: vec![], shed: 0, spawns, r: Mulberry32::new(1), due: 0.0 }
    }

    /// a new forest: its crowns' undersides; runs PREWARM seconds of `air`, its wind's clock run back, so leaves lie
    /// and fall already. `still` (reduced motion): only leaves lying on the floor
    pub fn reset(&mut self, spawns: Vec<Spawn>, seed: f64, air: &ClimateNow, floor: &dyn Fn(f64) -> f64, still: bool) {
        self.spawns = spawns;
        // rng(seed): `seed | 0`, JS's ToInt32
        self.r = Mulberry32::new(seed as i64 as u32);
        self.leaves.clear();
        self.due = 0.0;
        self.shed = 0;
        if self.spawns.is_empty() {
            return;
        }
        if still {
            let n = (rate_of(air, 0.0) * (REST[0] + REST[1]) * 0.5 + 0.5).floor() as usize;
            for _ in 0..n {
                if self.leaves.len() >= FALL_MAX {
                    break;
                }
                let i = self.spawn(floor);
                let mut l = self.leaves[i].clone();
                l.x = WORLD.x0 + self.r.next() * (WORLD.x1 - WORLD.x0);
                self.land(&mut l, floor);
                lie(&mut l, 1.0);
                l.age = self.r.next() * l.rest * 0.8;
                self.leaves[i] = l;
            }
            return;
        }
        let mut warm = air.clone();
        warm.wind_time -= PREWARM;
        let mut t = 0.0;
        while t < PREWARM {
            warm.wind_time += STEP;
            self.advance(STEP, &warm, floor);
            t += STEP;
        }
    }

    pub fn step(&mut self, dt: f64, air: &ClimateNow, floor: &dyn Fn(f64) -> f64) {
        self.advance(dt, air, floor);
    }

    /// each spawn's season, as the forest's goes on
    pub fn spawns_mut(&mut self) -> &mut [Spawn] {
        &mut self.spawns
    }

    fn advance(&mut self, dt: f64, air: &ClimateNow, floor: &dyn Fn(f64) -> f64) {
        if self.spawns.is_empty() {
            return;
        }
        // a leaf now and then, more in a gust (the gust where the crowns are: the middle of the world will do)
        self.due += dt * rate_of(air, gust(air, 0.0) * 0.6 + gust(air, WORLD.x0 * 0.5) * 0.4);
        while self.due >= 1.0 {
            self.due -= 1.0;
            if self.leaves.len() < FALL_MAX {
                self.spawn(floor);
            }
            if self.leaves.len() > FALL_MAX - ROOM {
                self.hasten();
            }
        }
        let mut i = self.leaves.len();
        while i > 0 {
            i -= 1;
            let mut l = self.leaves[i].clone();
            l.age += dt;
            if l.resting {
                if l.settle < 1.0 {
                    let settle = (l.settle + dt / SETTLE).min(1.0);
                    lie(&mut l, settle);
                }
                l.alpha = 1.0 - ((l.age - l.rest) / SINK_AWAY).clamp(0.0, 1.0);
                if l.alpha <= 0.0 {
                    self.leaves.remove(i);
                } else {
                    self.leaves[i] = l;
                }
                continue;
            }
            l.alpha = (l.age / 0.6).min(1.0);
            self.fly(&mut l, dt, air);
            let over = l.y - floor(l.x);
            if l.near {
                // one close to the eye passes below the view before it lands, fading out over its last NEAR_FADE
                l.alpha = l.alpha.min(smoothstep(0.0, NEAR_FADE, over));
                if over <= 0.0 {
                    self.leaves.remove(i);
                    continue;
                }
            } else if over <= l.above {
                self.land(&mut l, floor);
            }
            self.leaves[i] = l;
        }
    }

    fn fly(&mut self, l: &mut Leaf, dt: f64, air: &ClimateNow) {
        let par = if l.near { 1.6 } else if l.front { 1.0 } else { 0.8 };
        let w = wind_at(air, l.x);
        let drop = 1.0 + RAIN_DROP * air.c.rain;
        let swing = l.swing * (1.0 - RAIN_SWING * air.c.rain);
        if l.frame == 2 {
            // the seed: its wing spins it, so it drops slowly and almost straight, the wind carrying it
            l.turn += l.spin * dt;
            l.x += w * 0.8 * par * dt;
            l.y -= l.speed * 0.55 * drop * par * dt;
            return;
        }
        l.phase += l.rate * dt * (1.0 + 0.6 * gust(air, l.x));
        let sw = l.phase.sin();
        let cw = l.phase.cos();
        if l.tumble {
            l.turn += l.spin * dt;
            l.rot += l.spin * 0.25 * dt;
            l.x += (w + 0.3 * swing * l.rate * cw) * par * dt;
            l.y -= l.speed * 1.25 * drop * par * dt;
        } else {
            // a pendulum: fastest through the middle of a swing, where it also drops fastest
            l.x += (w + swing * l.rate * cw) * par * dt;
            l.y -= l.speed * (0.35 + 1.1 * cw * cw) * drop * par * dt;
            l.rot += (0.75 * sw - (l.rot - l.spin)) * (6.0 * dt).min(1.0);
            l.turn = 0.3 + 0.85 * (l.phase * 0.5 + l.spin).sin() * sw;
        }
        // the wind roughens it a little
        l.x += (self.r.next() - 0.5) * 6.0 * dt * par;
    }

    /// a new leaf just under a crown's underside; its index
    fn spawn(&mut self, floor: &dyn Fn(f64) -> f64) -> usize {
        let r = &mut self.r;
        let s = &self.spawns[(r.next() * self.spawns.len() as f64).floor() as usize];
        let side = if r.next() < 0.5 { -1.0 } else { 1.0 };
        let f = r.next();
        let half = if side < 0.0 { s.left } else { s.right };
        // under the superellipse, a little inside its hanging edge
        let x = s.cx + side * f * half * 0.9;
        let y = s.cy - (1.0 - f.powf(s.round)).powf(1.0 / s.round) * s.ry - 30.0 - r.next() * 40.0;
        let near = r.next() < NEAR;
        let front = near || r.next() < 0.55 - 0.3 * s.depth;
        let late = s.season + 0.25 + 0.6 * r.next();
        let seed = s.kind == 3 && s.season > 0.7 && r.next() < 0.3;
        let two = s.kind == 1 || s.kind == 2;
        // the fields in fall.ts's order: each draw where its object literal makes it
        let frame = if seed { 2 } else if two && late > 2.3 && r.next() < 0.7 { 1 } else { 0 };
        let size = (if near { 2.6 + 0.8 * r.next() } else if front { 1.0 + 0.35 * r.next() } else { 0.75 + 0.2 * r.next() }) * if seed { 1.3 } else { 1.0 };
        let rot = (r.next() - 0.5) * 1.2;
        let phase = r.next() * PI * 2.0;
        let swing = SWING[0] + (SWING[1] - SWING[0]) * r.next();
        let rate = 1.3 + 1.2 * r.next();
        let speed = FALL_SPEED[0] + (FALL_SPEED[1] - FALL_SPEED[0]) * r.next();
        let spin = if seed {
            (if r.next() < 0.5 { -1.0 } else { 1.0 }) * (14.0 + 6.0 * r.next())
        } else if r.next() < 0.25 {
            (if r.next() < 0.5 { -1.0 } else { 1.0 }) * (4.0 + 4.0 * r.next())
        } else {
            (r.next() - 0.5) * 0.8
        };
        let rest = REST[0] + (REST[1] - REST[0]) * r.next();
        // where it will lie: on the moss's top or down among its cushions
        let above = -30.0 + 34.0 * r.next();
        let l = Leaf {
            x,
            y: y.max(floor(x) + 60.0),
            kind: s.kind,
            frame,
            season: late.min(3.0),
            size,
            rot,
            turn: 1.0,
            squash: 1.0,
            sink: 0.0,
            front,
            near,
            haze: if near { 0.0 } else if front { 0.15 * s.depth } else { 0.15 + 0.3 * s.depth },
            alpha: 0.0,
            resting: false,
            phase,
            swing,
            rate,
            speed,
            spin,
            tumble: !seed && spin.abs() > 2.0,
            age: 0.0,
            rest,
            above,
            settle: 0.0,
            landed: [0.0, 1.0],
            lies: [0.0, 1.0, 1.0],
        };
        self.leaves.push(l);
        self.shed += 1;
        self.leaves.len() - 1
    }

    /// it comes to rest: lying flat in the moss, so seen from the side squashed, tipped with the floor's slope
    fn land(&mut self, l: &mut Leaf, floor: &dyn Fn(f64) -> f64) {
        let r = &mut self.r;
        l.resting = true;
        l.age = 0.0;
        l.alpha = 1.0;
        l.y = floor(l.x) + l.above;
        let slope = (floor(l.x + 8.0) - floor(l.x - 8.0)).atan2(16.0);
        let lies = PI / 2.0 + slope + (r.next() - 0.5) * 1.1;
        let turn = if r.next() < 0.75 { 1.0 } else { -1.0 };
        let squash = 0.5 + 0.35 * r.next();
        l.lies = [lies + 2.0 * PI * ((l.rot - lies) / (2.0 * PI) + 0.5).floor(), turn, squash];
        l.landed = [l.rot, shows_of(l)];
        l.sink = 0.3 + 0.6 * (-l.above / 30.0).clamp(0.0, 1.0);
        l.settle = 0.0;
    }

    /// the oldest lying leaf not yet sinking away starts to
    fn hasten(&mut self) {
        let mut o: Option<usize> = None;
        for (i, l) in self.leaves.iter().enumerate() {
            if l.resting && l.age < l.rest && o.is_none_or(|o| l.age > self.leaves[o].age) {
                o = Some(i);
            }
        }
        if let Some(o) = o {
            self.leaves[o].rest = self.leaves[o].age;
        }
    }
}

/// a landed leaf `settle` of the way into lying
fn lie(l: &mut Leaf, settle: f64) {
    let e = smooth(settle);
    l.settle = settle;
    l.rot = l.landed[0] + (l.lies[0] - l.landed[0]) * e;
    l.turn = l.landed[1] + (l.lies[1] - l.landed[1]) * e;
    l.squash = 1.0 + (l.lies[2] - 1.0) * e;
}
