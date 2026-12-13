//! buried.ts: treasure (a chest, coins, pots, a sword…, raw gems) and stones scattered through the soil horizons,
//! each claiming its disc in the soil, so what is read later keeps clear of it. The random numbers are drawn in the
//! order JS evaluates buried.ts's expressions.
use crate::manifest::Manifest;
use crate::rng::{span, Mulberry32};
use crate::space::{Shape, Soil, SoilKind};

#[derive(Clone, Debug, serde::Deserialize)]
pub struct Buried {
    /// the picture in the library's atlases
    pub frame: String,
    /// its centre: x in the world, view units below the forest floor
    pub x: f64,
    pub depth: f64,
    pub scale: f64,
    pub tilt: f64,
    pub flip: bool,
}

pub const BURIED_MAX: usize = 160;
pub const TREASURE_FEW: usize = 7;
pub const TREASURE_MAX: usize = 11;
const TOP: f64 = 150.0;
const DEEP: f64 = 1700.0;
const STONE_TRIES: usize = 420;
const STONE_CHANCE: [f64; 4] = [0.12, 0.3, 0.55, 1.0];
const STONES: [&str; 11] = ["stones/00", "stones/01", "stones/02", "stones/03", "stones/04", "stones/07", "stones/08", "stones/10", "stones/11", "inclusions/00", "inclusions/01"];

/// the treasure sheet and the crystals sheet, 16 each
fn treasure() -> Vec<String> {
    ["treasure", "crystals"].iter().flat_map(|s| (0..16).map(move |i| format!("{s}/{i:02}"))).collect()
}

/// the radius a frame needs at a scale, whatever its turn
pub fn reach(m: &Manifest, frame: &str, scale: f64) -> f64 {
    let f = m.frame(frame);
    0.5 * f.w.hypot(f.h) * f.s * scale
}

pub fn is_gem(frame: &str) -> bool {
    frame.starts_with("crystals/")
}

pub fn is_treasure(frame: &str) -> bool {
    frame.starts_with("treasure/") || is_gem(frame)
}

/// treasure and stones for a ground (buried.ts readBuried)
pub fn read_buried(m: &Manifest, r: &mut Mulberry32, bands: [f64; 3], x0: f64, x1: f64, soil: &mut Soil) -> Vec<Buried> {
    let mut out: Vec<Buried> = vec![];
    // place(frame, scale, tilt, gap, depth): false where it found no room
    let mut place = |r: &mut Mulberry32, out: &mut Vec<Buried>, frame: &str, scale: f64, tilt: f64, gap: f64, depth: &dyn Fn(&mut Mulberry32, f64) -> f64| -> bool {
        let rad = reach(m, frame, scale);
        let lo = TOP + rad;
        if lo >= DEEP {
            return false;
        }
        let x = span(r, x0 + rad, x1 - rad);
        let d = DEEP.min(depth(r, lo));
        if !soil.free(x, d, rad + gap, 0) {
            return false;
        }
        let tilt = span(r, -tilt, tilt);
        let flip = r.next() < 0.5;
        out.push(Buried { frame: frame.to_string(), x, depth: d, scale, tilt, flip });
        soil.claim(if is_treasure(frame) { SoilKind::Treasure } else { SoilKind::Stone }, "buried", Shape::Disc { x, depth: d, r: rad });
        true
    };
    let mut pick = treasure();
    for i in (1..pick.len()).rev() {
        let j = (r.next() * (i + 1) as f64).floor() as usize;
        pick.swap(i, j);
    }
    let n = TREASURE_FEW + (r.next() * (TREASURE_MAX - TREASURE_FEW + 1) as f64).floor() as usize;
    for p in pick.iter().take(n) {
        for _ in 0..24 {
            let scale = span(r, 0.9, 1.1);
            if place(r, &mut out, p, scale, 0.35, 90.0, &|r, lo| lo + (DEEP - lo) * r.next().powf(1.7)) {
                break;
            }
        }
    }
    for _ in 0..STONE_TRIES {
        if out.len() >= BURIED_MAX {
            break;
        }
        let frame = STONES[(r.next() * STONES.len() as f64).floor() as usize];
        let d = span(r, TOP, DEEP);
        let h = if d < bands[0] { 0 } else if d < bands[1] { 1 } else if d < bands[2] { 2 } else { 3 };
        if r.next() >= STONE_CHANCE[h] {
            continue;
        }
        let scale = span(r, 0.75, 1.3);
        place(r, &mut out, frame, scale, 0.6, 10.0, &|_, lo| lo.max(d));
    }
    out
}
