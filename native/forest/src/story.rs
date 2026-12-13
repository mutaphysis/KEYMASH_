//! story.ts: the camera's story through one slice of forest, where the director looks while the slice grows. Each
//! shot a place, a zoom and how far the view stands over it; the director follows them on a spring.
//!
//!   follow   from a spore along the hyphae as they grow, close up
//!   net      zoomed out over the net as it reaches the roots, panning slowly deeper
//!   bloom    up again and in, to a mushroom just before it comes up, staying while it grows
//! then one finale until the journey, picked per forest: tour (mushrooms and plants), trees, treasure (under the
//! floor), web (the whole net, drifting).
use std::f64::consts::PI;

use crate::buried::{is_treasure, reach};
use crate::ease::ramp;
use crate::ground::WORLD;
use crate::hyphae::HYPHA_STRIDE;
use std::sync::Arc;

use crate::undergrowth::{life_at, shrooms, Shroom, GROW};
use crate::world::{manifest, World};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finale {
    Tour,
    Trees,
    Treasure,
    Web,
}

pub const FINALES: [Finale; 4] = [Finale::Tour, Finale::Trees, Finale::Treasure, Finale::Web];

impl Finale {
    pub fn name(self) -> &'static str {
        match self {
            Finale::Tour => "tour",
            Finale::Trees => "trees",
            Finale::Treasure => "treasure",
            Finale::Web => "web",
        }
    }

    /// seconds it is shown at the least before the journey
    fn least(self) -> f64 {
        match self {
            Finale::Trees => 18.0,
            Finale::Web => 24.0,
            Finale::Treasure => TREASURE_HOLD * TREASURE_LEAST as f64,
            Finale::Tour => 0.0,
        }
    }
}

/// where the camera wants to be: the world point it looks at, its zoom, and how far above y the view's middle
/// stands, a share of the view's height
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shot {
    pub name: &'static str,
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
    pub lift: f64,
}

pub const FOLLOW: f64 = 12.0;
pub const FOLLOW_ZOOM: [f64; 2] = [3.0, 2.0];
const FOLLOW_R: f64 = 160.0;
const FOLLOW_NEW: f64 = 2.0;
pub const NET_ZOOM: f64 = 0.85;
const NET_DEEPEN: f64 = 160.0;
const NET_DEEPEN_TIME: f64 = 12.0;
const NET_LEAST: f64 = 6.0;
pub const BLOOM_LEAD: f64 = 3.0;
pub const BLOOM_FROM: f64 = FOLLOW + BLOOM_LEAD + NET_LEAST;
pub const BLOOM_TILL: f64 = 40.0;
const NET_HOLD: f64 = 12.0;
const BLOOM_STAY: f64 = 2.0;
pub const BLOOM_ZOOM: f64 = 2.6;
const ABOVE: f64 = 0.18;
pub const TOUR_ZOOM: f64 = 1.4;
pub const TOUR_HOLD: f64 = 6.0;
const TOUR_APART: f64 = 240.0;
pub const TOUR_EDGE: f64 = 560.0;
pub const TREES_ZOOM: f64 = 0.6;
const TREES_LIFT: f64 = 0.3;
const TREES_HOLD: f64 = 9.0;
const TREES_APART: f64 = 400.0;
const TREES_EDGE: f64 = 1000.0;
pub const TREASURE_ZOOM: [f64; 2] = [1.2, 4.0];
const TREASURE_PUSH: f64 = 0.15;
const TREASURE_FIT: f64 = 110.0;
const TREASURE_MIN: f64 = 40.0;
const TREASURE_STOPS: usize = 4;
const TREASURE_HOLD: f64 = 6.0;
const TREASURE_LEAST: usize = 3;
const TREASURE_APART: f64 = 200.0;
pub const WEB_ZOOM: f64 = 0.6;
const WEB_DRIFT: f64 = 150.0;
const WEB_SWAY: f64 = 48.0;

/// stops along the floor (sorted by x) taken back and forth, from the one nearest `start` (a step on if that is
/// within `apart`), toward the side with more
fn back_and_forth<T: Copy>(stops: &[T], x_of: impl Fn(&T) -> f64, start: f64, apart: f64) -> Vec<T> {
    let mut i = 0usize;
    for k in 1..stops.len() {
        if (x_of(&stops[k]) - start).abs() < (x_of(&stops[i]) - start).abs() {
            i = k;
        }
    }
    let up = stops.len() - 1 - i >= i;
    if (x_of(&stops[i]) - start).abs() < apart && stops.len() > 1 {
        i = if up { i + 1 } else { i - 1 };
    }
    let n = stops.len();
    let lap = (2 * (n - 1)).max(1);
    let t0 = if up { i } else { (lap - i) % lap };
    (0..lap)
        .map(|k| {
            let t = (t0 + k) % lap;
            stops[if t < n { t } else { lap - t }]
        })
        .collect()
}

/// of sorted `xs`, those at least `apart` after the last one kept
fn spaced<T: Copy>(xs: &[T], x_of: impl Fn(&T) -> f64, apart: f64) -> Vec<T> {
    let mut out: Vec<T> = vec![];
    for x in xs {
        if out.last().is_none_or(|l| x_of(x) - x_of(l) >= apart) {
            out.push(*x);
        }
    }
    out
}

/// the first index in sorted `a` whose value is at least v
fn lower_bound(a: &[f32], v: f64) -> usize {
    a.partition_point(|&x| (x as f64) < v)
}

pub struct Story {
    world: Arc<World>,
    /// the net's points by birth: their world places, births (Float32Arrays in the TS)
    px: Vec<f32>,
    py: Vec<f32>,
    births: Vec<f32>,
    front: [f64; 2],
    grown: usize,
    sum: [f64; 2],
    /// the bloom shot's mushroom, of the world's
    bloom: Option<usize>,
    pub finale: Finale,
    treasures: Vec<[f64; 3]>,
    stops: Option<Vec<[f64; 3]>>,
    web: [f64; 2],
}

impl Story {
    /// `finale`: the one to end with if the forest has something for it, instead of its pick
    pub fn new(world: Arc<World>, finale: Option<Finale>) -> Story {
        let m = manifest();
        let g = &world.terrain;
        let h = &world.hyphae;
        let n = h.pts.len() / HYPHA_STRIDE;
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&a, &b| h.pts[a * HYPHA_STRIDE + 3].partial_cmp(&h.pts[b * HYPHA_STRIDE + 3]).unwrap());
        let mut px = vec![0f32; n];
        let mut py = vec![0f32; n];
        let mut births = vec![0f32; n];
        for (k, &i) in order.iter().enumerate() {
            let x = h.pts[i * HYPHA_STRIDE];
            px[k] = x;
            py[k] = (g.height_at(x as f64) - h.pts[i * HYPHA_STRIDE + 1] as f64) as f32;
            births[k] = h.pts[i * HYPHA_STRIDE + 3];
        }
        // the spore it starts from: the one nearest the world's middle among the first born
        let mut start = 0;
        let mut k = 1;
        while k < n && births[k] as f64 <= births[0] as f64 + 0.01 {
            if px[k].abs() < px[start].abs() {
                start = k;
            }
            k += 1;
        }
        let front = if n > 0 { [px[start] as f64, py[start] as f64] } else { [0.0, g.height_at(0.0)] };
        let treasures_all: Vec<[f64; 3]> = world
            .buried
            .iter()
            .filter(|b| is_treasure(&b.frame))
            .map(|b| [b.x, g.height_at(b.x) - b.depth, reach(m, &b.frame, b.scale)])
            .collect();
        let mut s = Story { world: world.clone(), px, py, births, front, grown: 0, sum: [0.0, 0.0], bloom: None, finale: Finale::Tour, treasures: vec![], stops: None, web: [0.0, 0.0] };
        // the mushroom to watch come up: of those coming up within BLOOM_FROM … BLOOM_TILL, the one nearest the net's
        // middle by then; else the last to come up after the follow shot
        let near = s.middle(BLOOM_FROM)[0];
        let by = |from: f64| world.shrooms.iter().enumerate().filter(move |(_, m)| m.delay >= from && m.delay <= BLOOM_TILL);
        let nearest = by(BLOOM_FROM).fold(None::<(usize, &Shroom)>, |b, m| match b {
            Some(b) if (m.1.x - near).abs() >= (b.1.x - near).abs() => Some(b),
            _ => Some(m),
        });
        s.bloom = nearest
            .or_else(|| {
                by(FOLLOW + BLOOM_LEAD).fold(None::<(usize, &Shroom)>, |b, m| match b {
                    Some(b) if m.1.delay <= b.1.delay => Some(b),
                    _ => Some(m),
                })
            })
            .map(|(i, _)| i);
        // the finale: one the forest has something for
        let in_reach: Vec<[f64; 3]> =
            treasures_all.into_iter().filter(|t| t[2] >= TREASURE_MIN && t[0] >= WORLD.x0 + TOUR_EDGE && t[0] <= WORLD.x1 - TOUR_EDGE).collect();
        let mut biggest = in_reach;
        biggest.sort_by(|a, b| b[2].partial_cmp(&a[2]).unwrap());
        biggest.truncate(TREASURE_STOPS);
        biggest.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap());
        s.treasures = spaced(&biggest, |t| t[0], TREASURE_APART);
        let can: Vec<Finale> =
            FINALES.iter().copied().filter(|f| (*f != Finale::Treasure || s.treasures.len() >= TREASURE_LEAST) && (*f != Finale::Web || n > 0)).collect();
        s.finale = match finale {
            Some(f) if can.contains(&f) => f,
            _ => can[(can.len() - 1).min((world.finale * can.len() as f64).floor() as usize)],
        };
        if n > 0 {
            s.web = s.middle(f64::INFINITY);
        }
        s
    }

    fn bloom_shroom(&self) -> Option<&Shroom> {
        self.bloom.map(|i| &self.world.shrooms[i])
    }

    fn finale_at(&self) -> f64 {
        if self.px.is_empty() { 0.0 } else { self.bloom_at()[1] }
    }

    /// whether the story has had its say at `age`: its finale shown long enough
    pub fn done(&self, age: f64) -> bool {
        age - self.finale_at() >= self.finale.least()
    }

    fn middle(&self, age: f64) -> [f64; 2] {
        let to = lower_bound(&self.births, age);
        let (mut x, mut y) = (0.0, 0.0);
        for k in 0..to {
            x += self.px[k] as f64;
            y += self.py[k] as f64;
        }
        if to > 0 { [x / to as f64, y / to as f64] } else { [0.0, 0.0] }
    }

    fn bloom_at(&self) -> [f64; 2] {
        match self.bloom_shroom() {
            Some(m) => [m.delay - BLOOM_LEAD, m.delay + GROW + BLOOM_STAY],
            None => [FOLLOW + NET_HOLD, FOLLOW + NET_HOLD],
        }
    }

    /// the shot at `age` seconds into the slice's life (asked frame by frame, `age` never going back)
    pub fn at(&mut self, age: f64) -> Shot {
        let [bloom0, bloom1] = self.bloom_at();
        if self.px.is_empty() {
            return self.end(age, 0.0);
        }
        if age < FOLLOW.min(bloom0) {
            return self.follow(age);
        }
        if age < bloom0 {
            return self.net(age);
        }
        if age < bloom1 {
            let m = self.bloom_shroom().unwrap();
            return Shot { name: "bloom", x: m.x, y: self.world.terrain.height_at(m.x), zoom: BLOOM_ZOOM, lift: ABOVE };
        }
        self.end(age, bloom1)
    }

    fn floor_at(&self, x: f64) -> f64 {
        self.world.terrain.height_at(x)
    }

    fn end(&mut self, age: f64, from: f64) -> Shot {
        let since = (age - from).max(0.0);
        match self.finale {
            Finale::Web => {
                let drift = WEB_DRIFT * (2.0 * PI * since / WEB_SWAY).sin();
                return Shot { name: "web", x: self.web[0] + drift, y: self.web[1], zoom: WEB_ZOOM, lift: 0.0 };
            }
            Finale::Tour => return self.tour(age, from),
            _ => {}
        }
        let start = self.bloom_shroom().map_or(0.0, |m| m.x);
        if self.finale == Finale::Trees {
            if self.stops.is_none() {
                let (lo, hi) = (WORLD.x0 + TREES_EDGE, WORLD.x1 - TREES_EDGE);
                let mut xs: Vec<f64> = self.world.trees.iter().map(|t| t.x).filter(|&x| x >= lo && x <= hi).collect();
                xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
                let mut xs = spaced(&xs, |x| *x, TREES_APART);
                if xs.is_empty() {
                    xs.push(start.max(lo).min(hi));
                }
                self.stops = Some(back_and_forth(&xs, |x| *x, start, TREES_APART).iter().map(|&x| [x, self.floor_at(x), TREES_ZOOM]).collect());
            }
            let stops = self.stops.as_ref().unwrap();
            let [x, y, _] = stops[(since / TREES_HOLD).floor() as usize % stops.len()];
            return Shot { name: "trees", x, y, zoom: TREES_ZOOM, lift: TREES_LIFT };
        }
        let [lo, hi] = TREASURE_ZOOM;
        if self.stops.is_none() {
            self.stops = Some(back_and_forth(&self.treasures, |t| t[0], start, TREASURE_APART).iter().map(|&[x, y, r]| [x, y, (TREASURE_FIT / r).max(lo).min(hi)]).collect());
        }
        let stops = self.stops.as_ref().unwrap();
        let [x, y, zoom] = stops[(since / TREASURE_HOLD).floor() as usize % stops.len()];
        let push = 1.0 - TREASURE_PUSH * (1.0 - ramp(since % TREASURE_HOLD, 0.0, TREASURE_HOLD));
        Shot { name: "treasure", x, y, zoom: zoom * push, lift: 0.0 }
    }

    fn follow(&mut self, age: f64) -> Shot {
        let lo = lower_bound(&self.births, age - FOLLOW_NEW);
        let hi = lower_bound(&self.births, age);
        let (mut sx, mut sy, mut n) = (0.0, 0.0, 0);
        for k in lo..hi {
            let dx = self.px[k] as f64 - self.front[0];
            let dy = self.py[k] as f64 - self.front[1];
            if dx * dx + dy * dy > FOLLOW_R * FOLLOW_R {
                continue;
            }
            sx += self.px[k] as f64;
            sy += self.py[k] as f64;
            n += 1;
        }
        if n > 0 {
            self.front = [sx / n as f64, sy / n as f64];
        }
        let k = ramp(age, 0.0, FOLLOW);
        Shot { name: "follow", x: self.front[0], y: self.front[1], zoom: FOLLOW_ZOOM[0] + (FOLLOW_ZOOM[1] - FOLLOW_ZOOM[0]) * k, lift: 0.0 }
    }

    fn net(&mut self, age: f64) -> Shot {
        let to = lower_bound(&self.births, age);
        while self.grown < to {
            self.sum[0] += self.px[self.grown] as f64;
            self.sum[1] += self.py[self.grown] as f64;
            self.grown += 1;
        }
        let n = self.grown.max(1) as f64;
        let deeper = NET_DEEPEN * ramp(age, FOLLOW, NET_DEEPEN_TIME);
        Shot { name: "net", x: self.sum[0] / n, y: self.sum[1] / n - deeper, zoom: NET_ZOOM, lift: 0.0 }
    }

    fn tour(&mut self, age: f64, from: f64) -> Shot {
        if self.stops.is_none() {
            // what stands on the floor then, not within TOUR_EDGE of the world's sides, TOUR_APART apart at the least
            let (lo, hi) = (WORLD.x0 + TOUR_EDGE, WORLD.x1 - TOUR_EDGE);
            let kinds = shrooms(manifest());
            let w = &self.world;
            let mut xs: Vec<f64> = w
                .shrooms
                .iter()
                .filter(|m| life_at(kinds, m, age, false).is_some())
                .map(|m| m.x)
                .chain(w.plants.iter().filter(|p| !p.hill).map(|p| p.x))
                .filter(|&x| x >= lo && x <= hi)
                .collect();
            xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let mut stops = spaced(&xs, |x| *x, TOUR_APART);
            let start = self.bloom_shroom().map_or(0.0, |m| m.x);
            if stops.is_empty() {
                stops.push(start.max(lo).min(hi));
            }
            self.stops = Some(back_and_forth(&stops, |x| *x, start, TOUR_APART).iter().map(|&x| [x, self.floor_at(x), TOUR_ZOOM]).collect());
        }
        let stops = self.stops.as_ref().unwrap();
        let [x, y, _] = stops[((age - from).max(0.0) / TOUR_HOLD).floor() as usize % stops.len()];
        Shot { name: "tour", x, y, zoom: TOUR_ZOOM, lift: ABOVE }
    }
}
