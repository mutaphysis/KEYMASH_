//! layers/trunks.ts: the trunks, tree by tree from the back, each between its crown's pieces (the canopy draws those):
//! standing in the floor, the foot sunk into the moss, the ground projected onto it and handed over in height blends
//! (shaders/tree.frag). A tree further back fades into the air.
use std::collections::HashMap;

use crate::assets::{gain, mean_color, Assets};
use crate::crown::Piece;
use crate::ground::{Terrain, TREE_SINK};
use crate::gpu::{Bindings, Program};
use crate::manifest::{Frame as Picture, Manifest};
use crate::trees::{Tree, TREE_SCALE, TRUNK_FRAMES};

use super::{buffer, Draw, Frame, Kit, Layer, Use, MOSSES};

/// a tree's mesh: this many columns; the rows below KNEE (a share of the picture from the top) bend with the floor
const TREE_COLS: usize = 16;
const KNEE: f64 = 0.82;
/// the mesh's rows, down the picture: its top, the knee, its foot
pub const TREE_ROWS: [f64; 3] = [0.0, KNEE, 1.0];
/// vertices per tree
pub const TREE_VERTS: usize = (TREE_COLS + 1) * TREE_ROWS.len();
/// floats per vertex: position, uv in the picture
pub const TREE_STRIDE: usize = 4;
/// how far a tree furthest back (Tree.depth 1) has faded into the air: its trunk and its crown
pub const HAZE: f64 = 0.3;
/// the shade map's layer of tree 0's trunk (slice.ts bakes them)
pub const SHADE_TRUNK: f64 = 1.0;

/// tree t's picture in the library
pub fn trunk_frame<'m>(m: &'m Manifest, t: &Tree) -> &'m Picture {
    m.frame(TRUNK_FRAMES[t.trunk])
}

/// tree t's foot (the anchor, TREE_SINK under the floor at its x) and the top of its trunk, leaning with it, and its
/// view units per tree unit
pub fn tree_at(m: &Manifest, g: &Terrain, t: &Tree) -> (f64, [f64; 2], f64) {
    let f = trunk_frame(m, t);
    let k = TREE_SCALE * t.scale;
    let foot = g.height_at(t.x) - TREE_SINK;
    let h = f.ay * f.s * k * t.stretch;
    (foot, [t.x + h * t.tilt.sin(), foot + h * t.tilt.cos()], k)
}

/// tree t's mesh, its foot at `base` over x = t.x on `floor`: per column (left to right as drawn) per TREE_ROWS row
/// `put(column, row, x, y, u, v)`, u and v in texels of its page (treeGrid: the far woods lay theirs by it too)
pub fn tree_grid(f: &Picture, t: &Tree, base: f64, floor: impl Fn(f64) -> f64, mut put: impl FnMut(usize, usize, f64, f64, f64, f64)) {
    let k = TREE_SCALE * t.scale;
    let w = f.w * f.s * k;
    let h = f.h * f.s * k * t.stretch;
    let foot = f.ay / f.h;
    let ax = if t.flip { 1.0 - f.ax / f.w } else { f.ax / f.w };
    let (lean, up) = (t.tilt.sin(), t.tilt.cos());
    for i in 0..=TREE_COLS {
        let s = i as f64 / TREE_COLS as f64;
        let u = if t.flip { 1.0 - s } else { s };
        let x = t.x + (s - ax) * w;
        let bend = floor(x) - floor(t.x);
        for (j, r) in TREE_ROWS.iter().enumerate() {
            let above = (foot - r) * h;
            let y = base + above * up + bend * ((r - KNEE) / (foot - KNEE)).clamp(0.0, 1.0);
            put(i, j, x + above * lean, y, f.x + u * f.w, f.y + r * f.h);
        }
    }
}

/// a tree mesh's triangles (tree_grid's vertices, TREE_VERTS a tree, tree n's after tree n - 1's) for `trees` trees
pub fn tree_indices(trees: usize) -> Vec<u16> {
    let r = TREE_ROWS.len();
    let mut tris = Vec::new();
    for t in 0..trees {
        for i in 0..TREE_COLS {
            let a = t * TREE_VERTS + i * r;
            let b = a + r;
            for k in 0..r - 1 {
                tris.extend([a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1].map(|v| v as u16));
            }
        }
    }
    tris
}

/// the trees in painter's order, from the back (slice.ts forestOrder): crown.ts sorts the pieces tree by tree, those
/// behind a trunk first; the trunk comes where the first piece in front of it does
pub fn trunk_order(pieces: &[Piece]) -> Vec<usize> {
    let mut order = Vec::new();
    for (p, piece) in pieces.iter().enumerate() {
        let first = p == 0 || pieces[p - 1].tree != piece.tree;
        if !piece.behind && (first || pieces[p - 1].behind) {
            order.push(piece.tree);
        }
    }
    order
}

/// the trees' meshes one after the other: each its picture at its size, mirrored or not, its foot standing in the
/// floor (tree_at), bent with it (tree_grid); position, uv in its page
pub fn meshes(m: &Manifest, terrain: &Terrain, trees: &[Tree]) -> Vec<f32> {
    let mut v = vec![0f32; trees.len() * TREE_VERTS * TREE_STRIDE];
    for (n, t) in trees.iter().enumerate() {
        let f = trunk_frame(m, t);
        let page = m.page(f);
        let (foot, _, _) = tree_at(m, terrain, t);
        tree_grid(f, t, foot, |x| terrain.height_at(x), |i, j, x, y, u, w| {
            let at = (n * TREE_VERTS + i * TREE_ROWS.len() + j) * TREE_STRIDE;
            v[at..at + 4].copy_from_slice(&[x as f32, y as f32, (u / page.w) as f32, (w / page.h) as f32]);
        });
    }
    v
}

/// the pictures tree `t` needs: its page and its relief
pub fn pictures(m: &Manifest, t: &Tree) -> [String; 2] {
    let page = m.page(trunk_frame(m, t));
    let relief = page.relief.as_ref().unwrap_or_else(|| panic!("{}: no relief", page.file));
    [page.file.clone(), relief.file.clone()]
}

pub struct Trunks {
    /// tree.frag and its WEATHER twin
    draws: [Draw; 2],
    /// per tree its uniforms and textures, for each
    uses: Vec<[Use; 2]>,
    trees: Vec<Tree>,
    order: Vec<usize>,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    moss_gain: [f64; 3],
}

impl Trunks {
    /// the assets hold every tree's pictures (`pictures`)
    pub fn new(kit: &Kit, terrain: &Terrain, trees: &[Tree], pieces: &[Piece]) -> Result<Trunks, String> {
        let (device, queue, a) = (kit.device, kit.queue, kit.assets);
        let m = &a.manifest;
        // the moss climbing the foot matches the floor strip's moss (rows 15–50 %: under the tufts, above the soil)
        let carpets: Vec<_> = MOSSES.iter().map(|k| mean_color(a.get(k), 0.0, 1.0)).collect();
        let moss_gain = gain(mean_color(a.get("ground"), 0.15, 0.5), &carpets, 0.5, 1.5);
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2];
        let layout = wgpu::VertexBufferLayout { array_stride: (TREE_STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let blend = Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
        let draws = [
            Draw::new(device, kit.shaders, "tree", None, &[Some(layout.clone())], blend)?,
            Draw::new(device, kit.shaders, "treeWeather", None, &[Some(layout)], blend)?,
        ];
        // a trunk's picture and relief, once however many trees stand it (the relief is data: mipmapped like a
        // picture, the normals average out with distance)
        let mut textures: HashMap<usize, (wgpu::TextureView, wgpu::TextureView)> = HashMap::new();
        for t in trees {
            textures.entry(t.trunk).or_insert_with(|| {
                let [p, r] = pictures(m, t);
                let view = |k: &str| a.texture(device, queue, &[k]).create_view(&Default::default());
                (view(&p), view(&r))
            });
        }
        let s = kit.stock;
        let uses = trees
            .iter()
            .map(|t| {
                let (picture, relief) = &textures[&t.trunk];
                let mut tex = s.textures();
                tex.insert("uTree", (picture, &s.clamp));
                tex.insert("uRelief", (relief, &s.clamp));
                [draws[0].fork(device, &tex), draws[1].fork(device, &tex)]
            })
            .collect();
        let v = meshes(m, terrain, trees);
        let vbo = buffer(device, queue, "trunks", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&v));
        let ibo = buffer(device, queue, "trunks", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&tree_indices(trees.len())));
        Ok(Trunks { draws, uses, trees: trees.to_vec(), order: trunk_order(pieces), vbo, ibo, moss_gain })
    }
}

/// the pictures every tree of `trees` needs, added to `assets`
pub fn load(assets: &mut Assets, trees: &[Tree]) -> Result<(), String> {
    for t in trees {
        for k in pictures(&assets.manifest, t) {
            assets.add(&k)?;
        }
    }
    Ok(())
}

impl Layer for Trunks {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        for (n, (t, uses)) in self.trees.iter().zip(&mut self.uses).enumerate() {
            let grade = [t.tint[0], t.tint[1], t.tint[2], t.saturation];
            let own: [(&str, &[f64]); 7] = [
                ("uSink", &[TREE_SINK]),
                ("uMossGain", &self.moss_gain),
                ("uSeed", &t.seed),
                ("uGrade", &grade),
                ("uClimb", &[t.climb]),
                ("uShadeLayer", &[SHADE_TRUNK + n as f64]),
                ("uHaze", &[HAZE * t.depth]),
            ];
            for (d, u) in self.draws.iter().zip(uses.iter_mut()) {
                d.set_use(u, queue, &f.shared, &own);
            }
        }
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, f: &Frame) {
        let w = f.weathered as usize;
        let per = (tree_indices(1).len()) as u32;
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        for &n in &self.order {
            self.draws[w].bind_use(pass, &self.uses[n][w]);
            pass.draw_indexed(n as u32 * per..(n as u32 + 1) * per, 0, 0..1);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.uses.iter().flat_map(|u| u.iter().zip(&self.draws).map(|(u, d)| (&d.program, &u.bind))).collect()
    }
}
