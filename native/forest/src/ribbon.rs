//! ribbon.ts: floor-relative polylines (roots, hyphae) as meshes. Per point a vertex pair across the line, mitred at a
//! bend, a quad between neighbouring pairs whose diagonal keeps both triangles turning one way; world y baked from the
//! floor sampled every FLOOR_STEP units. A forest's ribbons are built once (the web rewrites lines in place as they
//! grow; nothing here does yet), so the dirty ranges and the wireframe's edges are left out: the vertices and
//! triangles are ribbon.ts's, float for float.
use crate::ground::{Terrain, WORLD};

pub const RIBBON_SIZES: [u32; 6] = [2, 2, 1, 1, 1, 1];
pub const RIBBON_FLOATS: usize = 8;
pub const CAP_FLOATS: usize = 2;
pub const POINT_FLOATS: usize = 3;
pub const MITER_LIMIT: f64 = 2.0;
const MAX_VERTICES: usize = 65536;
const EPS: f64 = 1e-3;
const FOLD: f64 = 1e-6;
const FLOOR_STEP: f64 = 2.0;
const FLOOR_MARGIN: f64 = 400.0;

/// how far out a line's ribbon reaches from its centre: radius * widen + pad
#[derive(Clone, Copy)]
pub struct Reach {
    pub widen: f64,
    pub pad: f64,
}

pub struct Ribbons {
    pub verts: Vec<f32>,
    pub tris: Vec<u16>,
    pub stride: usize,
    pub point_stride: usize,
    pub extra_at: usize,
    pub caps: bool,
    pub vertex_count: usize,
    pub tri_count: usize,
    pub line_count: usize,
    line_tri: Vec<usize>,
    lines: usize,
    pair_count: usize,
    pair_cap: usize,
    points: usize,
    floor_y: Vec<f64>,
    floor_n: usize,
    floor_x0: f64,
    start: f64,
    end: f64,
}

impl Ribbons {
    pub fn new(points: usize, lines: usize, extra: usize, caps: bool) -> Ribbons {
        let extra_at = RIBBON_FLOATS + if caps { CAP_FLOATS } else { 0 };
        let stride = extra_at + extra;
        let pairs = points + if caps { 2 * lines } else { 0 };
        assert!(2 * pairs <= MAX_VERTICES, "Ribbons: {} vertices, 16-bit indices hold {MAX_VERTICES}", 2 * pairs);
        let floor_n = ((WORLD.x1 - WORLD.x0 + 2.0 * FLOOR_MARGIN) / FLOOR_STEP).ceil() as usize + 1;
        Ribbons {
            verts: vec![0.0; 2 * pairs * stride],
            tris: vec![0; 6 * pairs],
            stride,
            point_stride: POINT_FLOATS + extra,
            extra_at,
            caps,
            vertex_count: 0,
            tri_count: 0,
            line_count: 0,
            line_tri: Vec::with_capacity(lines),
            lines,
            pair_count: 0,
            pair_cap: pairs,
            points,
            floor_y: vec![],
            floor_n,
            floor_x0: WORLD.x0 - FLOOR_MARGIN,
            start: 0.0,
            end: 0.0,
        }
    }

    /// the floats each vertex attribute takes, in order (RIBBON_SIZES, the caps', then the extras as one)
    pub fn sizes(&self) -> Vec<u32> {
        let mut s = RIBBON_SIZES.to_vec();
        if self.caps {
            s.push(2);
        }
        s
    }

    fn floor_at(&self, t: &Terrain, x: f64) -> f64 {
        let f = (x - self.floor_x0) / FLOOR_STEP;
        let i = f.floor();
        if i < 0.0 || i as usize >= self.floor_n - 1 {
            return t.height_at(x);
        }
        let i = i as usize;
        self.floor_y[i] + (self.floor_y[i + 1] - self.floor_y[i]) * (f - i as f64)
    }

    /// the triangle indices of lines a … b - 1: the first, how many
    pub fn tris_of(&self, a: usize, b: usize) -> (usize, usize) {
        if a >= b || b > self.line_count {
            return (0, 0);
        }
        let end = if b < self.line_count { self.line_tri[b] } else { self.tri_count };
        (self.line_tri[a], end - self.line_tri[a])
    }

    /// adds a line of `count` points of `pts` from point `first`, on terrain `t`; its id, or None when full
    pub fn add(&mut self, t: &Terrain, pts: &[f32], first: usize, count: usize, reach: Reach, along0: f64) -> Option<usize> {
        if self.floor_y.is_empty() {
            self.floor_y = (0..self.floor_n).map(|i| t.height_at(self.floor_x0 + i as f64 * FLOOR_STEP)).collect();
        }
        let room = count.max(1);
        let pairs = room + if self.caps { 2 } else { 0 };
        let id = self.line_count;
        if id >= self.lines || room > self.points || self.pair_count + pairs > self.pair_cap {
            return None;
        }
        self.line_count += 1;
        self.line_tri.push(self.tri_count);
        let widen = if reach.widen.is_finite() { reach.widen.max(0.0) } else { 1.0 } as f32 as f64;
        let pad = if reach.pad.is_finite() { reach.pad.max(0.0) } else { 0.0 } as f32 as f64;
        let a0 = 2 * self.pair_count;
        for q in 0..pairs - 1 {
            self.quad(self.tri_count + 6 * q, a0 + 2 * q, false);
        }
        let pair0 = self.pair_count;
        let tri0 = self.tri_count;
        self.tri_count += 6 * (pairs - 1);
        self.pair_count += pairs;
        self.vertex_count = 2 * self.pair_count;
        self.write(t, pts, first, count, room, pairs, pair0, tri0, widen, pad, along0);
        Some(id)
    }

    fn quad(&mut self, ti: usize, a: usize, flip: bool) {
        let a = a as u16;
        self.tris[ti..ti + 6].copy_from_slice(&[a, a + 1, if flip { a + 3 } else { a + 2 }, if flip { a } else { a + 1 }, a + 3, a + 2]);
    }

    #[allow(clippy::too_many_arguments)]
    fn write(&mut self, t: &Terrain, pts: &[f32], first: usize, count: usize, room: usize, pairs: usize, pair0: usize, tri0: usize, widen: f64, pad: f64, along0: f64) {
        let p_ = self.point_stride;
        let s_ = self.stride;
        let extra = p_ - POINT_FLOATS;
        let n = count.min(room).min((pts.len() / p_).saturating_sub(first));
        let o0 = 2 * pair0 * s_;
        let o1 = o0 + 2 * pairs * s_;
        if n == 0 {
            self.verts[o0..o1].fill(0.0);
            return;
        }
        let (mut cx, mut cy, mut rad) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        for k in 0..n {
            let p = (first + k) * p_;
            let mut x = pts[p] as f64;
            let mut d = pts[p + 1] as f64;
            let r = pts[p + 2] as f64;
            if !x.is_finite() {
                x = if k > 0 { cx[k - 1] } else { 0.0 };
            }
            if !d.is_finite() {
                d = if k > 0 { self.floor_at(t, x) - cy[k - 1] } else { 0.0 };
            }
            cx[k] = x;
            cy[k] = self.floor_at(t, x) - d;
            rad[k] = if r > 0.0 && r < f64::INFINITY { r } else { 0.0 };
        }
        let m1 = n.saturating_sub(1);
        let (mut sx, mut sy, mut sl) = (vec![0.0; m1], vec![0.0; m1], vec![0.0; m1]);
        let (mut tx, mut ty, mut tl) = (vec![0.0; m1], vec![0.0; m1], vec![0.0; m1]);
        let (mut first_real, mut last_real) = (-1i64, -1i64);
        for k in 0..m1 {
            let dx = cx[k + 1] - cx[k];
            let dy = cy[k + 1] - cy[k];
            let l = dx.hypot(dy);
            if l > EPS {
                sx[k] = dx / l;
                sy[k] = dy / l;
                sl[k] = l;
                if first_real < 0 {
                    first_real = k as i64;
                }
                last_real = k as i64;
            } else {
                sl[k] = 0.0;
                sx[k] = f64::NAN;
            }
        }
        let mut al = vec![0.0; n];
        al[0] = along0;
        for k in 0..m1 {
            al[k + 1] = al[k] + sl[k];
        }
        let pick = |i: i64, sx: &[f64], sy: &[f64], sl: &[f64]| if i < 0 { (1.0, 0.0, 0.0) } else { (sx[i as usize], sy[i as usize], sl[i as usize]) };
        let (mut lx, mut ly, mut ll) = pick(last_real, &sx, &sy, &sl);
        for k in (0..m1).rev() {
            if !sx[k].is_nan() {
                (lx, ly, ll) = (sx[k], sy[k], sl[k]);
            }
            (tx[k], ty[k], tl[k]) = (lx, ly, ll);
        }
        (lx, ly, ll) = pick(first_real, &sx, &sy, &sl);
        for k in 0..m1 {
            if sx[k].is_nan() {
                (sx[k], sy[k], sl[k]) = (lx, ly, ll);
            } else {
                (lx, ly, ll) = (sx[k], sy[k], sl[k]);
            }
        }
        let (fx, fy) = if n > 1 { (tx[0], ty[0]) } else { (1.0, 0.0) };
        let (ex, ey) = if n > 1 { (sx[n - 2], sy[n - 2]) } else { (1.0, 0.0) };
        self.start = al[0];
        self.end = al[n - 1];
        let mut o = o0;
        if self.caps {
            let r = rad[0];
            let half = r * widen + pad;
            o = self.pair(t, o, cx[0] - fx * half, cy[0] - fy * half, -fy * half, fx * half, half, al[0] - half, r, pts, first * p_, extra);
        }
        for k in 0..n {
            let (ix, iy) = if k > 0 { (sx[k - 1], sy[k - 1]) } else { (fx, fy) };
            let (ox, oy) = if k < n - 1 { (tx[k], ty[k]) } else { (ex, ey) };
            let short = (if k > 0 { sl[k - 1] } else { f64::INFINITY }).min(if k < n - 1 { tl[k] } else { f64::INFINITY });
            let r = rad[k];
            let half = r * widen + pad;
            let mut bx = -iy - oy;
            let mut by = ix + ox;
            let bl = bx.hypot(by);
            let cross = ix * oy - iy * ox;
            let mut cos = 1.0;
            let m;
            let m_in;
            let inner;
            if bl < 1e-9 {
                bx = -iy;
                by = ix;
                m = MITER_LIMIT * half;
                m_in = m.min((0.5 * short).max(r));
                inner = 2;
            } else {
                bx /= bl;
                by /= bl;
                cos = -bx * iy + by * ix;
                m = half / cos.max(1.0 / MITER_LIMIT);
                let sin = (1.0 - cos * cos).max(0.0).sqrt();
                let keep = r / cos.max(1.0 / MITER_LIMIT);
                m_in = if sin > 1e-9 { m.min(((0.5 * short) / sin).max(keep)) } else { m };
                inner = if cross > 0.0 {
                    1
                } else if cross < 0.0 {
                    -1
                } else {
                    0
                };
            }
            let m_neg = if inner == -1 || inner == 2 { m_in } else { m };
            let m_pos = if inner == 1 || inner == 2 { m_in } else { m };
            let a_neg = half.min(m_neg * cos);
            let a_pos = half.min(m_pos * cos);
            o = self.pair_asym(t, o, cx[k], cy[k], bx, by, m_neg, m_pos, a_neg, a_pos, al[k], r, pts, (first + k) * p_, extra);
        }
        let last_pair = o - 2 * s_;
        for _ in 0..room - n {
            self.verts.copy_within(last_pair..last_pair + 2 * s_, o);
            o += 2 * s_;
        }
        if self.caps {
            let k = n - 1;
            let r = rad[k];
            let half = r * widen + pad;
            self.pair(t, o, cx[k] + ex * half, cy[k] + ey * half, -ey * half, ex * half, half, al[k] + half, r, pts, (first + k) * p_, extra);
        }
        self.diagonals(pairs, pair0, tri0);
    }

    /// splits each quad along the diagonal that keeps both its triangles turning the ribbon's way
    fn diagonals(&mut self, pairs: usize, pair0: usize, tri0: usize) {
        let s_ = self.stride;
        let a0 = 2 * pair0;
        for q in 0..pairs - 1 {
            let a = a0 + 2 * q;
            let ti = tri0 + 6 * q;
            let v = |i: usize| self.verts[i] as f64;
            let (ax, ay) = (v(a * s_), v(a * s_ + 1));
            let (bx, by) = (v((a + 1) * s_), v((a + 1) * s_ + 1));
            let (cx, cy) = (v((a + 2) * s_), v((a + 2) * s_ + 1));
            let (dx, dy) = (v((a + 3) * s_), v((a + 3) * s_ + 1));
            let abc = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
            let bdc = (dx - bx) * (cy - by) - (dy - by) * (cx - bx);
            let abd = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
            let adc = (dx - ax) * (cy - ay) - (dy - ay) * (cx - ax);
            let flip = !(abc <= FOLD && bdc <= FOLD) && abd <= FOLD && adc <= FOLD;
            if flip == (self.tris[ti + 2] as usize == a + 3) {
                continue;
            }
            self.quad(ti, a, flip);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn pair(&mut self, t: &Terrain, o: usize, x: f64, y: f64, nx: f64, ny: f64, half: f64, along: f64, r: f64, pts: &[f32], p: usize, extra: usize) -> usize {
        let l = nx.hypot(ny);
        let (ux, uy) = if l > 0.0 { (nx / l, ny / l) } else { (0.0, 1.0) };
        self.pair_asym(t, o, x, y, ux, uy, l, l, half, half, along, r, pts, p, extra)
    }

    #[allow(clippy::too_many_arguments)]
    fn pair_asym(&mut self, t: &Terrain, mut o: usize, x: f64, y: f64, bx: f64, by: f64, m_neg: f64, m_pos: f64, a_neg: f64, a_pos: f64, along: f64, r: f64, pts: &[f32], p: usize, extra: usize) -> usize {
        for side in [-1.0, 1.0] {
            let m = if side < 0.0 { m_neg } else { m_pos };
            let qx = bx * m * side;
            let qy = by * m * side;
            let px = x + qx;
            let py = y + qy;
            let depth = self.floor_at(t, px) - py;
            let v = &mut self.verts;
            v[o] = px as f32;
            v[o + 1] = py as f32;
            v[o + 2] = qx as f32;
            v[o + 3] = qy as f32;
            v[o + 4] = (if side < 0.0 { -a_neg } else { a_pos }) as f32;
            v[o + 5] = along as f32;
            v[o + 6] = r as f32;
            v[o + 7] = depth as f32;
            if self.caps {
                v[o + 8] = self.start as f32;
                v[o + 9] = self.end as f32;
            }
            let e = o + self.extra_at;
            for i in 0..extra {
                v[e + i] = pts[p + POINT_FLOATS + i];
            }
            o += self.stride;
        }
        o
    }
}
