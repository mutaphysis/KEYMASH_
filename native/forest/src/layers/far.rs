//! layers/far.ts: the far woods at the `far` anchor, in front of the sky. Row by row from the back: its trees (the
//! forest's own trunk pictures, each as it will stand in its forest: trunks.rs tree_grid), then its floor, whose
//! ragged top hides their feet, so every row covers the ones behind it. All of it blurred, greyed and faded into the
//! sky's own texels by its depth (far.glsl), and a row into the director's mist (one sinking while the next forest
//! takes its place). The director changes the woods on its way (set_rows: an edit's forest in front, the woods taken
//! over by the next slice).
use std::collections::HashMap;

use crate::far::{far_box, far_floor_at, far_reach, FarRow, FAR_MAX, FAR_ROWS};
use crate::ground::{TREE_SINK, WORLD};
use crate::gpu::{Bindings, Program};
use crate::manifest::Manifest;
use crate::trees::Tree;

use super::trunks::{trunk_frame, tree_grid, tree_indices, TREE_ROWS, TREE_VERTS};
use super::{buffer, Anchor, Depth, Draw, Frame, Kit, Layer, Use};

/// floats per tree vertex: pos xy (row units), uv in its page, its floor's line under it and down its picture, its
/// row's depth
pub const STRIDE: usize = 7;
/// at most this many rows: the far woods', and on a journey's way the one that came to stand where the forest is
pub const ROWS: usize = FAR_ROWS.len() + 1;
/// each row's floor: columns across all it can show, three vertices each (over the line, on it, its foot); floats per
/// vertex: across, the line there, which of the three, its row's depth, the row in front's, the lowest its line comes
pub const FLOOR_COLS: usize = 256;
pub const FLOOR_VERTS: usize = (FLOOR_COLS + 1) * 3;
pub const FLOOR_STRIDE: usize = 6;
const FLOOR_IDX: usize = FLOOR_COLS * 12;

/// a draw of one trunk's trees: its trunk, its first tree and how many
#[derive(Clone, Copy, Debug)]
pub struct Group {
    pub trunk: usize,
    pub first: usize,
    pub count: usize,
}

/// the meshes of the far woods `rows` (back to front), as far.ts layOut lays them: the trees (row by row, each row's
/// grouped by trunk), each row's floor, and per row its draws
pub fn lay_out(m: &Manifest, rows: &[FarRow]) -> (Vec<f32>, Vec<f32>, Vec<Vec<Group>>) {
    let mut v = vec![0f32; FAR_MAX * TREE_VERTS * STRIDE];
    let mut fv = vec![0f32; ROWS * FLOOR_VERTS * FLOOR_STRIDE];
    let rows = &rows[rows.len().saturating_sub(ROWS)..];
    // each floor's line across all its row can show; the row in front covers it down to its lowest top
    let lines: Vec<Vec<(f64, f64)>> = rows
        .iter()
        .map(|row| {
            let reach = far_reach(row.depth);
            let (x0, x1) = (WORLD.x0 - reach, WORLD.x1 + reach);
            (0..=FLOOR_COLS)
                .map(|c| {
                    let x = x0 + (x1 - x0) * c as f64 / FLOOR_COLS as f64;
                    (x, far_floor_at(row, x))
                })
                .collect()
        })
        .collect();
    let mut n = 0;
    let mut draws = vec![];
    for (r, row) in rows.iter().enumerate() {
        let mut groups: Vec<Group> = vec![];
        let d = row.depth;
        let mut trees: Vec<&Tree> = row.trees.iter().take(FAR_MAX - n).collect();
        trees.sort_by_key(|t| t.trunk);
        let floor = |x: f64| far_floor_at(row, x);
        for t in trees {
            let f = trunk_frame(m, t);
            let page = m.page(f);
            let (_, _, _, fr) = far_box(m, t);
            let foot = fr.ay / fr.h;
            tree_grid(f, t, floor(t.x) - TREE_SINK, floor, |i, j, x, y, u, w| {
                let at = (n * TREE_VERTS + i * TREE_ROWS.len() + j) * STRIDE;
                let vals = [x, y, u / page.w, w / page.h, floor(x), TREE_ROWS[j] / foot, d];
                for (k, val) in vals.into_iter().enumerate() {
                    v[at + k] = val as f32;
                }
            });
            match groups.last_mut() {
                Some(g) if g.trunk == t.trunk && g.first + g.count == n => g.count += 1,
                _ => groups.push(Group { trunk: t.trunk, first: n, count: 1 }),
            }
            n += 1;
        }
        let next = rows.get(r + 1);
        let front = next.map_or(0.0, |x| x.depth);
        let low = if next.is_some() { lines[r + 1].iter().map(|p| p.1).fold(f64::INFINITY, f64::min) } else { 0.0 };
        for (c, &(x, line)) in lines[r].iter().enumerate() {
            for k in 0..3 {
                let at = (r * FLOOR_VERTS + c * 3 + k) * FLOOR_STRIDE;
                for (i, val) in [x, line, k as f64, d, front, low].into_iter().enumerate() {
                    fv[at + i] = val as f32;
                }
            }
        }
        draws.push(groups);
    }
    v.truncate(n * TREE_VERTS * STRIDE);
    (v, fv, draws)
}

/// the pictures the far woods need: each trunk's page (no relief: far.frag lights bark flat)
pub fn pictures(m: &Manifest, rows: &[FarRow]) -> Vec<String> {
    let mut out: Vec<String> = rows.iter().flat_map(|r| &r.trees).map(|t| m.page(trunk_frame(m, t)).file.clone()).collect();
    out.sort();
    out.dedup();
    out
}

pub struct Far {
    /// far.frag and its WEATHER twin; the floors
    trees: [Draw; 2],
    floor: Draw,
    /// the woods laid out, back to front, and how far a row has sunk into the mist, by its depth (the director's)
    rows: Vec<FarRow>,
    mist: Vec<(f64, f64)>,
    /// per trunk its picture
    pictures: HashMap<usize, wgpu::TextureView>,
    /// per shown row its trunk groups' uniforms and textures (each of the two), and its floor's: a row's mist is its
    /// own, and every draw in a pass reads its buffer as it stands when the pass runs. Made once the sky is known
    uses: HashMap<(usize, usize), [Use; 2]>,
    floors: Vec<Use>,
    draws: Vec<Vec<Group>>,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    floor_vbo: wgpu::Buffer,
    floor_ibo: wgpu::Buffer,
    per_tree: u32,
    clamp: wgpu::Sampler,
    /// the shared textures, each with its sampler, and the sky's target once given
    textures: HashMap<String, (wgpu::TextureView, wgpu::Sampler)>,
    sky: Option<wgpu::TextureView>,
}

impl Far {
    pub fn new(kit: &Kit, rows: &[FarRow]) -> Result<Far, String> {
        let device = kit.device;
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32x2, 3 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let fattrs = wgpu::vertex_attr_array![0 => Float32, 1 => Float32, 2 => Float32, 3 => Float32x3];
        let flayout = wgpu::VertexBufferLayout { array_stride: (FLOOR_STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &fattrs };
        let blend = Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
        let trees = [
            Draw::new(device, kit.shaders, "far", None, &[Some(layout.clone())], blend, Depth::Test)?,
            Draw::new(device, kit.shaders, "farWeather", None, &[Some(layout)], blend, Depth::Test)?,
        ];
        let floor = Draw::new(device, kit.shaders, "farFloor", None, &[Some(flayout)], blend, Depth::Test)?;
        let per_tree = tree_indices(1).len() as u32;
        let mut fidx: Vec<u16> = Vec::with_capacity(ROWS * FLOOR_IDX);
        for r in 0..ROWS {
            for c in 0..FLOOR_COLS {
                let a = (r * FLOOR_VERTS + c * 3) as u16;
                let b = a + 3;
                for k in [0, 1] {
                    fidx.extend([a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1]);
                }
            }
        }
        let s = kit.stock;
        let textures = s.textures().into_iter().map(|(k, (v, smp))| (k.to_string(), (v.clone(), smp.clone()))).collect();
        // room for the most the woods can stand, written whenever they change
        let room = |label: &str, bytes: usize| device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: bytes as u64, usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let mut far = Far {
            trees,
            floor,
            rows: vec![],
            mist: vec![],
            pictures: HashMap::new(),
            uses: HashMap::new(),
            floors: vec![],
            draws: vec![],
            vbo: room("far", FAR_MAX * TREE_VERTS * STRIDE * 4),
            ibo: buffer(device, kit.queue, "far", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&tree_indices(FAR_MAX))),
            floor_vbo: room("far floors", ROWS * FLOOR_VERTS * FLOOR_STRIDE * 4),
            floor_ibo: buffer(device, kit.queue, "far floors", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&fidx)),
            per_tree,
            clamp: s.clamp.clone(),
            textures,
            sky: None,
        };
        far.set_rows(device, kit.queue, kit.assets, rows.to_vec());
        Ok(far)
    }

    /// the woods as they stand now, back to front
    pub fn rows(&self) -> &[FarRow] {
        &self.rows
    }

    /// these woods from now on (far.ts set): laid out again, their trunks' pictures held, a mist kept only for a
    /// depth they still have
    pub fn set_rows(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, a: &crate::assets::Assets, rows: Vec<FarRow>) {
        let m = &a.manifest;
        let (v, fv, draws) = lay_out(m, &rows);
        if !v.is_empty() {
            queue.write_buffer(&self.vbo, 0, bytemuck::cast_slice(&v));
        }
        queue.write_buffer(&self.floor_vbo, 0, bytemuck::cast_slice(&fv));
        let want: std::collections::HashSet<usize> = rows.iter().flat_map(|r| &r.trees).map(|t| t.trunk).collect();
        self.pictures.retain(|k, _| want.contains(k));
        for t in rows.iter().flat_map(|r| &r.trees) {
            self.pictures.entry(t.trunk).or_insert_with(|| a.texture(device, queue, &[&m.page(trunk_frame(m, t)).file]).create_view(&Default::default()));
        }
        self.mist.retain(|(d, _)| rows.iter().any(|r| r.depth == *d));
        self.rows = rows;
        self.draws = draws;
        self.bind(device);
    }

    /// how far the row at `depth` has sunk into the mist, 0 … 1
    pub fn set_mist(&mut self, depth: f64, m: f64) {
        match self.mist.iter_mut().find(|(d, _)| *d == depth) {
            Some(e) => e.1 = m,
            None => self.mist.push((depth, m)),
        }
    }

    fn mist_of(&self, depth: f64) -> f64 {
        self.mist.iter().find(|(d, _)| *d == depth).map_or(0.0, |e| e.1)
    }

    /// the rows shown: the last ROWS
    fn shown(&self) -> &[FarRow] {
        &self.rows[self.rows.len().saturating_sub(ROWS)..]
    }

    /// every row's uses, with the sky's texels (once given)
    fn bind(&mut self, device: &wgpu::Device) {
        let Some(sky) = &self.sky else { return };
        let mut tex: HashMap<&str, (&wgpu::TextureView, &wgpu::Sampler)> = self.textures.iter().map(|(k, (v, smp))| (k.as_str(), (v, smp))).collect();
        tex.insert("uSky", (sky, &self.clamp));
        self.floors = (0..self.draws.len()).map(|_| self.floor.fork(device, &tex)).collect();
        let mut uses = HashMap::new();
        for (r, groups) in self.draws.iter().enumerate() {
            for g in groups {
                uses.entry((r, g.trunk)).or_insert_with(|| {
                    let mut t = tex.clone();
                    t.insert("uTree", (&self.pictures[&g.trunk], &self.clamp));
                    [self.trees[0].fork(device, &t), self.trees[1].fork(device, &t)]
                });
            }
        }
        self.uses = uses;
    }
}

impl Layer for Far {
    fn set(&mut self, _queue: &wgpu::Queue, f: &Frame) {
        let aspect = f.aspect();
        let mists: Vec<f64> = self.shown().iter().map(|r| self.mist_of(r.depth)).collect();
        for d in self.trees.iter_mut().chain([&mut self.floor]) {
            d.share(&f.still);
        }
        for (&(r, _), uses) in self.uses.iter_mut() {
            let own: [(&str, &[f64]); 2] = [("uMist", &[mists[r]]), ("uAspect", &aspect)];
            for (d, u) in self.trees.iter().zip(uses.iter_mut()) {
                d.set_from(u, &own);
            }
        }
        for (r, u) in self.floors.iter_mut().enumerate() {
            let own: [(&str, &[f64]); 2] = [("uMist", &[mists[r]]), ("uAspect", &aspect)];
            self.floor.set_from(u, &own);
        }
    }

    fn resize(&mut self, device: &wgpu::Device, _size: [u32; 2], sky: &wgpu::TextureView) {
        self.sky = Some(sky.clone());
        self.bind(device);
    }

    fn far(&mut self) -> Option<&mut Far> {
        Some(self)
    }

    fn id(&self) -> &'static str {
        "far"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Far]
    }

    /// premultiplied over the sky, row by row from the back: its trees, a draw per trunk group, then its floor; a row
    /// sunk wholly into the mist not at all
    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, f: &Frame) {
        let w = f.weathered as usize;
        let shown = self.shown();
        for (r, groups) in self.draws.iter().enumerate() {
            if self.mist_of(shown[r].depth) >= 1.0 {
                continue;
            }
            pass.set_vertex_buffer(0, self.vbo.slice(..));
            pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
            for g in groups {
                self.trees[w].bind_use(pass, &self.uses[&(r, g.trunk)][w]);
                pass.draw_indexed(g.first as u32 * self.per_tree..(g.first + g.count) as u32 * self.per_tree, 0, 0..1);
            }
            pass.set_vertex_buffer(0, self.floor_vbo.slice(..));
            pass.set_index_buffer(self.floor_ibo.slice(..), wgpu::IndexFormat::Uint16);
            self.floor.bind_use(pass, &self.floors[r]);
            let at = (r * FLOOR_IDX) as u32;
            pass.draw_indexed(at..at + FLOOR_IDX as u32, 0, 0..1);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        let mut out: Vec<(&Program, &Bindings)> = self.uses.values().flat_map(|u| u.iter().zip(&self.trees).map(|(u, d)| (&d.program, &u.bind))).collect();
        out.extend(self.floors.iter().map(|u| (&self.floor.program, &u.bind)));
        out
    }
}
