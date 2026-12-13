//! crown.ts: the canopy over the trees, a crown of pieces each, and the season its leaves are in; the sun's flecks.
use crate::ease::smoothstep;
use crate::rng::Mulberry32;
use crate::trees::{Tree, TREES_MAX, TREE_SCALE};

#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct Piece {
    pub tree: usize,
    pub layer: usize,
    pub behind: bool,
    pub dx: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
    pub ry: f64,
    pub round: f64,
    pub wobble: f64,
}

#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct Crown {
    pub pieces: Vec<Piece>,
    pub season: f64,
    pub seasons: Vec<f64>,
}

/// per piece of a crown, back to front: layer, centre x, how far it strays, lowest point, half width from … to
const PLAN: [(usize, f64, f64, f64, f64, f64); 6] = [
    (0, 0.0, 90.0, 180.0, 720.0, 860.0),
    (1, -360.0, 90.0, 55.0, 380.0, 500.0),
    (1, 340.0, 90.0, 55.0, 380.0, 500.0),
    (2, -150.0, 70.0, -80.0, 280.0, 380.0),
    (2, 230.0, 70.0, -80.0, 280.0, 380.0),
    (3, 30.0, 90.0, -185.0, 230.0, 310.0),
];
const LOBE_CHANCE: f64 = 0.55;
const LOBE_Y: [f64; 2] = [-420.0, -250.0];
const LOBE_W: [f64; 2] = [0.36, 0.44];
const LOBE_MIN: f64 = 230.0;
const LOBE_AT: [f64; 2] = [0.45, 0.55];
pub const CROWN_PIECES: usize = (PLAN.len() + 1) * TREES_MAX;
pub const LAYERS: usize = 4;
pub const CROWN_OPAQUE: f64 = 0.85;
const MIN_BEND: f64 = 160.0;
const LEAF_LAG: [f64; 4] = [0.25, -0.4, 0.0, 0.2];
const PACE: f64 = 0.5;
const PAST_EDGE: f64 = 0.5;
const TILT_SLACK: f64 = 70.0;
const BEHIND_CHANCE: f64 = 0.7;

/// a + (b - a) · r, as readCrown's span(): (b - a) in floats, never folded (2.3 - 0.8 isn't 1.5)
fn span(r: &mut Mulberry32, a: f64, b: f64) -> f64 {
    a + (b - a) * r.next()
}

/// tree t's season in the forest's `season`: its kind of leaves and its own pace turn it earlier or later
pub fn tree_season(season: f64, t: &Tree) -> f64 {
    leaf_season(season, t.leaves, t.pace)
}

/// the same for a kind of leaves at a pace of its own (the far leaves': 0)
pub fn leaf_season(season: f64, leaves: usize, pace: f64) -> f64 {
    let autumn = smoothstep(0.3, 1.0, season) * (1.0 - smoothstep(2.4, 2.9, season));
    (season + (0.3 + 0.7 * autumn) * (LEAF_LAG[leaves] + PACE * pace)).clamp(0.0, 3.0)
}

/// the canopy over `trees`, which stand between x0 and x1, from its own stream; readCrown's draws in its order
pub fn read_crown(r: &mut Mulberry32, trees: &[Tree], x0: f64, x1: f64) -> Crown {
    let mut pieces: Vec<Piece> = Vec::new();
    for (tree, t) in trees.iter().enumerate() {
        let side = if r.next() < 0.5 { -1.0 } else { 1.0 };
        let lean = span(r, 40.0, 130.0) * side;
        let low = if r.next() < 0.5 { 3 } else { 4 };
        let back: i64 = if r.next() < BEHIND_CHANCE { if r.next() < 0.5 { 3 } else { 4 } } else { -1 };
        let rise = span(r, -30.0, 70.0);
        let mut add = |r: &mut Mulberry32, layer: usize, behind: bool, dx: f64, bottom: f64, w: f64, reach: [f64; 2]| {
            let skew = span(r, 0.05, 0.3) * side;
            let left = (w * (1.0 - skew)).max(reach[0]);
            let right = (w * (1.0 + skew)).max(reach[1]);
            let round = span(r, 1.7, 2.5);
            let ry = (w * span(r, 0.38, 0.55)).max((MIN_BEND * left.max(right)).sqrt() * if round > 2.0 { round / 2.0 } else { 1.0 });
            let wobble = span(r, 0.0, 6.3);
            pieces.push(Piece { tree, layer, behind, dx, bottom, left, right, ry, round, wobble });
        };
        // trees[tree ± 1] ?? trees[tree - 1] ?? trees[tree + 1]
        let get = |k: i64| if k >= 0 { trees.get(k as usize) } else { None };
        let d = if r.next() < 0.5 { -1 } else { 1 };
        let toward = get(tree as i64 + d).or_else(|| get(tree as i64 - 1)).or_else(|| get(tree as i64 + 1));
        if let Some(to) = toward {
            if r.next() < LOBE_CHANCE {
                let gap = (to.x - t.x) / TREE_SCALE;
                let w = LOBE_MIN.max(gap.abs() * span(r, LOBE_W[0], LOBE_W[1]));
                let dx = gap * span(r, LOBE_AT[0], LOBE_AT[1]);
                let bottom = span(r, LOBE_Y[0], LOBE_Y[1]) + rise;
                add(r, 0, true, dx, bottom, w, [0.0, 0.0]);
            }
        }
        for (i, &(layer, x, jx, y, w0, w1)) in PLAN.iter().enumerate() {
            let w = span(r, w0, w1);
            let dx = side * x + lean * (0.4 + 0.6 * (i as f64 / PLAN.len() as f64)) + span(r, -jx, jx);
            let reach = [
                if layer == 0 && tree == 0 { (t.x - x0) / TREE_SCALE + dx + TILT_SLACK + PAST_EDGE * w } else { 0.0 },
                if layer == 0 && tree == trees.len() - 1 { (x1 - t.x) / TREE_SCALE - dx + TILT_SLACK + PAST_EDGE * w } else { 0.0 },
            ];
            let mut bottom = y + rise + span(r, -50.0, 50.0);
            if i as i64 == low {
                bottom -= span(r, 50.0, 110.0);
            }
            add(r, layer, layer < 2 || i as i64 == back, dx, bottom, w, reach);
        }
    }
    // tree by tree from the back; each crown's pieces behind its trunk first, then the rest (stable: PLAN's order)
    let depth = |p: &Piece| trees[p.tree].depth;
    pieces.sort_by(|a, b| {
        depth(b)
            .partial_cmp(&depth(a))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.tree.cmp(&b.tree))
            .then(b.behind.cmp(&a.behind))
            .then(a.layer.cmp(&b.layer))
    });
    let pick = r.next();
    let season = if pick < 0.45 {
        span(r, 0.0, 0.25)
    } else if pick < 0.85 {
        span(r, 0.8, 2.3)
    } else {
        span(r, 2.75, 3.0)
    };
    Crown { pieces, season, seasons: trees.iter().map(|t| tree_season(season, t)).collect() }
}

/// the sun let through the canopy's gaps: how big a forest's flecks are, and what share of its gaps lets it through
pub type Flecks = [f64; 2];

pub fn read_flecks(r: &mut Mulberry32) -> Flecks {
    let size = 0.8 + 0.4 * r.next();
    [size, 0.3 + 0.08 * r.next()]
}

const FLECK_THIN: f64 = 0.05;
const FLECK_RAIN: f64 = 1.0;

/// the share of the gaps letting the sun through in the forest's season
pub fn fleck_share(f: &Flecks, season: f64) -> f64 {
    f[1] + FLECK_THIN * season
}

/// the flecks' share of their light in `rain`
pub fn fleck_light(rain: f64) -> f64 {
    (1.0 - FLECK_RAIN * rain).max(0.0)
}
