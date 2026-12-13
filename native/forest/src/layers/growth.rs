//! layers/growth.ts: what grows out of the moss. The plants at floor.back, before the floor, so its moss closes over
//! their feet; the mushrooms at floor.front, after it, each down in the moss at a depth of its own, its foot cut away
//! along a ragged line (growth.frag). Per plant or mushroom a column of rows from its foot up, laid at rest here and
//! bent by the wind in growth.vert. The plants are built again only when the season changes them; the mushrooms every
//! frame, at their moments in their lives.
use crate::ground::{Terrain, STRIP_H, STRIP_LIFT, STRIP_MOSS};
use crate::gpu::{Bindings, Program};
use crate::manifest::Manifest;
use crate::undergrowth::{browned, fruited, life_at, shrooms, summer_shows, Plant, Shroom, ShroomKind, PLANTS_MAX, SHROOMS_MAX};

use super::{buffer, Anchor, Draw, Frame, Kit, Layer};

const ROWS: usize = 6;
const STRIDE: usize = 19;
const SPRITES: usize = PLANTS_MAX + SHROOMS_MAX;
/// the atlases in growth.frag's order (assets.ts GROWTH): the plants, the mushrooms' two pages
pub const GROWTH: [&str; 3] = ["plants-0", "mushrooms-0", "mushrooms-1"];
const PLANT_SINK: f64 = 20.0;
const HILL_SINK: f64 = 12.0;
const SHROOM_COVER: f64 = 12.0;
const SOLID: f64 = 4.0;
const WIND_BEND: f64 = 0.2;
const SHROOM_BEND: f64 = 0.2;
const HILL_LIGHT: f64 = 0.82;
const HILL_HAZE: f64 = 0.14;
const GAIN: f64 = 0.82;
const DRAWN: [f64; 2] = [1.08, 1.0];
const NO_CUT: f64 = -1e5;
/// layers/snow.ts: how deep the pack lies at its deepest (view units)
pub const PACK_DEPTH: f64 = 48.0;

/// the atlases' files
pub fn pictures(m: &Manifest) -> Vec<String> {
    GROWTH.iter().map(|k| m.atlases[*k].file.clone()).collect()
}

pub struct Growth {
    draw: Draw,
    plants: Vec<Plant>,
    shrooms: Vec<Shroom>,
    kinds: &'static [ShroomKind],
    terrain: Terrain,
    verts: Vec<f32>,
    /// the plants' floats at the buffer's start, and the browning and summer's share they were built for
    plant_floats: usize,
    plants_for: (f64, f64),
    /// sprites this frame: the plants', all
    plant_count: u32,
    count: u32,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
    /// how far the forest has fruited (what the director waits for)
    pub fruit: f64,
}

impl Growth {
    pub fn new(kit: &Kit, terrain: &Terrain, plants: &[Plant], shrooms_: &[Shroom]) -> Result<Growth, String> {
        let (device, queue, a) = (kit.device, kit.queue, kit.assets);
        let m = &a.manifest;
        let mut idx: Vec<u16> = vec![];
        for i in 0..SPRITES {
            for r in 0..ROWS - 1 {
                let a = ((i * ROWS + r) * 2) as u16;
                idx.extend([a, a + 1, a + 2, a + 2, a + 1, a + 3]);
            }
        }
        let attrs = wgpu::vertex_attr_array![
            0 => Float32x2, 1 => Float32x2, 2 => Float32x2, 3 => Float32, 4 => Float32,
            5 => Float32, 6 => Float32x4, 7 => Float32, 8 => Float32x4, 9 => Float32
        ];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let s = kit.stock;
        let views: Vec<wgpu::TextureView> = pictures(m).iter().map(|k| a.texture(device, queue, &[k]).create_view(&Default::default())).collect();
        let mut tex = s.textures();
        for (name, v) in ["uPlants", "uShrooms0", "uShrooms1"].iter().zip(&views) {
            tex.insert(name, (v, &s.clamp));
        }
        let draw = Draw::layer(kit, "growth", &[Some(layout)], &tex)?;
        let verts = vec![0f32; SPRITES * ROWS * 2 * STRIDE];
        let vbo = buffer(device, queue, "growth", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&verts));
        let ibo = buffer(device, queue, "growth", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&idx));
        Ok(Growth {
            draw,
            plants: plants.to_vec(),
            shrooms: shrooms_.to_vec(),
            kinds: shrooms(m),
            terrain: terrain.clone(),
            verts,
            plant_floats: 0,
            plants_for: (f64::NAN, f64::NAN),
            plant_count: 0,
            count: 0,
            vbo,
            ibo,
            fruit: 0.0,
        })
    }

    /// one plant or mushroom at offset o, at rest: picture `a` (and `b`, k of the way to it), its foot at (x, foot)
    #[allow(clippy::too_many_arguments)]
    fn sprite(&mut self, m: &Manifest, a: &str, b: &str, k: f64, x: f64, foot: f64, scale: f64, flip: bool, tilt: f64, reach: f64, phase: f64, look: [f64; 4], cut: f64, mut o: usize) -> usize {
        let fa = m.frame(a);
        let fb = m.frame(b);
        let at = &m.atlases[&fa.atlas];
        let atlas = GROWTH.iter().position(|g| *g == fa.atlas).unwrap_or(0) as f64;
        let s = fa.s * scale;
        let top = fa.ay * s;
        let bottom = -(fa.h - fa.ay) * s;
        let left = if flip { fa.ax * s } else { -fa.ax * s };
        let right = if flip { -(fa.w - fa.ax) * s } else { (fa.w - fa.ax) * s };
        let (sin, cos) = tilt.sin_cos();
        for r in 0..ROWS {
            let q = r as f64 / (ROWS - 1) as f64;
            let ly = bottom + q * (top - bottom);
            let va = (fa.y + fa.h * (1.0 - q)) / at.h;
            let vb = (fb.y + fb.h * (1.0 - q)) / at.h;
            for c in 0..2 {
                let lx = if c == 0 { left } else { right };
                let vals = [
                    x + lx * cos - ly * sin,
                    foot + lx * sin + ly * cos,
                    (fa.x + if c == 0 { 0.0 } else { fa.w }) / at.w,
                    va,
                    (fb.x + if c == 0 { 0.0 } else { fb.w }) / at.w,
                    vb,
                    k,
                    ly,
                    atlas,
                    look[0],
                    look[1],
                    look[2],
                    look[3],
                    cut,
                    x,
                    phase,
                    reach,
                    top,
                    tilt,
                ];
                for (i, v) in vals.into_iter().enumerate() {
                    self.verts[o + i] = v as f32;
                }
                o += STRIDE;
            }
        }
        o
    }

    /// the frame's mesh: the plants browned by the season now (again only when that changed), then the mushrooms
    fn build(&mut self, season: f64, age: f64, gentle: bool) {
        let m = crate::world::manifest();
        let brown = browned(season);
        let summer = summer_shows(season);
        self.fruit = if gentle { 1.0 } else { fruited(&self.shrooms, age) };
        if self.plants_for != (brown, summer) {
            self.plants_for = (brown, summer);
            let mut o = 0;
            for p in self.plants.clone() {
                let alpha = if p.summer { summer } else { 1.0 };
                if alpha <= 0.0 {
                    continue;
                }
                let foot = if p.hill { self.terrain.ridge_at(p.x) - HILL_SINK } else { self.terrain.height_at(p.x) - PLANT_SINK * (0.7 + 0.6 * (p.phase / 6.3)) };
                let wither = (p.turns * brown).min(1.0);
                let look = if p.hill { [HILL_LIGHT, wither, HILL_HAZE, alpha] } else { [1.0, wither, 0.0, alpha] };
                o = self.sprite(m, &p.frame, &p.frame, 0.0, p.x, foot, p.scale, p.flip, p.tilt, p.sway * WIND_BEND, p.phase, look, NO_CUT, o);
            }
            self.plant_floats = o;
            self.plant_count = (o / (ROWS * 2 * STRIDE)) as u32;
        }
        let mut o = self.plant_floats;
        let mut standing = vec![];
        for s in &self.shrooms {
            let Some(life) = life_at(self.kinds, s, age, gentle) else { continue };
            let top = self.terrain.height_at(life.x);
            let rest = top - s.deep * STRIP_H * (STRIP_MOSS * self.terrain.moss_at(life.x) - STRIP_LIFT);
            standing.push((life, s.clone(), top, rest));
        }
        // one further back in the moss stands higher and lies behind the ones in front: the lowest foot drawn last
        standing.sort_by(|a, b| b.3.partial_cmp(&a.3).unwrap());
        for (life, s, top, rest) in standing {
            let fr = m.frame(&life.a);
            let foot = rest - life.sink * fr.h * fr.s * s.scale;
            let cut = (rest + SHROOM_COVER).min(top - SOLID);
            let look = [1.0, 0.0, 0.0, 1.0 - life.sink * life.sink];
            o = self.sprite(m, &life.a, &life.b, life.k, life.x, foot, s.scale, s.flip, 0.0, SHROOM_BEND * WIND_BEND, s.seed % 7.0, look, cut, o);
        }
        self.count = (o / (ROWS * 2 * STRIDE)) as u32;
    }
}

impl Layer for Growth {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        self.build(f.now.c.season, f.age, f.gentle);
        let n = self.count as usize * ROWS * 2 * STRIDE;
        if n > 0 {
            queue.write_buffer(&self.vbo, 0, bytemuck::cast_slice(&self.verts[..n]));
        }
        // uDepth: the pack's, as layers/snow.ts draws it: the mushrooms stand down in it
        let own: [(&str, &[f64]); 3] = [("uGain", &[GAIN]), ("uDrawn", &DRAWN), ("uDepth", &[PACK_DEPTH * f.now.pack])];
        self.draw.set(queue, &f.shared, &own);
    }

    fn id(&self) -> &'static str {
        "growth"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::FloorBack, Anchor::FloorFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, _tree: usize, _f: &Frame) {
        let (first, n) = if at == Anchor::FloorBack { (0, self.plant_count) } else { (self.plant_count, self.count - self.plant_count) };
        if n == 0 {
            return;
        }
        let per = ((ROWS - 1) * 6) as u32;
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        self.draw.bind(pass);
        pass.draw_indexed(first * per..(first + n) * per, 0, 0..1);
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        vec![self.draw.bindings()]
    }
}
