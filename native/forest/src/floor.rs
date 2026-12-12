//! The forest floor's mesh (layers/curve.ts, layers/ground.ts build): the moss-and-soil strip laid along the curve,
//! three rows of vertices a column, and the lookup the shaders read the floor from (shaders/groundat.glsl).
use crate::ground::{Terrain, STRIP_H, STRIP_LIFT, STRIP_MOSS, STRIP_TILE, WORLD};

/// columns of the mesh, this far apart, reaching MARGIN past the world's sides
pub const COL: f64 = 8.0;
pub const MARGIN: f64 = 320.0;
pub const COLS: usize = ((WORLD.x1 - WORLD.x0 + 2.0 * MARGIN) / COL) as usize + 1;
/// floats per vertex: position, uv, depth, where the moss ends in its column
pub const STRIDE: usize = 6;
/// floats per column of the floor's lookup: the curve's y, u, the strip's height, its moss
pub const AT_STRIDE: usize = 4;

/// the normal into the ground under curve `f` at x, blended with straight down so steep bits don't fold over
pub fn inward(f: impl Fn(f64) -> f64, x: f64) -> [f64; 2] {
    let ty = f(x + COL) - f(x - COL);
    let tl = (2.0 * COL).hypot(ty);
    let nx = (ty / tl) * 0.6;
    let ny = ((-2.0 * COL) / tl) * 0.6 - 0.4;
    let nl = nx.hypot(ny);
    [nx / nl, ny / nl]
}

/// triangle indices: two quads per column pair, upper (the strip) and lower (the soil)
pub fn row_triangles() -> Vec<u16> {
    let mut idx = Vec::with_capacity((COLS - 1) * 12);
    for i in 0..COLS - 1 {
        let (a, b) = ((i * 3) as u16, (i * 3 + 3) as u16);
        for r in [0, 1] {
            idx.extend_from_slice(&[a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1]);
        }
    }
    idx
}

/// the floor of a terrain: its vertices (COLS × 3 × STRIDE) and its lookup (COLS × AT_STRIDE), f32 as uploaded
pub struct Floor {
    pub verts: Vec<f32>,
    pub at: Vec<f32>,
}

/// layers/ground.ts build(): the moss stretched or squeezed by moss_at, the soil keeping its size; u counts from x = 0.
/// JS computes in doubles and stores into Float32Arrays, then reads those back for the arc's last step: so does this
pub fn build(g: &Terrain) -> Floor {
    let mut v = vec![0f32; COLS * 3 * STRIDE];
    let mut at = vec![0f32; COLS * AT_STRIDE];
    let h = STRIP_H;
    let lift = STRIP_LIFT * h;
    let (mut arc, mut u0, mut px, mut py) = (0.0, 0.0, 0.0, 0.0);
    let set = |dst: &mut [f32], vals: &[f64]| {
        for (d, s) in dst.iter_mut().zip(vals) {
            *d = *s as f32;
        }
    };
    for i in 0..COLS {
        let x = WORLD.x0 - MARGIN + i as f64 * COL;
        let y = g.height_at(x) + lift;
        if i > 0 {
            arc += (x - px).hypot(y - py);
        }
        if x <= 0.0 {
            u0 = arc;
        }
        px = x;
        py = y;
        let [nx, ny] = inward(|x| g.height_at(x), x);
        let s = g.moss_at(x);
        let hc = h * (STRIP_MOSS * s + 1.0 - STRIP_MOSS);
        let m = (STRIP_MOSS * s) / (STRIP_MOSS * s + 1.0 - STRIP_MOSS);
        let (bx, by) = (x + nx * hc, y + ny * hc);
        let o = i * 3 * STRIDE;
        set(&mut v[o..], &[x, y, arc, 0.0, -lift, m]);
        set(&mut v[o + STRIDE..], &[bx, by, arc, 1.0, g.height_at(bx) - by, m]);
        set(&mut v[o + 2 * STRIDE..], &[bx, WORLD.bottom, arc, 1.0 + (by - WORLD.bottom) / hc, g.height_at(bx) - WORLD.bottom, m]);
        set(&mut at[i * AT_STRIDE..], &[y - lift, arc, hc, m]);
    }
    // arc length → strip repeats, from x = 0
    for i in 0..COLS * 3 {
        v[i * STRIDE + 2] = ((v[i * STRIDE + 2] as f64 - u0) / STRIP_TILE) as f32;
    }
    for i in 0..COLS {
        at[i * AT_STRIDE + 1] = ((at[i * AT_STRIDE + 1] as f64 - u0) / STRIP_TILE) as f32;
    }
    Floor { verts: v, at }
}
