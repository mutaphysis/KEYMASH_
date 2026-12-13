//! space.ts: who takes which place, in the soil and on the floor, so features avoid, follow or react to each other
//! with one set of rules. Readers claim what they occupy while they read (world.rs); later readers ask. Everything
//! in the soil is floor-relative: x in the world, depth below the floor at that x.
//!
//! The order a query finds pieces in is the TS's (cell by cell, claims in the order they came, each piece once):
//! nearest keeps the first of equals, and steer's walls decide ties in that order, so the readers that steer (the
//! roots, the mycelium) grow the same nets.
use std::collections::HashMap;

use crate::ground::{Terrain, SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS};

/// what can take room in the soil
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SoilKind {
    Stone,
    Treasure,
    Pool,
    Air,
    Root,
    Tunnel,
    Burrow,
    Hypha,
}

impl SoilKind {
    fn bit(self) -> u16 {
        1 << self as u16
    }
}

/// a set of kinds, as a query asks for them
pub fn kinds(k: &[SoilKind]) -> u16 {
    k.iter().fold(0, |m, k| m | k.bit())
}
const EVERY: u16 = 0xff;

/// a claim's shape: a disc; a chain of capsules (x, depth, radius per point, consecutive points joined); a pool's
/// hollow (`up` over its centre, `down` under it)
#[derive(Clone, Debug)]
pub enum Shape {
    Disc { x: f64, depth: f64, r: f64 },
    Capsules { pts: Vec<f32> },
    Hollow { x: f64, depth: f64, half_width: f64, up: f64, down: f64, seed: f64 },
}

/// the nearest claim to a point: how far outside it (negative: inside), the way out (unit), whose
#[derive(Clone, Debug)]
pub struct Hit {
    pub dist: f64,
    pub nx: f64,
    pub nd: f64,
    pub kind: SoilKind,
    pub owner: &'static str,
    pub id: usize,
}

#[derive(Clone, Debug)]
pub struct SoilClaim {
    pub id: usize,
    pub kind: SoilKind,
    pub owner: &'static str,
    pub shape: Shape,
}

/// the soil's hash grid: square cells this many view units across; this many cells either way at most
const CELL: f64 = 16.0;
const CELL_LIM: i32 = 500;
/// steer looks at least this far ahead of a thing's edge, whatever its size
pub const STEER_AHEAD: f64 = 8.0;
const CELLS: i32 = 2 * CELL_LIM + 1;

fn key_of(i: i32, j: i32) -> u32 {
    ((i + 0x8000) as u32) << 16 | (j + 0x8000) as u32
}
fn bit_of(i: i32, j: i32) -> usize {
    ((i + CELL_LIM) * CELLS + j + CELL_LIM) as usize
}
fn cell_of(v: f64) -> i32 {
    ((v / CELL).floor() as i32).clamp(-CELL_LIM, CELL_LIM)
}

fn pieces(s: &Shape) -> usize {
    match s {
        Shape::Capsules { pts } => (pts.len() / 3).saturating_sub(1).max(1),
        _ => 1,
    }
}

/// the box (x0, depth0, x1, depth1) around piece `seg` of a shape
fn bbox(s: &Shape, seg: usize) -> [f64; 4] {
    match s {
        Shape::Disc { x, depth, r } => [x - r, depth - r, x + r, depth + r],
        Shape::Hollow { x, depth, half_width, up, down, .. } => [x - half_width, depth - up, x + half_width, depth + down],
        Shape::Capsules { pts: p } => {
            let a = seg * 3;
            let b = (seg + 1).min(p.len() / 3 - 1) * 3;
            let f = |i: usize| p[i] as f64;
            let r = f(a + 2).max(f(b + 2));
            [f(a).min(f(b)) - r, f(a + 1).min(f(b + 1)) - r, f(a).max(f(b)) + r, f(a + 1).max(f(b + 1)) + r]
        }
    }
}

/// how far (x, d) lies outside piece `seg` of a shape (negative: inside), and the way out (space.ts distance)
fn distance(s: &Shape, seg: usize, x: f64, d: f64) -> (f64, f64, f64) {
    let (dx, dd, r);
    match s {
        Shape::Hollow { x: sx, depth, half_width, up, down, .. } => {
            let ry = if d < *depth { *up } else { *down };
            let ex = (x - sx) / half_width;
            let ey = (d - depth) / ry;
            let k = ex.hypot(ey);
            let gx = ex / half_width;
            let gy = ey / ry;
            let g = gx.hypot(gy);
            let n = if g > 0.0 { (gx / g, gy / g) } else { (0.0, -1.0) };
            return ((k - 1.0) * half_width.min(*up).min(*down), n.0, n.1);
        }
        Shape::Disc { x: sx, depth, r: sr } => {
            dx = x - sx;
            dd = d - depth;
            r = *sr;
        }
        Shape::Capsules { pts: p } => {
            let a = seg * 3;
            let b = (seg + 1).min(p.len() / 3 - 1) * 3;
            let f = |i: usize| p[i] as f64;
            let (ax, ad) = (f(a), f(a + 1));
            let (bx, bd) = (f(b) - ax, f(b + 1) - ad);
            let l2 = bx * bx + bd * bd;
            let t = if l2 > 0.0 { (((x - ax) * bx + (d - ad) * bd) / l2).clamp(0.0, 1.0) } else { 0.0 };
            dx = x - ax - bx * t;
            dd = d - ad - bd * t;
            r = f(a + 2) + (f(b + 2) - f(a + 2)) * t;
        }
    }
    let l = dx.hypot(dd);
    // on the axis itself: out upward, toward the floor
    let n = if l > 0.0 { (dx / l, dd / l) } else { (0.0, -1.0) };
    (l - r, n.0, n.1)
}

/// whether (ux, ud) heads into none of steer's walls
fn clear(walls: &[f64], ux: f64, ud: f64) -> bool {
    walls.chunks(3).all(|w| w[0] * ux + w[1] * ud >= -1e-9)
}

/// the claims of some kinds in a hash grid, brought up to date when asked (space.ts Index)
struct Index {
    mask: u16,
    grid: HashMap<u32, Vec<u32>>,
    occupied: Vec<u32>,
    upto: usize,
}

/// a piece in a grid: its claim's id + the piece × 2²⁰
const PIECE: u32 = 0x100000;

pub struct Soil {
    terrain: Terrain,
    pub claims: Vec<SoilClaim>,
    first: Vec<usize>,
    total: usize,
    seen: Vec<u32>,
    stamp: u32,
    found: Vec<(usize, usize)>,
    indices: HashMap<u16, Index>,
}

impl Soil {
    pub fn new(terrain: &Terrain) -> Soil {
        Soil { terrain: terrain.clone(), claims: vec![], first: vec![], total: 0, seen: vec![], stamp: 0, found: vec![], indices: HashMap::new() }
    }

    /// the horizon at a point, 0 leafy humus … 3 stony, bent as soil.glsl bends them
    pub fn horizon_at(&self, x: f64, depth: f64) -> u8 {
        let t = &self.terrain;
        soil_horizon(x, t.height_at(x) - depth, depth, t.bands, t.drift)
    }

    /// how deep the moss reaches at x (below it the soil shows)
    pub fn moss_depth(&self, x: f64) -> f64 {
        STRIP_H * (STRIP_MOSS * self.terrain.moss_at(x) - STRIP_LIFT)
    }

    pub fn claim(&mut self, kind: SoilKind, owner: &'static str, shape: Shape) -> usize {
        let id = self.claims.len();
        self.first.push(self.total);
        self.total += pieces(&shape);
        self.claims.push(SoilClaim { id, kind, owner, shape });
        id
    }

    /// the grid of claims of the kinds in `mask`, up to date
    fn index(&mut self, mask: u16) -> &Index {
        let ix = self.indices.entry(mask).or_insert_with(|| Index { mask, grid: HashMap::new(), occupied: vec![0; ((CELLS * CELLS) as usize).div_ceil(32)], upto: 0 });
        while ix.upto < self.claims.len() {
            let c = &self.claims[ix.upto];
            ix.upto += 1;
            if ix.mask & c.kind.bit() == 0 {
                continue;
            }
            for seg in 0..pieces(&c.shape) {
                let [x0, d0, x1, d1] = bbox(&c.shape, seg);
                let r = c.id as u32 + seg as u32 * PIECE;
                for i in cell_of(x0)..=cell_of(x1) {
                    for j in cell_of(d0)..=cell_of(d1) {
                        ix.grid.entry(key_of(i, j)).or_default().push(r);
                        let b = bit_of(i, j);
                        ix.occupied[b >> 5] |= 1 << (b & 31);
                    }
                }
            }
        }
        ix
    }

    /// every piece of a claim of `mask` that may reach into the box, each once, into `found`
    fn around(&mut self, x0: f64, d0: f64, x1: f64, d1: f64, mask: u16) {
        let (i0, i1, j0, j1) = (cell_of(x0), cell_of(x1), cell_of(d0), cell_of(d1));
        let mut found = std::mem::take(&mut self.found);
        found.clear();
        if ((i1 - i0 + 1) * (j1 - j0 + 1)) as usize > self.claims.len() * 4 {
            for c in &self.claims {
                if mask & c.kind.bit() == 0 {
                    continue;
                }
                for seg in 0..pieces(&c.shape) {
                    found.push((c.id, seg));
                }
            }
            self.found = found;
            return;
        }
        if self.seen.len() < self.total {
            self.seen.resize(self.total.max(self.seen.len() * 2), 0);
        }
        self.stamp += 1;
        let stamp = self.stamp;
        self.index(mask);
        let ix = &self.indices[&mask];
        for i in i0..=i1 {
            for j in j0..=j1 {
                let b = bit_of(i, j);
                if ix.occupied[b >> 5] & (1 << (b & 31)) == 0 {
                    continue;
                }
                for &r in &ix.grid[&key_of(i, j)] {
                    let (id, seg) = ((r % PIECE) as usize, (r / PIECE) as usize);
                    let at = self.first[id] + seg;
                    if self.seen[at] == stamp {
                        continue;
                    }
                    self.seen[at] = stamp;
                    found.push((id, seg));
                }
            }
        }
        self.found = found;
    }

    /// the nearest claim of `mask` (soil kinds; EVERY if 0) within `reach` of the point
    pub fn nearest(&mut self, x: f64, depth: f64, reach: f64, mask: u16) -> Option<Hit> {
        let mask = if mask == 0 { EVERY } else { mask };
        self.around(x - reach, depth - reach, x + reach, depth + reach, mask);
        let (mut hit, mut best, mut nx, mut nd) = (None, reach, 0.0, 0.0);
        for &(id, seg) in &self.found {
            let (dist, ox, od) = distance(&self.claims[id].shape, seg, x, depth);
            if dist > best || (hit.is_some() && dist == best) {
                continue;
            }
            (best, nx, nd, hit) = (dist, ox, od, Some(id));
        }
        hit.map(|id| {
            let c = &self.claims[id];
            Hit { dist: best, nx, nd, kind: c.kind, owner: c.owner, id }
        })
    }

    /// whether a disc of radius r at the point keeps clear of every claim of `mask` (EVERY if 0)
    pub fn free(&mut self, x: f64, depth: f64, r: f64, mask: u16) -> bool {
        let mask = if mask == 0 { EVERY } else { mask };
        self.around(x - r, depth - r, x + r, depth + r, mask);
        !self.found.iter().any(|&(id, seg)| distance(&self.claims[id].shape, seg, x, depth).0 <= r)
    }

    /// the one way around obstacles (space.ts steer): the heading a thing of radius r going `heading` should take at
    /// the point to slide along what is in its way instead of into it
    pub fn steer(&mut self, x: f64, depth: f64, heading: f64, r: f64, mask: u16) -> f64 {
        let mask = if mask == 0 { EVERY } else { mask };
        let ahead = r.max(STEER_AHEAD);
        let reach = r + ahead;
        self.around(x - reach, depth - reach, x + reach, depth + reach, mask);
        let mut walls: Vec<f64> = Vec::new();
        for &(id, seg) in &self.found {
            let (dist, ox, od) = distance(&self.claims[id].shape, seg, x, depth);
            if dist >= reach {
                continue;
            }
            walls.extend([ox, od, dist - r]);
        }
        if walls.is_empty() {
            return heading;
        }
        let (hx, hd) = (heading.cos(), heading.sin());
        let (mut ux, mut ud) = (hx, hd);
        let mut deepest = 0.0;
        let mut out = None;
        for (i, w) in walls.chunks(3).enumerate() {
            if w[2] < deepest {
                deepest = w[2];
                out = Some(i * 3);
            }
        }
        if !clear(&walls, hx, hd) {
            let mut best = f64::NEG_INFINITY;
            for w in walls.chunks(3) {
                for s in [1.0, -1.0] {
                    let (tx, td) = (-w[1] * s, w[0] * s);
                    let dot = tx * hx + td * hd;
                    if dot > best && clear(&walls, tx, td) {
                        (best, ux, ud) = (dot, tx, td);
                    }
                }
            }
            if best == f64::NEG_INFINITY {
                // a pocket: the direction that leaves the most room after a step of `ahead`
                let mut room = f64::NEG_INFINITY;
                let mut try_dir = |tx: f64, td: f64| {
                    let worst = walls.chunks(3).map(|w| w[2] + ahead * (w[0] * tx + w[1] * td)).fold(f64::INFINITY, f64::min);
                    if worst > room {
                        (room, ux, ud) = (worst, tx, td);
                    }
                };
                for w in walls.chunks(3) {
                    try_dir(w[0], w[1]);
                }
                for k in 0..32 {
                    let a = k as f64 * std::f64::consts::PI / 16.0;
                    try_dir(a.cos(), a.sin());
                }
            }
        }
        if let Some(o) = out {
            let w = (-deepest / r.max(1.0)).min(1.0);
            ux = ux * (1.0 - w) + walls[o] * w;
            ud = ud * (1.0 - w) + walls[o + 1] * w;
        }
        if ux == hx && ud == hd {
            heading
        } else {
            ud.atan2(ux)
        }
    }

    /// dry everywhere: nothing wets the soil yet
    pub fn wet_at(&self, _x: f64, _depth: f64) -> f64 {
        0.0
    }
}

/// soil.glsl's constants
const PATCH: f64 = 1.0;
const HEX_K: f64 = 3.4641016;
const SWELL: f64 = 240.0;
const SWELL_SCALE: [f64; 2] = [620.0, 380.0];
const TONGUE: f64 = 110.0;
const TONGUE_SCALE: [f64; 2] = [150.0, 110.0];
const JITTER: f64 = 40.0;
const POCKETS: f64 = 0.74;
const LENS: f64 = 190.0;
const POCKET_SCALE: f64 = 170.0;

/// noise.glsl's hash12 in the GPU's 32-bit floats (an f32 operation rounds as Math.fround after the double one does)
pub fn hash12(px: f64, py: f64) -> f64 {
    let fract = |v: f32| v - v.floor();
    let k = 0.1031f32;
    let mut x = fract(px as f32 * k);
    let mut y = fract(py as f32 * k);
    let mut z = x;
    let c = 33.33f32;
    let dot = x * (y + c) + y * (z + c) + z * (x + c);
    x += dot;
    y += dot;
    z += dot;
    fract((x + y) * z) as f64
}

pub fn vnoise(px: f64, py: f64) -> f64 {
    let (ix, iy) = (px.floor(), py.floor());
    let (mut fx, mut fy) = (px - ix, py - iy);
    fx = fx * fx * (3.0 - 2.0 * fx);
    fy = fy * fy * (3.0 - 2.0 * fy);
    let mix = |p: f64, q: f64, k: f64| p * (1.0 - k) + q * k;
    mix(mix(hash12(ix, iy), hash12(ix + 1.0, iy), fx), mix(hash12(ix, iy + 1.0), hash12(ix + 1.0, iy + 1.0), fx), fy)
}

pub fn fbm(px: f64, py: f64) -> f64 {
    0.55 * vnoise(px, py) + 0.3 * vnoise(px * 2.03 + 7.1, py * 2.03 + 7.1) + 0.15 * vnoise(px * 4.1 + 3.3, py * 4.1 + 3.3)
}

/// the horizon soil.glsl shows at world point (x, y), `depth` under the floor there: 0 leafy humus … 3 stony (the hex
/// vertex nearest the point decides, the one the shader weights most)
pub fn soil_horizon(x: f64, y: f64, depth: f64, bands: [f64; 3], drift: [f64; 2]) -> u8 {
    let sx = x / SOIL_TILE * HEX_K / PATCH;
    let sy = -y / SOIL_TILE * HEX_K / PATCH;
    let kx = sx - 0.57735027 * sy;
    let ky = 1.15470054 * sy;
    let (bx, by) = (kx.floor(), ky.floor());
    let (fx, fy) = (kx - bx, ky - by);
    let z = 1.0 - fx - fy;
    let (vx, vy) = if z > 0.0 {
        if z >= fy && z >= fx {
            (bx, by)
        } else if fy >= fx {
            (bx, by + 1.0)
        } else {
            (bx + 1.0, by)
        }
    } else if -z >= 1.0 - fy && -z >= 1.0 - fx {
        (bx + 1.0, by + 1.0)
    } else if 1.0 - fy >= 1.0 - fx {
        (bx + 1.0, by)
    } else {
        (bx, by + 1.0)
    };
    let wx = (vx + 0.5 * vy) * PATCH * SOIL_TILE / HEX_K;
    let wy = -(0.8660254 * vy * PATCH * SOIL_TILE / HEX_K);
    let mut d = depth + y - wy;
    d += (fbm(wx / SWELL_SCALE[0] + drift[0], wy / SWELL_SCALE[1] + drift[1]) - 0.5) * SWELL;
    d += (fbm(wx / TONGUE_SCALE[0] + drift[0] + 17.0, wy / TONGUE_SCALE[1] + drift[1] + 17.0) - 0.5) * TONGUE;
    d += (hash12(vx + 91.0, vy + 91.0) - 0.5) * JITTER;
    let px = wx / POCKET_SCALE + drift[0] * 1.3 + 40.0;
    let py = wy / POCKET_SCALE + drift[1] * 1.3 + 40.0;
    if vnoise(px, py) > POCKETS {
        d += if vnoise(px * 0.37 + 9.0, py * 0.37 + 9.0) < 0.5 { -LENS } else { LENS };
    }
    if d < bands[0] {
        0
    } else if d < bands[1] {
        1
    } else if d < bands[2] {
        2
    } else {
        3
    }
}

/// what stands on the floor
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SurfaceKind {
    Trunk,
    Log,
    Stump,
    Plant,
    Mushroom,
    Molehill,
    Cast,
    Web,
    Snow,
}

#[derive(Clone, Debug)]
pub struct SurfaceClaim {
    pub id: usize,
    pub kind: SurfaceKind,
    pub owner: &'static str,
    pub x0: f64,
    pub x1: f64,
}

/// the floor's claims (space.ts Floor). Its ways up are kept; the walks built from them aren't ported (nothing reads
/// them yet)
pub struct Surface {
    terrain: Terrain,
    pub claims: Vec<SurfaceClaim>,
    raised: Vec<(usize, Box<dyn Fn(f64) -> f64 + Send + Sync>)>,
    pub ways: Vec<(usize, Vec<f32>)>,
}

impl Surface {
    pub fn new(terrain: &Terrain) -> Surface {
        Surface { terrain: terrain.clone(), claims: vec![], raised: vec![], ways: vec![] }
    }

    /// takes the floor from x0 to x1; `height` raises the top there by that much over the floor
    pub fn claim(&mut self, kind: SurfaceKind, owner: &'static str, x0: f64, x1: f64, height: Option<Box<dyn Fn(f64) -> f64 + Send + Sync>>) -> usize {
        let id = self.claims.len();
        self.claims.push(SurfaceClaim { id, kind, owner, x0: x0.min(x1), x1: x0.max(x1) });
        if let Some(h) = height {
            self.raised.push((id, h));
        }
        id
    }

    pub fn walk(&mut self, on: usize, pts: Vec<f32>) {
        self.ways.push((on, pts));
    }

    /// whether x0 … x1 is clear of every claim of `kinds` (all if empty)
    pub fn free(&self, x0: f64, x1: f64, kinds: &[SurfaceKind]) -> bool {
        let (a, b) = (x0.min(x1), x0.max(x1));
        !self.claims.iter().any(|c| (kinds.is_empty() || kinds.contains(&c.kind)) && c.x0 < b && a < c.x1)
    }

    /// the claims over x, front first
    pub fn at(&self, x: f64) -> Vec<&SurfaceClaim> {
        self.claims.iter().filter(|c| c.x0 <= x && x <= c.x1).rev().collect()
    }

    /// the top of what lies on the floor at x
    pub fn top_at(&self, x: f64) -> f64 {
        let mut up: f64 = 0.0;
        for (id, h) in &self.raised {
            let c = &self.claims[*id];
            if c.x0 <= x && x <= c.x1 {
                up = up.max(h(x));
            }
        }
        self.terrain.height_at(x) + up
    }
}
