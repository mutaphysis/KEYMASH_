//! slice.ts's canopy: per piece a ribbon along its U-shaped outline (the canopy strip's dense top inside, its leaves
//! hanging out) and a fan from high above for its body, drawn first, opaque, front to back, writing the depth every
//! later draw is tested against; the forest's painter's order (forestOrder) and the depth slots (assignSlots).
use std::f64::consts::PI;

use crate::assets::{gain, mean_color, Assets};
use crate::crown::{tree_season, Piece, CROWN_OPAQUE, CROWN_PIECES};
use crate::ground::{Terrain, WORLD};
use crate::gpu::{Bindings, Program};
use crate::manifest::Manifest;
use crate::trees::{Tree, TREES_MAX, TREE_SCALE};

use super::trunks::{tree_at, HAZE, SHADE_TRUNK};
use super::{buffer, Depth, Draw, Frame, Kit, Use};

/// each piece's outline: its underside in this many segments, between two straight sides
const CROWN_COLS: usize = 40;
/// columns per piece (the sides' tops, the underside's points) and vertices (three per column: the ribbon's inner
/// edge, where it stops being opaque, its outer edge; and the fan's centre)
const CROWN_COLUMNS: usize = CROWN_COLS + 3;
const CROWN_VERTS: usize = 3 * CROWN_COLUMNS + 1;
/// floats per vertex: position, uv, piece
const CROWN_STRIDE: usize = 5;
/// a piece's sides run up this far past the world's top (or its ellipse's centre, if that is higher)
const CROWN_ABOVE: f64 = 100.0;
/// the crowns' leaves are drawn this much smaller than the library measured them
const LEAF_SCALE: f64 = 0.7;
/// each piece reads the canopy strip this many strip widths on from the one before, so their cells don't line up
const PIECE_U: f64 = 2.37;
/// how far a piece's underside wobbles in and out, a share of its size
const WOBBLE: f64 = 0.07;
/// how light each layer of a crown's pieces is, back to front: further in, more shaded
const LAYER_SHADE: [f64; 4] = [0.6, 0.72, 0.86, 1.0];
/// the crown's strip cells are seeded apart from the ground's and the hill's
const CROWN_SEED: f64 = 29.0;
/// the shade map's layer of piece 0 (after the floor's and the trunks')
pub const SHADE_PIECE: f64 = SHADE_TRUNK + TREES_MAX as f64;
/// the kinds of leaves (trees.ts LEAVES)
pub const LEAVES: [&str; 4] = ["birch", "oak", "beech", "maple"];

/// one of the forest's draws: a tree's trunk (piece None) or a canopy piece; its tree's pieces are start … end - 1,
/// the trunk under them from `first` on; its depth slot
#[derive(Clone, Debug)]
pub struct Step {
    pub tree: usize,
    pub piece: Option<usize>,
    pub first: usize,
    pub start: usize,
    pub end: usize,
    pub slot: usize,
}

/// the forest in painter's order, tree by tree from the back: the pieces behind its trunk, the trunk, then the rest
/// (crown.ts sorts them so; every crown has a piece in front, so every trunk is drawn)
pub fn forest_order(pieces: &[Piece]) -> Vec<Step> {
    let mut steps = Vec::new();
    let (mut start, mut end) = (0, 0);
    for (p, piece) in pieces.iter().enumerate() {
        let first = p == 0 || pieces[p - 1].tree != piece.tree;
        if first {
            (start, end) = (p, p);
            while pieces.get(end).is_some_and(|q| q.tree == piece.tree) {
                end += 1;
            }
        }
        let step = Step { tree: piece.tree, piece: Some(p), first: p, start, end, slot: 0 };
        if !piece.behind && (first || pieces[p - 1].behind) {
            steps.push(Step { piece: None, ..step.clone() });
        }
        steps.push(step);
    }
    steps
}

/// the canopy's pictures per kind of leaves: its strip and leaf fill, where the strip stops being solid, the fill's
/// colour matched to the strip's dense top, and that top's brightness (what the season's colours map from)
pub struct Leaves {
    strip: Vec<wgpu::TextureView>,
    fill: Vec<wgpu::TextureView>,
    solid: [f64; 4],
    gain: [[f64; 3]; 4],
    luma: [f64; 4],
    /// the strip's size in view units, the fill's tile
    size: [[f64; 2]; 4],
    tile: [f64; 4],
}

/// the canopy strips and leaf fills, by the web's keys
pub fn pictures() -> Vec<String> {
    LEAVES.iter().map(|k| format!("canopy-{k}")).chain((0..4).map(|i| format!("leaf-{i}"))).collect()
}

/// where a hanging strip stops being solid: the first row (0 … 1 from the top) less than 97 % opaque, the picture
/// shrunk to 64 across and at most 256 down as solidRows draws it (a bilinear sample per texel)
fn solid_rows(img: &image::RgbaImage) -> f64 {
    let (w, h) = (64u32, img.height().min(256));
    let (sx, sy) = (img.width() as f64 / w as f64, img.height() as f64 / h as f64);
    let alpha = |x: f64, y: f64| {
        let (xf, yf) = (x.floor(), y.floor());
        let (fx, fy) = (x - xf, y - yf);
        let a = |dx: f64, dy: f64| {
            let px = (xf + dx).clamp(0.0, img.width() as f64 - 1.0) as u32;
            let py = (yf + dy).clamp(0.0, img.height() as f64 - 1.0) as u32;
            img.get_pixel(px, py)[3] as f64
        };
        a(0.0, 0.0) * (1.0 - fx) * (1.0 - fy) + a(1.0, 0.0) * fx * (1.0 - fy) + a(0.0, 1.0) * (1.0 - fx) * fy + a(1.0, 1.0) * fx * fy
    };
    for y in 0..h {
        let row: f64 = (0..w).map(|x| alpha((x as f64 + 0.5) * sx - 0.5, (y as f64 + 0.5) * sy - 0.5).round()).sum();
        if row / (w as f64 * 255.0) < 0.97 {
            return y as f64 / h as f64;
        }
    }
    1.0
}

impl Leaves {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, a: &Assets) -> Leaves {
        let mut l = Leaves { strip: vec![], fill: vec![], solid: [0.3; 4], gain: [[1.0; 3]; 4], luma: [0.3; 4], size: [[1.0; 2]; 4], tile: [1.0; 4] };
        for (i, k) in LEAVES.iter().enumerate() {
            let (sk, fk) = (format!("canopy-{k}"), format!("leaf-{i}"));
            l.strip.push(a.texture(device, queue, &[&sk]).create_view(&Default::default()));
            l.fill.push(a.texture(device, queue, &[&fk]).create_view(&Default::default()));
            let solid = solid_rows(&a.get(&sk));
            let top = mean_color(&a.get(&sk), 0.0, 0.8 * solid);
            l.solid[i] = solid;
            l.gain[i] = gain(top, &[mean_color(&a.get(&fk), 0.0, 1.0)], 0.6, 1.6);
            l.luma[i] = 0.299 * top[0] + 0.587 * top[1] + 0.114 * top[2];
            let (s, f) = (a.manifest.texture(&sk), a.manifest.texture(&fk));
            l.size[i] = [s.w * s.s.unwrap_or(1.0) * LEAF_SCALE, s.h * s.s.unwrap_or(1.0) * LEAF_SCALE];
            l.tile[i] = f.w * f.s.unwrap_or(1.0) * LEAF_SCALE;
        }
        l
    }
}

/// a piece where it hangs: its underside's centre, half widths left and right, its depth and roundness
pub struct Place {
    pub cx: f64,
    pub cy: f64,
    pub left: f64,
    pub right: f64,
    pub ry: f64,
    pub round: f64,
}

/// where every piece hangs: over the top of its tree's trunk, scaled by TREE_SCALE only (placePieces)
pub fn place_pieces(m: &Manifest, g: &Terrain, trees: &[Tree], pieces: &[Piece]) -> Vec<Place> {
    let tops: Vec<[f64; 2]> = trees.iter().map(|t| tree_at(m, g, t).1).collect();
    pieces
        .iter()
        .map(|p| Place {
            cx: tops[p.tree][0] + p.dx * TREE_SCALE,
            cy: tops[p.tree][1] + (p.bottom + p.ry) * TREE_SCALE,
            left: p.left * TREE_SCALE,
            right: p.right * TREE_SCALE,
            ry: p.ry * TREE_SCALE,
            round: p.round,
        })
        .collect()
}

/// the canopy's vertices (buildCrown): per piece its outline, a U, the straight sides from high above down to its
/// centre's height, the underside between, a superellipse wider on one side, wobbling a little; the strip along it,
/// its dense band inside and its leaves hanging out along the normal, u from the lowest point; the fan's centre high
/// above. `solid` and `size` per kind of leaves
pub fn crown_verts(places: &[Place], trees: &[Tree], pieces: &[Piece], solid: &[f64; 4], size: &[[f64; 2]; 4]) -> Vec<f32> {
    let mut v = vec![0f32; pieces.len() * CROWN_VERTS * CROWN_STRIDE];
    for (p, piece) in pieces.iter().enumerate() {
        let Place { cx, cy, left, right, ry, round } = places[p];
        let kind = trees[piece.tree].leaves;
        let [sw, sh] = size[kind];
        let din = solid[kind] * sh;
        let opaque = CROWN_OPAQUE * solid[kind];
        let high = WORLD.top.max(cy) + CROWN_ABOVE;
        let mut e: Vec<[f64; 5]> = vec![[cx - left, high, 0.0, 0.0, 0.0]];
        for j in 0..=CROWN_COLS {
            let a = PI * (1.0 + j as f64 / CROWN_COLS as f64);
            let (c, s) = (a.cos(), a.sin());
            let k = 1.0 + WOBBLE * (0.6 * (3.0 * a + piece.wobble).sin() + 0.4 * (5.0 * a + 2.0 * piece.wobble).sin()) * s * s;
            let x = c.signum() * c.abs().powf(2.0 / round) * if c < 0.0 { left } else { right };
            let y = -(s.abs().powf(2.0 / round)) * ry;
            e.push([cx + x * k, cy + y * k, 0.0, 0.0, 0.0]);
        }
        e.push([cx + right, high, 0.0, 0.0, 0.0]);
        let mut arc = 0.0;
        for i in 0..e.len() {
            let a = e[i.saturating_sub(1)];
            let b = e[(i + 1).min(e.len() - 1)];
            let tl = (b[0] - a[0]).hypot(b[1] - a[1]);
            if i > 0 {
                arc += (e[i][0] - a[0]).hypot(e[i][1] - a[1]);
            }
            e[i][2] = (b[1] - a[1]) / tl;
            e[i][3] = -(b[0] - a[0]) / tl;
            e[i][4] = arc;
        }
        let lowest = e[1 + CROWN_COLS / 2][4];
        let mut o = p * CROWN_VERTS * CROWN_STRIDE;
        let pf = p as f64;
        for [x, y, nx, ny, s] in &e {
            let u = (s - lowest) / sw + pf * PIECE_U;
            let mid = opaque * sh - din;
            let col = [x - nx * din, y - ny * din, u, 0.0, pf, x + nx * mid, y + ny * mid, u, opaque, pf, x + nx * (sh - din), y + ny * (sh - din), u, 1.0, pf];
            for (k, c) in col.iter().enumerate() {
                v[o + k] = *c as f32;
            }
            o += 3 * CROWN_STRIDE;
        }
        let centre = [cx, high, pf * PIECE_U, -(high - (cy - ry) - din) / sh, pf];
        for (k, c) in centre.iter().enumerate() {
            v[o + k] = *c as f32;
        }
    }
    v
}

/// the canopy's triangles, piece after piece, each its body's (fan and inner band) before its fringe's (outer band);
/// and how many of a piece's are its body's
fn crown_indices(pieces: usize) -> (Vec<u16>, usize) {
    let mut idx = Vec::new();
    let mut body_len = 0;
    for p in 0..pieces {
        let centre = (p + 1) * CROWN_VERTS - 1;
        let (mut body, mut fringe) = (Vec::new(), Vec::new());
        for i in 0..CROWN_COLUMNS - 1 {
            let a = p * CROWN_VERTS + 3 * i;
            let b = a + 3;
            body.extend([centre, a, b, a, a + 1, b, b, a + 1, b + 1]);
            fringe.extend([a + 1, a + 2, b + 1, b + 1, a + 2, b + 2]);
        }
        body_len = body.len();
        idx.extend(body.into_iter().chain(fringe).map(|i| i as u16));
    }
    (idx, body_len)
}

pub struct Canopy {
    /// [body, fringe] × [plain, WEATHER]: crown.frag, and cut out at its edges (CUTOUT)
    draws: [[Draw; 2]; 2],
    /// per tree its leaves' uniforms and textures, for each draw
    uses: Vec<[[Use; 2]; 2]>,
    trees: Vec<Tree>,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    per_piece: u32,
    body: u32,
    /// per piece: centre and widths, shape (the shade map's bake reads them too)
    pub pieces: Vec<f64>,
    pub shape: Vec<f64>,
    pub count: usize,
    /// the crown's vertices (the shade bake reads their bounds)
    pub verts: Vec<f32>,
}

impl Canopy {
    pub fn new(kit: &Kit, terrain: &Terrain, trees: &[Tree], pieces: &[Piece]) -> Result<Canopy, String> {
        let (device, queue) = (kit.device, kit.queue);
        let leaves = Leaves::new(device, queue, kit.assets);
        let places = place_pieces(&kit.assets.manifest, terrain, trees, pieces);
        let verts = crown_verts(&places, trees, pieces, &leaves.solid, &leaves.size);
        let (idx, body) = crown_indices(pieces.len());
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (CROWN_STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = |name: &str| Draw::new(device, kit.shaders, name, None, &[Some(layout.clone())], None, Depth::Write);
        let draws = [[draw("crown")?, draw("crownWeather")?], [draw("crownFringe")?, draw("crownFringeWeather")?]];
        let s = kit.stock;
        let mut uses: Vec<[[Use; 2]; 2]> = trees
            .iter()
            .map(|t| {
                let mut tex = s.textures();
                tex.insert("uStrip", (&leaves.strip[t.leaves], &s.clamp));
                tex.insert("uLeafFill", (&leaves.fill[t.leaves], &s.repeat));
                draws.each_ref().map(|pair| pair.each_ref().map(|d| d.fork(device, &tex)))
            })
            .collect();
        let mut flat = vec![0.0; CROWN_PIECES * 4];
        let mut shape = vec![0.0; CROWN_PIECES * 2];
        let mut shade = vec![0.0; CROWN_PIECES];
        for (p, (pl, piece)) in places.iter().zip(pieces).enumerate() {
            flat[p * 4..p * 4 + 4].copy_from_slice(&[pl.cx, pl.cy, pl.left, pl.right]);
            shape[p * 2..p * 2 + 2].copy_from_slice(&[pl.ry, pl.round]);
            shade[p] = LAYER_SHADE[piece.layer];
        }
        // what a tree's crown is, set once: the frame sets only what moves (Canopy::set). The pieces' arrays went to
        // every draw of every tree each frame, a quarter of the uniforms' work
        let l = &leaves;
        for (t, uses) in trees.iter().zip(&mut uses) {
            let k = t.leaves;
            let own: [(&str, &[f64]); 12] = [
                ("uPieces", &flat),
                ("uPieceShape", &shape),
                ("uPieceCount", &[pieces.len() as f64]),
                ("uPieceLayer", &[SHADE_PIECE]),
                ("uPieceShade", &shade),
                ("uSolid", &[l.solid[k]]),
                ("uLeafTile", &[l.tile[k]]),
                ("uLeafGain", &l.gain[k]),
                ("uLeafLuma", &[l.luma[k]]),
                ("uLeafKind", &[k as f64]),
                ("uFoliage", &t.foliage),
                ("uHaze", &[HAZE * t.depth]),
            ];
            for (pair, upair) in draws.iter().zip(uses.iter_mut()) {
                for (d, u) in pair.iter().zip(upair.iter_mut()) {
                    d.set_use(u, &[], &own);
                }
            }
        }
        let vbo = buffer(device, queue, "crown", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&verts));
        let ibo = buffer(device, queue, "crown", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&idx));
        let per_piece = (idx.len() / pieces.len().max(1)) as u32;
        Ok(Canopy {
            draws,
            uses,
            trees: trees.to_vec(),
            vbo,
            ibo,
            per_piece,
            body: body as u32,
            pieces: flat,
            shape,
            count: pieces.len(),
            verts,
        })
    }

    /// this frame's uniforms: each tree's leaves in the climate's season (the rest was set once, in new)
    pub fn set(&mut self, _queue: &wgpu::Queue, f: &Frame, season: f64, shade: &[(&str, &[f64])]) {
        for d in self.draws.iter_mut().flatten() {
            d.share(&f.shared);
        }
        for (t, uses) in self.trees.iter().zip(&mut self.uses) {
            let tree_season = [tree_season(season, t)];
            // the shared values carry a uCellSeed of their own (the ground's): the crowns' set again after them
            let own: Vec<(&str, &[f64])> = [("uCellSeed", &[CROWN_SEED][..]), ("uSeason", &tree_season)].into_iter().chain(shade.iter().copied()).collect();
            for (pair, upair) in self.draws.iter().zip(uses.iter_mut()) {
                for (d, u) in pair.iter().zip(upair.iter_mut()) {
                    d.set_from(u, &own);
                }
            }
        }
    }

    /// all opaque, front to back, each piece at its slot's depth (`depth`): every body, then every fringe, so the
    /// bodies, unbroken by cut-outs, hide what lies behind them
    pub fn draw(&self, pass: &mut wgpu::RenderPass, order: &[Step], f: &Frame, depth: impl Fn(&mut wgpu::RenderPass, usize)) {
        let w = f.weathered as usize;
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        for (k, (first, count)) in [(0, self.body), (self.body, self.per_piece - self.body)].into_iter().enumerate() {
            let mut tree = usize::MAX;
            for s in order.iter().rev() {
                let Some(p) = s.piece else { continue };
                if s.tree != tree {
                    self.draws[k][w].bind_use(pass, &self.uses[s.tree][k][w]);
                    tree = s.tree;
                }
                depth(pass, s.slot);
                let at = p as u32 * self.per_piece + first;
                pass.draw_indexed(at..at + count, 0, 0..1);
            }
        }
    }

    /// its vertices, a piece's count, floats per vertex
    pub fn mesh(&self) -> (&[f32], usize, usize) {
        (&self.verts, CROWN_VERTS, CROWN_STRIDE)
    }

    pub fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.uses
            .iter()
            .flat_map(|u| u.iter().zip(&self.draws).flat_map(|(up, dp)| up.iter().zip(dp).map(|(u, d)| (&d.program, &u.bind))))
            .collect()
    }
}
