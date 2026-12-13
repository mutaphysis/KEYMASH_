//! undergrowth.ts: what grows out of the moss. Clumps of the library's plants along the floor and a few on the hill
//! behind; mushrooms in troops where the mycelium comes up (hyphae.rs rises), as the season has them, each coming up,
//! standing, rotting and coming back a little to the side (life_at). Random numbers are drawn in the order JS
//! evaluates undergrowth.ts's object literals and arguments.
use crate::ease::ramp;
use crate::ground::Terrain;
use crate::hyphae::Rise;
use crate::manifest::Manifest;
use crate::rng::{span, Mulberry32};
use crate::space::{Surface, SurfaceKind};
use crate::trees::Tree;

#[derive(Clone, Debug, serde::Deserialize)]
pub struct Plant {
    pub frame: String,
    pub x: f64,
    pub hill: bool,
    pub scale: f64,
    pub flip: bool,
    pub tilt: f64,
    pub sway: f64,
    pub phase: f64,
    pub turns: f64,
    pub summer: bool,
}

#[derive(Clone, Debug, serde::Deserialize)]
pub struct Shroom {
    pub kind: usize,
    pub rise: usize,
    pub x: f64,
    pub scale: f64,
    pub flip: bool,
    pub deep: f64,
    pub delay: f64,
    pub hold: f64,
    pub seed: f64,
}

pub const PLANTS_MAX: usize = 140;
pub const SHROOMS_MAX: usize = 40;

/// a plant of the library: its frame, how much larger it is drawn, how it sways, how far it browns, whether it is
/// gone in winter
struct Kind {
    frame: &'static str,
    size: [f64; 2],
    sway: f64,
    turns: f64,
    summer: bool,
}

const fn k(frame: &'static str, size: [f64; 2], sway: f64, turns: f64, summer: bool) -> Kind {
    Kind { frame, size, sway, turns, summer }
}

const CLUMPS: [&[Kind]; 4] = [
    &[
        k("bushes/02", [1.25, 1.6], 0.55, 1.0, false),
        k("plants/03", [1.5, 1.9], 0.7, 1.0, false),
        k("plants/04", [1.2, 1.45], 0.4, 1.0, true),
        k("plants/06", [1.0, 1.2], 0.3, 0.6, false),
        k("plants/05", [1.0, 1.15], 0.3, 0.6, false),
    ],
    &[
        k("plants/08", [1.3, 1.7], 1.0, 1.0, false),
        k("plants/02", [1.2, 1.5], 0.9, 1.0, false),
        k("plants/00", [1.2, 1.5], 1.0, 1.0, false),
        k("plants/01", [1.2, 1.5], 1.0, 1.0, false),
        k("plants/10", [1.3, 1.6], 0.5, 1.0, true),
    ],
    &[
        k("bushes/00", [0.85, 1.1], 0.35, 0.8, false),
        k("bushes/01", [0.9, 1.15], 0.35, 0.45, false),
        k("bushes/07", [0.9, 1.1], 0.3, 0.2, false),
        k("bushes/03", [0.85, 1.15], 0.18, 0.0, false),
        k("bushes/04", [1.0, 1.35], 0.25, 0.0, false),
    ],
    &[
        k("bushes/06", [0.95, 1.2], 0.12, 0.3, false),
        k("plants/09", [1.1, 1.35], 0.5, 1.0, false),
        k("plants/06", [1.0, 1.2], 0.3, 0.6, false),
        k("plants/07", [1.0, 1.2], 0.25, 0.7, true),
        k("bushes/05", [0.9, 1.15], 0.2, 0.0, false),
        k("plants/11", [1.05, 1.25], 0.6, 1.0, true),
    ],
];

const SKIP: [&str; 4] = ["life-inkcap/04", "life-amethyst/06", "life-corkscrew/04", "life-bonnets/01"];
pub const RARE: f64 = 0.04;

/// a kind of mushroom: its name, size, troop, seasons, whether made up; its life's frames and reach
pub struct ShroomKind {
    pub name: &'static str,
    pub size: [f64; 2],
    pub troop: f64,
    pub seasons: [f64; 4],
    pub rare: bool,
    pub grow: Vec<String>,
    pub decay: Vec<String>,
    pub reach: f64,
}

const KINDS: [(&str, [f64; 2], f64, [f64; 4], bool); 14] = [
    ("amanita", [1.3, 1.7], 3.0, [0.3, 1.0, 1.0, 0.0], false),
    ("porcini", [1.4, 1.8], 3.0, [0.6, 1.0, 0.8, 0.0], false),
    ("parasol", [1.15, 1.45], 2.0, [0.4, 1.0, 0.6, 0.0], false),
    ("inkcap", [1.5, 1.9], 4.0, [0.5, 1.0, 1.0, 0.5], false),
    ("bonnets", [1.7, 2.1], 2.0, [0.4, 1.0, 1.0, 0.7], false),
    ("ghost", [1.8, 2.2], 2.0, [0.3, 1.0, 1.0, 0.4], false),
    ("amethyst", [1.6, 2.0], 4.0, [0.3, 1.0, 1.0, 0.2], false),
    ("chanterelle", [1.6, 2.0], 3.0, [0.8, 1.0, 0.6, 0.0], false),
    ("corkscrew", [1.4, 1.7], 2.0, [0.5, 1.0, 1.0, 0.3], true),
    ("eye", [1.5, 1.8], 1.0, [0.5, 1.0, 1.0, 0.3], true),
    ("jellyfish", [1.5, 1.8], 2.0, [0.5, 1.0, 1.0, 0.3], true),
    ("pagoda", [1.25, 1.5], 1.0, [0.5, 1.0, 1.0, 0.3], true),
    ("skull", [1.6, 1.9], 1.0, [0.3, 1.0, 1.0, 0.5], true),
    ("unicorn", [1.4, 1.7], 1.0, [0.6, 1.0, 0.8, 0.2], true),
];

/// the mushrooms' kinds, their lives from the manifest
pub fn shrooms(m: &Manifest) -> &'static [ShroomKind] {
    static S: std::sync::OnceLock<Vec<ShroomKind>> = std::sync::OnceLock::new();
    S.get_or_init(|| {
        KINDS
            .iter()
            .map(|&(name, size, troop, seasons, rare)| {
                let seq = |k: &str| m.sequences.get(&format!("life-{name}.{k}")).cloned().unwrap_or_default();
                let grow: Vec<String> = seq("grow").into_iter().filter(|f| !SKIP.contains(&f.as_str())).collect();
                let decay = seq("decay");
                let reach = grow
                    .iter()
                    .chain(&decay)
                    .map(|f| {
                        let fr = m.frame(f);
                        fr.ax.max(fr.w - fr.ax) * fr.s
                    })
                    .fold(f64::NEG_INFINITY, f64::max);
                ShroomKind { name, size, troop, seasons, rare, grow, decay, reach }
            })
            .collect()
    })
}

const FRUITS: [f64; 4] = [0.5, 0.9, 1.0, 0.3];
pub const FRUIT_LEAST: usize = 2;
pub const GROW: f64 = 9.0;
pub const DECAY: f64 = 7.0;
const GONE: [f64; 2] = [6.0, 16.0];
const CROSS: f64 = 0.4;
const ROT: f64 = 0.75;
const WANDER: f64 = 70.0;
const FRUIT_LAG: [f64; 2] = [0.8, 2.5];
pub const MOSS_DEEP: [f64; 2] = [0.15, 0.55];
const CLUMP_SPACING: f64 = 115.0;
const HILL_SPACING: f64 = 260.0;
const HILL_CLEAR: f64 = 35.0;
pub const HILL_SHRINK: f64 = 0.72;
const TRUNK_CLEAR: f64 = 45.0;
const PLANT_FOOT: f64 = 12.0;
const SHROOM_FOOT: f64 = 8.0;
pub const SHROOM_EDGE: f64 = 120.0;

/// a season's weight between its four values (summer, turning, autumn's peak, winter)
fn by_season(w: &[f64; 4], season: f64) -> f64 {
    let s = season.clamp(0.0, 3.0);
    let i = (s.floor() as usize).min(2);
    w[i] + (w[i + 1] - w[i]) * (s - i as f64)
}

/// how far the season browns what turns
pub fn browned(season: f64) -> f64 {
    ((season - 0.4) / 1.6).clamp(0.0, 1.0) * if season > 2.6 { 0.85 } else { 1.0 }
}

/// how much of a summer plant stands in `season`: gone in winter
pub fn summer_shows(season: f64) -> f64 {
    let k = ((season - 2.45) / 0.3).clamp(0.0, 1.0);
    1.0 - k * k * (3.0 - 2.0 * k)
}

/// the plants of a forest (undergrowth.ts readPlants); each floor plant claims its foot's room
pub fn read_plants(r: &mut Mulberry32, trees: &[Tree], terrain: &Terrain, surface: &mut Surface, x0: f64, x1: f64) -> Vec<Plant> {
    let clear = |x: f64| trees.iter().all(|t| (t.x - x).abs() > TRUNK_CLEAR * t.scale);
    let hill_shows = |x: f64| terrain.ridge_at(x) - terrain.height_at(x) > HILL_CLEAR;
    let plant = |r: &mut Mulberry32, k: &Kind, x: f64, hill: bool, shrink: f64| {
        let scale = span(r, k.size[0], k.size[1]) * shrink * if hill { HILL_SHRINK } else { 1.0 };
        let flip = r.next() < 0.5;
        let tilt = span(r, -0.06, 0.06);
        let sway = k.sway * span(r, 0.8, 1.2);
        let phase = span(r, 0.0, 6.3);
        let turns = k.turns * span(r, 0.75, 1.15);
        Plant { frame: k.frame.to_string(), x, hill, scale, flip, tilt, sway, phase, turns, summer: k.summer }
    };
    let mut plants: Vec<Plant> = vec![];
    let mut x = x0 + span(r, 0.0, HILL_SPACING);
    while x < x1 && plants.len() < PLANTS_MAX / 5 {
        if hill_shows(x) && r.next() >= 0.25 {
            let c = CLUMPS[(r.next() * CLUMPS.len() as f64).floor() as usize];
            let k = &c[(r.next() * c.len() as f64).floor() as usize];
            plants.push(plant(r, k, x, true, 1.0));
        }
        x += HILL_SPACING * span(r, 0.6, 1.4);
    }
    let mut x = x0 + span(r, 0.0, CLUMP_SPACING);
    while x < x1 {
        if r.next() >= 0.15 {
            let c = CLUMPS[(r.next() * CLUMPS.len() as f64).floor() as usize];
            let n = 1 + (r.next().powf(1.2) * 6.0).floor() as usize;
            for i in 0..n {
                if plants.len() >= PLANTS_MAX {
                    break;
                }
                let px = x + if i == 0 { 0.0 } else { span(r, -70.0, 70.0) };
                if px < x0 || px > x1 || !clear(px) {
                    continue;
                }
                let k = if i == 0 { &c[(r.next() * 2usize.min(c.len()) as f64).floor() as usize] } else { &c[(r.next() * c.len() as f64).floor() as usize] };
                let shrink = if i == 0 { 1.0 } else { span(r, 0.75, 0.95) };
                let p = plant(r, k, px, false, shrink);
                surface.claim(SurfaceKind::Plant, "plants", px - PLANT_FOOT * p.scale, px + PLANT_FOOT * p.scale, None);
                plants.push(p);
            }
        }
        x += CLUMP_SPACING * span(r, 0.65, 1.5);
    }
    plants
}

/// the mushrooms of a forest (undergrowth.ts readShrooms): troops where the net comes up, as the season has them
pub fn read_shrooms(m: &Manifest, r: &mut Mulberry32, rises: &[Rise], season: f64, surface: &mut Surface, x0: f64, x1: f64) -> Vec<Shroom> {
    let kinds = shrooms(m);
    let mut out: Vec<Shroom> = vec![];
    let fruits = by_season(&FRUITS, season);
    let mut order: Vec<(usize, &Rise)> = rises.iter().enumerate().collect();
    order.sort_by(|a, b| a.1.birth.partial_cmp(&b.1.birth).unwrap());
    let troop = |r: &mut Mulberry32, out: &mut Vec<Shroom>, surface: &mut Surface, i_rise: usize, rise: &Rise| -> bool {
        let before = out.len();
        let weights: Vec<f64> = kinds.iter().map(|k| by_season(&k.seasons, season) * if k.rare { RARE } else { 1.0 }).collect();
        let sum: f64 = weights.iter().fold(0.0, |s, w| s + w);
        if sum <= 0.0 {
            return false;
        }
        let mut pick = r.next() * sum;
        let kind = weights
            .iter()
            .position(|w| {
                pick -= w;
                pick < 0.0
            })
            .unwrap_or(0);
        let k = &kinds[kind];
        let n = (SHROOMS_MAX - out.len()).min(1 + (r.next() * k.troop).floor() as usize);
        let delay = rise.birth + span(r, FRUIT_LAG[0], FRUIT_LAG[1]);
        for i in 0..n {
            let x = rise.x + if i == 0 { 0.0 } else { span(r, 18.0, 45.0) * if i % 2 == 1 { 1.0 } else { -1.0 } * (i as f64 / 2.0).ceil() };
            let scale = span(r, k.size[0], k.size[1]) * if i == 0 { 1.0 } else { span(r, 0.6, 0.85) };
            let foot = SHROOM_FOOT * scale;
            let reach = k.reach * scale + WANDER;
            if x - reach < x0 + SHROOM_EDGE || x + reach > x1 - SHROOM_EDGE || !surface.free(x - foot, x + foot, &[SurfaceKind::Trunk]) {
                continue;
            }
            surface.claim(SurfaceKind::Mushroom, "mushrooms", x - foot, x + foot, None);
            let flip = r.next() < 0.5;
            let deep = span(r, MOSS_DEEP[0], MOSS_DEEP[1]);
            let delay = delay + if i == 0 { 0.0 } else { span(r, 0.8, 4.0) };
            let hold = span(r, 25.0, 45.0);
            let seed = (r.next() * 2f64.powi(31)).floor();
            out.push(Shroom { kind, rise: i_rise, x, scale, flip, deep, delay, hold, seed });
        }
        out.len() > before
    };
    let mut fruited: Vec<usize> = vec![];
    for &(i, rise) in &order {
        if out.len() >= SHROOMS_MAX {
            break;
        }
        if r.next() >= fruits {
            continue;
        }
        if troop(r, &mut out, surface, i, rise) {
            fruited.push(i);
        }
    }
    for &(i, rise) in &order {
        if fruited.len() >= FRUIT_LEAST || out.len() >= SHROOMS_MAX {
            break;
        }
        if !fruited.contains(&i) && troop(r, &mut out, surface, i, rise) {
            fruited.push(i);
        }
    }
    out
}

/// a mushroom at a moment: two frames of its life, how far from the first to the second, where, how far sunk
#[derive(Clone, Debug)]
pub struct Life {
    pub a: String,
    pub b: String,
    pub k: f64,
    pub x: f64,
    pub sink: f64,
}

/// a small hash of a life's number (Math.imul's, in u32)
fn hashed(seed: f64, n: usize) -> f64 {
    let mut h = ((seed as i64 as u32) ^ ((n as u32 + 1).wrapping_mul(0x9e3779b1))).wrapping_mul(0x85ebca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2ae35);
    h ^= h >> 16;
    h as f64 / 2f64.powi(32)
}

const LIVES: usize = 1000;

fn lasts(m: &Shroom, n: usize) -> f64 {
    GROW + m.hold + DECAY + GONE[0] + (GONE[1] - GONE[0]) * hashed(m.seed, n)
}

fn wandered(m: &Shroom, n: usize) -> f64 {
    if n == 0 {
        m.x
    } else {
        m.x + (hashed(m.seed, n + 1000) * 2.0 - 1.0) * WANDER
    }
}

/// the latest life of m started by `t` (its number and when); summed from the delay each time (the TS keeps the sums;
/// summed in the same order they agree to the bit)
fn life_by(m: &Shroom, t: f64) -> Option<(usize, f64)> {
    if !t.is_finite() || !m.delay.is_finite() || !m.hold.is_finite() || t < m.delay {
        return None;
    }
    let (mut n, mut s) = (0, m.delay);
    while n + 1 < LIVES {
        let next = s + lasts(m, n);
        if next > t {
            break;
        }
        n += 1;
        s = next;
    }
    Some((n, s))
}

/// when a mushroom's lives start between `from` and `to`, and where: the moments it comes up
pub fn life_starts(m: &Shroom, from: f64, to: f64) -> Vec<(usize, f64, f64)> {
    let mut out = vec![];
    if from >= to || from.is_nan() || to.is_nan() {
        return out;
    }
    let (mut n, mut t) = if from > m.delay { life_by(m, from).unwrap_or((0, m.delay)) } else { (0, m.delay) };
    if !t.is_finite() || !m.hold.is_finite() {
        return out;
    }
    while t < to && n < LIVES {
        if t >= from {
            out.push((n, t, wandered(m, n)));
        }
        t += lasts(m, n);
        n += 1;
    }
    out
}

/// mushroom m at `t` seconds into its slice's life (undergrowth.ts lifeAt); `still`: it stands grown
pub fn life_at(kinds: &[ShroomKind], m: &Shroom, t: f64, still: bool) -> Option<Life> {
    let k = &kinds[m.kind];
    let grown = k.grow[k.grow.len() - 1].clone();
    if still {
        return Some(Life { a: grown.clone(), b: grown, k: 0.0, x: m.x, sink: 0.0 });
    }
    let (n, start) = life_by(m, t)?;
    let x = wandered(m, n);
    let mut s = t - start;
    let play = |seq: &[String], u: f64| {
        let f = (u * (seq.len() - 1) as f64).clamp(0.0, (seq.len() - 1) as f64);
        let i = (seq.len() - 2).min(f.floor() as usize);
        (seq[i].clone(), seq[i + 1].clone(), ramp(f - i as f64, 1.0 - CROSS, CROSS))
    };
    if s < GROW {
        let (a, b, k) = play(&k.grow, s / GROW);
        return Some(Life { a, b, k, x, sink: 0.0 });
    }
    s -= GROW;
    if s < m.hold {
        return Some(Life { a: grown.clone(), b: grown, k: 0.0, x, sink: 0.0 });
    }
    s -= m.hold;
    if s < DECAY {
        let u = s / DECAY;
        let (a, b, kk) = play(&k.decay, (u / ROT).min(1.0));
        return Some(Life { a, b, k: kk, x, sink: ((u - ROT) / (1.0 - ROT)).max(0.0) });
    }
    None
}

/// how much of a forest has fruited at `t`: the share of its mushrooms whose first one has come up whole
pub fn fruited(shrooms: &[Shroom], t: f64) -> f64 {
    if shrooms.is_empty() {
        return 1.0;
    }
    shrooms.iter().filter(|m| t >= m.delay + GROW).count() as f64 / shrooms.len() as f64
}
