//! layers/fall.ts: the falling leaves (fall.rs), one instance each, refilled from the simulation every frame, their
//! quads built in fall.vert and lit as the crowns' leaves. Those behind the trunks at air.back, the rest at air.front.
//! Leaves with no forest under them (fallfar.frag) fall at `far`, over the far rows. With reduced motion they only lie.
use crate::climate::ClimateNow;
use crate::crown::{leaf_season, tree_season, Piece};
use crate::ease::smooth;
use crate::fall::{fall_share, shows_of, Fall, Leaf, Spawn, FALL_FRAMES, FALL_MAX, SEED_FRAME};
use crate::ground::Terrain;
use crate::gpu::{Bindings, Program};
use crate::manifest::Frame as Sprite;
use crate::trees::{Tree, LEAVES};

use super::canopy::place_pieces;
use std::collections::HashMap;

use super::{Anchor, Depth, Draw, Frame, Kit, Layer, Lit, Use};

/// floats per leaf: its middle, its half axes turned, its sprite's corners, kind, season, alpha, side, haze, sink,
/// brightness, blur, how far it has settled into lying
const STRIDE: usize = 19;
const FALL_SCALE: f64 = 1.05;
const NEAR_BLUR: f64 = 2.2;
/// leaves let go of the pieces from this layer of a crown on (the lower ones, which show)
const SHEDDING: usize = 2;
const ATLAS: &str = "ground-0";

/// a sprite's mean brightness (straight colour), each texel weighed by its coverage: what fall.frag maps onto a
/// season's middle colour
fn sprite_luma(img: &image::RgbaImage, f: &Sprite) -> f64 {
    let (mut l, mut a) = (0.0, 0.0);
    for y in f.y as u32..(f.y + f.h) as u32 {
        for x in f.x as u32..(f.x + f.w) as u32 {
            let p = img.get_pixel(x, y).0;
            let w = p[3] as f64 / 255.0;
            l += w * (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64);
            a += w * 255.0;
        }
    }
    if a > 0.0 { l / a } else { 0.4 }
}

pub struct FallLayer {
    fall: Fall,
    terrain: Terrain,
    trees: Vec<Tree>,
    fresh: bool,
    /// per sprite (each kind's leaf and its dry one, then the seed): its frame and mean brightness
    sprites: Vec<[(Sprite, f64); 2]>,
    atlas: [f64; 2],
    verts: Vec<f32>,
    back: u32,
    front: u32,
    draw: Lit,
    uses: [Use; 2],
    far: Draw,
    /// and through a journey: the leaves the forest left behind carry on into the next one's
    far_journey: Draw,
    far_on: bool,
    journey_on: bool,
    /// the far leaves' textures but the sky's, each with its sampler
    textures: HashMap<String, (wgpu::TextureView, wgpu::Sampler)>,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
}

impl FallLayer {
    /// `atlas`: the ground atlas as the buried things' layer holds it
    pub fn new(kit: &Kit, atlas: &wgpu::TextureView, terrain: &Terrain, trees: &[Tree], pieces: &[Piece]) -> Result<FallLayer, String> {
        let (device, a) = (kit.device, kit.assets);
        let m = &a.manifest;
        let page = &m.atlases[ATLAS];
        let img = a.get(&page.file);
        let names: Vec<[&str; 2]> = FALL_FRAMES.iter().map(|k| [k[0], k[k.len() - 1]]).chain([[SEED_FRAME, SEED_FRAME]]).collect();
        let sprites: Vec<[(Sprite, f64); 2]> = names.iter().map(|n| n.map(|id| (m.frame(id).clone(), sprite_luma(&img, m.frame(id))))).collect();
        let places = place_pieces(m, terrain, trees, pieces);
        let spawns: Vec<Spawn> = pieces
            .iter()
            .zip(&places)
            .filter(|(p, _)| p.layer >= SHEDDING)
            .map(|(p, s)| Spawn { cx: s.cx, cy: s.cy, left: s.left, right: s.right, ry: s.ry, round: s.round, tree: p.tree, kind: trees[p.tree].leaves, season: 0.0, depth: trees[p.tree].depth })
            .collect();
        let fall = Fall::new(spawns);
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4, 2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &attrs };
        let mut tex = kit.stock.textures();
        tex.insert("uAtlas", (atlas, &kit.stock.clamp));
        let draw = Lit::bare(kit, "fall", &[Some(layout)])?;
        let uses = draw.fork(device, &tex);
        // fallfar.frag fades them into the sky as shown (far.glsl): bound on resize, which brings it
        let far = Draw::new(device, kit.shaders, "fallFar", None, &[], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::Test)?;
        let far_journey = Draw::new(device, kit.shaders, "fallJourney", None, &[], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::Test)?;
        let textures = tex.into_iter().map(|(k, (v, smp))| (k.to_string(), (v.clone(), smp.clone()))).collect();
        let vbo = device.create_buffer(&wgpu::BufferDescriptor { label: Some("fall"), size: (FALL_MAX * STRIDE * 4) as u64, usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        // a quad's corners as fall.vert numbers them (0 top left, 1 top right, 2 bottom left, 3 bottom right)
        let ibo = super::buffer(device, kit.queue, "fall", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&[0u16, 2, 1, 1, 2, 3]));
        Ok(FallLayer {
            fall,
            terrain: terrain.clone(),
            trees: trees.to_vec(),
            fresh: true,
            sprites,
            atlas: [page.w, page.h],
            verts: Vec::with_capacity(FALL_MAX * STRIDE),
            back: 0,
            front: 0,
            draw,
            uses,
            far,
            far_journey,
            far_on: false,
            journey_on: false,
            textures,
            vbo,
            ibo,
        })
    }

    /// leaf l's instance: its sprite at its size, narrowed as it turns about its long axis (mirrored past edge-on),
    /// squashed lying down, turned in the picture's plane
    fn put(&mut self, l: &Leaf) {
        let seed = l.frame == 2;
        let sprite = if seed { LEAVES } else { l.kind };
        let frame = if seed { 0 } else { l.frame as usize };
        let (f, luma) = &self.sprites[sprite][frame];
        let k = f.s * FALL_SCALE * l.size;
        let turn = shows_of(l);
        let side = if turn < 0.0 { -1.0 } else { 1.0 };
        let hx = (f.w / 2.0) * k * l.squash * side * turn.abs().max(0.08);
        let hy = (f.h / 2.0) * k;
        let (sin, cos) = l.rot.sin_cos();
        let [aw, ah] = self.atlas;
        let v = [
            l.x,
            l.y,
            hx * cos,
            hx * sin,
            -hy * sin,
            hy * cos,
            f.x / aw,
            f.y / ah,
            (f.x + f.w) / aw,
            (f.y + f.h) / ah,
            if seed { -1.0 } else { l.kind as f64 },
            l.season,
            l.alpha,
            side,
            l.haze,
            if l.resting { l.sink } else { 0.0 },
            *luma,
            if l.near { NEAR_BLUR } else { 0.0 },
            if l.resting { smooth(l.settle) } else { 0.0 },
        ];
        self.verts.extend(v.map(|x| x as f32));
    }

    /// the leaves, those behind the trunks first
    fn quads(&mut self, queue: &wgpu::Queue) {
        self.verts.clear();
        let leaves = std::mem::take(&mut self.fall.leaves);
        for l in leaves.iter().filter(|l| !l.front) {
            self.put(l);
        }
        self.back = (self.verts.len() / STRIDE) as u32;
        for l in leaves.iter().filter(|l| l.front) {
            self.put(l);
        }
        self.front = (self.verts.len() / STRIDE) as u32 - self.back;
        self.fall.leaves = leaves;
        if !self.verts.is_empty() {
            queue.write_buffer(&self.vbo, 0, bytemuck::cast_slice(&self.verts));
        }
    }
}

impl FallLayer {
    /// its leaves started in the climate `now`: PREWARM seconds fallen (Fall::reset). The first frame does it, unless
    /// a slice built ahead did (slice.rs new): 70 s of leaves cost a few ms
    pub fn warm(&mut self, queue: &wgpu::Queue, now: &ClimateNow, gentle: bool) {
        self.fresh = false;
        for s in self.fall.spawns_mut() {
            s.season = tree_season(now.c.season, &self.trees[s.tree]);
        }
        let g = &self.terrain;
        let floor = |x: f64| g.height_at(x);
        let seed = (g.drift[0] * 1000.0 + g.drift[1] * 7919.0 + 0.5).floor();
        let spawns = self.fall.spawns_mut().to_vec();
        self.fall.reset(spawns, seed, now, &floor, gentle);
        self.quads(queue);
    }
}

impl Layer for FallLayer {
    fn id(&self) -> &'static str {
        "fall"
    }

    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let now = f.now;
        // the season goes on while the forest stands: each crown's leaves fall in its season now
        for s in self.fall.spawns_mut() {
            s.season = tree_season(now.c.season, &self.trees[s.tree]);
        }
        let g = &self.terrain;
        let floor = |x: f64| g.height_at(x);
        if self.fresh {
            self.warm(queue, now, f.gentle);
        } else if !f.gentle {
            self.fall.step(f.dt, now, &floor);
            self.quads(queue);
        }
        self.draw.set_use(&mut self.uses, queue, &f.shared, &[]);
        // the leaves with no forest under them: how many fall, each kind's season (no tree's own pace)
        let share = if f.gentle { 0.0 } else { fall_share(now) };
        self.far_on = share > 0.0;
        if self.far_on {
            let mut sprites = vec![];
            let mut looks = vec![];
            for k in 0..LEAVES {
                let (s, luma) = &self.sprites[k][0];
                let size = s.s * FALL_SCALE;
                sprites.extend([s.x / self.atlas[0], s.y / self.atlas[1], s.w / self.atlas[0], s.h / self.atlas[1]]);
                looks.extend([(s.w / 2.0) * size, (s.h / 2.0) * size, *luma, s.h]);
            }
            let seasons: Vec<f64> = (0..LEAVES).map(|k| leaf_season(now.c.season, k, 0.0)).collect();
            let own: [(&str, &[f64]); 5] = [("uSprites", &sprites), ("uLook", &looks), ("uSeasons", &seasons), ("uFallShare", &[share]), ("uTime", &[f.time])];
            self.far.set(queue, &f.still, &own);
            let share = [f.journey];
            let own = [&own[..], &[("uShare", &share[..])]].concat();
            self.far_journey.set(queue, &f.still, &own);
        }
        self.journey_on = self.far_on && f.journey > 0.0;
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Far, Anchor::AirBack, Anchor::AirFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, _tree: usize, f: &Frame) {
        if at == Anchor::Far {
            if self.far_on {
                self.far.screen(pass);
            }
            return;
        }
        let front = at == Anchor::AirFront;
        let count = if front { self.front } else { self.back };
        if count == 0 {
            return;
        }
        let first = if front { self.back } else { 0 };
        self.draw.bind_use(pass, &self.uses, f);
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        pass.draw_indexed(0..6, 0, first..first + count);
    }

    fn resize(&mut self, device: &wgpu::Device, _size: [u32; 2], sky: &wgpu::TextureView) {
        let mut tex: HashMap<&str, (&wgpu::TextureView, &wgpu::Sampler)> = self.textures.iter().map(|(k, (v, smp))| (k.as_str(), (v, smp))).collect();
        let clamp = &self.textures["uAtlas"].1;
        tex.insert("uSky", (sky, clamp));
        self.far.bind_textures(device, &tex);
        self.far_journey.bind_textures(device, &tex);
    }

    fn journey(&self, pass: &mut wgpu::RenderPass, _f: &Frame) {
        if self.journey_on {
            self.far_journey.screen(pass);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        let mut b = self.draw.use_bindings(&self.uses);
        b.push(self.far.bindings());
        b
    }
}
