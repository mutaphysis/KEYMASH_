//! slice.ts: a slice of forest, everything drawn from one ground. A layer of every kind with its meshes, the canopy
//! and its shade map, the forest's order and the depth slots, its own clock (growth starts when the slice is shown)
//! and what its layers report. The renderer keeps what slices share and draws them back to front, each through its
//! view of the one camera. On the way to the next slice the forest shown grows past the camera through its view,
//! the far woods come closer (uForward), and the next slice fades in over their front row.
//!
//! Depth: each slice is drawn in a pass of its own, its depth cleared, over the whole depth range: slices never
//! compare depths, the one drawn later lies over the one before. While a journey splits it, its background (the sky
//! and the far woods, through the camera as it is) and its forest (the rest, through its view) are drawn apart.
use std::collections::HashMap;
use std::sync::Arc;

use crate::assets::Assets;
use crate::climate::{self, ClimateNow};
use crate::crown::{fleck_light, fleck_share, Flecks};
use crate::far::FarRow;
use crate::floor;
use crate::gpu::Shaders;
use crate::hyphae::coverage;
use crate::layers::canopy::{forest_order, Canopy, Step};
use crate::layers::shade::Shade;
use crate::layers::{self, Anchor, Frame, Kit, Layer, Stock, ANCHORS, TREE_ANCHORS};
use crate::render::Common;
use crate::story::Story;
use crate::undergrowth::fruited;
use crate::world::World;

/// what of a slice to draw: all of it at once, or apart while a journey moves its forest: its background (BACK,
/// through the camera as it is) and its forest (the rest, through its view)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    All,
    Back,
    Fore,
}

const BACK: [Anchor; 2] = [Anchor::Sky, Anchor::Far];

/// how a slice's forest sees the renderer's camera: scaled by `scale` about the world point `focus` (2: twice as
/// large, as if flown toward it), moved by `offset` view units; `opacity` how much of it lies over what is drawn
/// before it
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    pub scale: f64,
    pub focus: [f64; 2],
    pub offset: [f64; 2],
    pub opacity: f64,
}

impl View {
    pub const STILL: View = View { scale: 1.0, focus: [0.0, 0.0], offset: [0.0, 0.0], opacity: 1.0 };

    fn identity(&self) -> bool {
        self.scale == 1.0 && self.offset == [0.0, 0.0] && self.opacity == 1.0
    }

    /// the camera `cam` (centre, half sizes) as this view sees it: a world point p shows where f + (p - f) k + o
    /// would without it, so it looks at cam - o / k + (f - cam)(1 - 1 / k), k times closer
    pub fn look(&self, cam: [f64; 4]) -> [f64; 4] {
        let (k, f, o) = (self.scale, self.focus, self.offset);
        [cam[0] - o[0] / k + (f[0] - cam[0]) * (1.0 - 1.0 / k), cam[1] - o[1] / k + (f[1] - cam[1]) * (1.0 - 1.0 / k), cam[2] / k, cam[3] / k]
    }
}

/// the depth slots (slice.ts assignSlots), from the anchors in order: one per anchor a layer draws at, and in the
/// forest one per step (each canopy piece, each trunk; a tree's three anchors share its trunk's). An anchor nobody
/// draws at takes none, so adding anchors never moves a depth
struct Slots {
    anchors: HashMap<Anchor, usize>,
    trunks: Vec<usize>,
    count: usize,
}

fn assign_slots(order: &mut [Step], trees: usize, layers: &[Box<dyn Layer>]) -> Slots {
    let mut s = Slots { anchors: HashMap::new(), trunks: vec![0; trees], count: 0 };
    for a in ANCHORS {
        if a == Anchor::TreeBehind {
            for st in order.iter_mut() {
                st.slot = s.count;
                s.count += 1;
                if st.piece.is_none() {
                    s.trunks[st.tree] = st.slot;
                }
            }
        } else if !TREE_ANCHORS.contains(&a) && layers.iter().any(|l| l.anchors().contains(&a)) {
            s.anchors.insert(a, s.count);
            s.count += 1;
        }
    }
    s
}

/// draws from here on lie at this slot's depth (every vertex shader puts z at 0, so the range is the depth: WebGL's
/// depthRange, wgpu's viewport depth)
fn at_depth(pass: &mut wgpu::RenderPass, size: [u32; 2], slots: usize, slot: usize) {
    let d = 1.0 - (slot + 1) as f32 / (slots + 1) as f32;
    pass.set_viewport(0.0, 0.0, size[0] as f32, size[1] as f32, d, d);
}

/// every picture slice `w` stands that isn't loaded with the renderer: its trunks' pages and reliefs, its far rows'
pub fn pictures(assets: &Assets, w: &World, rows: &[FarRow]) -> Vec<String> {
    let m = &assets.manifest;
    let mut out: Vec<String> = w.trees.iter().flat_map(|t| layers::trunks::pictures(m, t)).chain(layers::far::pictures(m, rows)).collect();
    out.sort();
    out.dedup();
    out
}

pub struct Slice {
    pub world: Arc<World>,
    /// back to front, in the web's kind order
    layers: Vec<Box<dyn Layer>>,
    canopy: Canopy,
    shade: Shade,
    order: Vec<Step>,
    slots: Slots,
    /// the shared pictures with its own shade map and floor lookup
    stock: Stock,
    /// the shared values its ground gives: the floor's, the pictures', the shade map's
    common: Common,
    flecks: Flecks,
    /// seconds of its life (its clock: the net grows on it), running while it grows
    pub age: f64,
    pub grows: bool,
    pub view: View,
    /// where the camera looks through its life
    pub story: Story,
}

impl Slice {
    /// slice `world` standing its far woods `rows` (its own, or those it takes over on a journey); every picture it
    /// stands loaded (pictures). `now`: the climate it will show in, for one built ahead (on a thread): its shade map
    /// baked for that sun and its leaves fallen a while, not in the frame it first shows; none: as the web starts one
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        shaders: &Shaders,
        assets: &Assets,
        base: &Stock,
        world: Arc<World>,
        rows: Vec<FarRow>,
        now: Option<(&ClimateNow, bool)>,
    ) -> Result<Slice, String> {
        let w = &*world;
        let terrain = &w.terrain;
        let mut common = Common::new();
        layers::ground::common(assets, terrain, &mut common);
        for (k, v) in climate::uniforms(&climate::settled(&w.climate)) {
            common.entry(k).or_insert(v);
        }
        let floor = floor::build(terrain);
        let stock = base.with_ground(device, queue, &floor.at);
        let kit = Kit { device, queue, shaders, assets, stock: &stock };
        let buried = layers::buried::BuriedLayer::new(&kit, terrain, &w.buried)?;
        let ground_atlas = layers::buried::ATLASES.iter().position(|a| *a == "ground-0").expect("buried: the ground atlas");
        let mut fall = layers::fall::FallLayer::new(&kit, &buried.views[ground_atlas], terrain, &w.trees, &w.crown.pieces)?;
        if let Some((now, gentle)) = now {
            fall.warm(queue, now, gentle);
        }
        // in the order the web's kinds draw at one anchor (render.ts kinds): the snow's pack before the fog's veils
        // and the mushrooms standing in them
        let layers: Vec<Box<dyn Layer>> = vec![
            Box::new(layers::sky::Sky::new(&kit)?),
            Box::new(layers::far::Far::new(&kit, &rows)?),
            Box::new(layers::ridge::Ridge::new(&kit, terrain)?),
            Box::new(layers::snow::Snow::new(&kit, terrain, layers::ridge::strip_h(assets))?),
            Box::new(layers::fog::Fog::new(&kit, terrain, &w.trees)?),
            Box::new(layers::growth::Growth::new(&kit, terrain, &w.plants, &w.shrooms)?),
            Box::new(layers::ground::Ground::new(&kit, &floor.verts, &common)?),
            Box::new(layers::roots::Roots::new(&kit, terrain, &w.trees, &w.roots)?),
            Box::new(layers::hyphae::HyphaeLayer::new(&kit, terrain, &w.hyphae, &w.shrooms)?),
            Box::new(layers::trunks::Trunks::new(&kit, terrain, &w.trees)?),
            Box::new(buried),
            Box::new(fall),
            Box::new(layers::rays::Rays::new(&kit)?),
            Box::new(layers::rain::Rain::new(&kit)?),
            Box::new(layers::fireflies::Fireflies::new(&kit, terrain)?),
        ];
        let canopy = Canopy::new(&kit, terrain, &w.trees, &w.crown.pieces)?;
        let mut order = forest_order(&w.crown.pieces);
        let slots = assign_slots(&mut order, w.trees.len(), &layers);
        let trunks = layers::trunks::meshes(&assets.manifest, terrain, &w.trees);
        let mut shade = Shade::new(device, shaders, stock.shade.clone(), &canopy, &trunks, &order, now.map(|(n, _)| n.c.sun.slant))?;
        shade.bake_all(device, queue);
        let flecks = w.flecks;
        let story = Story::new(world.clone(), None);
        Ok(Slice { world, layers, canopy, shade, order, slots, stock, common, flecks, age: 0.0, grows: true, view: View::STILL, story })
    }

    /// how much of its net has grown (the director waits for all of it); with reduced motion all at once
    pub fn coverage(&self, gentle: bool) -> f64 {
        if gentle { 1.0 } else { coverage(&self.world.hyphae, self.age) }
    }

    /// how much of its mushrooms have come up where they rose
    pub fn fruit(&self, gentle: bool) -> f64 {
        if gentle { 1.0 } else { fruited(&self.world.shrooms, self.age) }
    }

    fn far_layer(&mut self) -> &mut layers::far::Far {
        self.layers.iter_mut().find_map(|l| l.far()).expect("a slice without far woods")
    }

    /// its far woods as they stand now
    pub fn far_rows(&mut self) -> Vec<FarRow> {
        self.far_layer().rows().to_vec()
    }

    pub fn set_far(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, assets: &Assets, rows: Vec<FarRow>) {
        self.far_layer().set_rows(device, queue, assets, rows);
    }

    /// how far its far row at `depth` has sunk into the mist
    pub fn mist(&mut self, depth: f64, m: f64) {
        self.far_layer().set_mist(depth, m);
    }

    /// whether a journey moves its forest: then its parts are drawn apart
    pub fn split(&self) -> bool {
        !self.view.identity()
    }

    pub fn shade_map(&self) -> &wgpu::Texture {
        &self.stock.shade_map
    }

    pub fn layer_ids(&self) -> Vec<&'static str> {
        self.layers.iter().map(|l| l.id()).collect()
    }

    pub fn resize(&mut self, device: &wgpu::Device, size: [u32; 2], sky: &wgpu::TextureView) {
        for l in &mut self.layers {
            l.resize(device, size, sky);
        }
    }

    /// its clock `dt` on (its age while it grows), the shade map with the sun
    pub fn step(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, dt: f64, now: &ClimateNow) {
        if self.grows {
            self.age += dt;
        }
        self.follow(device, queue, now);
    }

    /// the shade map with the sun: the tiles it moved too far for baked again
    pub fn follow(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, now: &ClimateNow) {
        self.shade.frame(device, queue, now.c.sun.slant);
    }

    /// the sun's slants since it was built (on a thread, while these frames went by), followed in order: its shade
    /// then stands as if it had followed each frame, however long its thread took. The next follow bakes it
    pub fn catch_up(&mut self, suns: &[f64]) {
        for &sun in suns {
            self.shade.follow(sun);
        }
    }

    /// this frame's values for its layers: `shared` the renderer's (the climate's), `cam` the camera as it is
    #[allow(clippy::too_many_arguments)]
    pub fn frame<'a>(&self, shared: &[(&'static str, Vec<f64>)], cam: [f64; 4], size: [u32; 2], now: &'a ClimateNow, time: f64, dt: f64, journey: f64, gentle: bool, piano: crate::layers::Piano) -> Frame<'a> {
        let mut base: Vec<(&'static str, Vec<f64>)> = self.common.iter().map(|(k, v)| (*k, v.clone())).collect();
        base.extend(shared.iter().cloned());
        base.push(("uFlecks", vec![self.flecks[0], fleck_share(&self.flecks, now.c.season), fleck_light(now.c.rain)]));
        base.extend(self.shade.shared());
        let view = self.view.look(cam);
        let mut still = base.clone();
        still.push(("uCam", cam.to_vec()));
        base.push(("uCam", view.to_vec()));
        Frame { shared: base, still, size, weathered: climate::weathered(now), age: self.age, gentle, time, dt, cam: view, journey, now, piano }
    }

    /// its layers' uniforms for frame `f`, uploaded
    pub fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        for l in &mut self.layers {
            l.set(queue, f);
        }
        // the crown program declares the bake's values too (crown.glsl) without reading them: WebGL leaves them at 0
        let shade: [(&str, &[f64]); 3] = [("uCrownShadow", &[0.0]), ("uShadeSlant", &[0.0]), ("uRaySlant", &[0.0])];
        self.canopy.set(queue, f, f.now.c.season, &shade);
    }

    /// what its layers draw ahead of the scene's pass (the sky): not for its forest alone
    pub fn prepare(&self, enc: &mut wgpu::CommandEncoder, f: &Frame, part: Part) {
        if part == Part::Fore {
            return;
        }
        for l in &self.layers {
            l.prepare(enc, f);
        }
    }

    /// the slice, or a part of it, in `pass` (its depth cleared): its background, nothing to test against; its
    /// forest, the canopy first (opaque, front to back, writing depth), then the layers back to front at their slots
    pub fn draw(&self, pass: &mut wgpu::RenderPass, f: &Frame, part: Part, hidden: &std::collections::HashSet<String>) {
        let size = f.size;
        let n = self.slots.count;
        let shown = |l: &&Box<dyn Layer>, a: Anchor| l.anchors().contains(&a) && !hidden.contains(l.id());
        if part == Part::Back {
            for a in BACK {
                if let Some(&slot) = self.slots.anchors.get(&a) {
                    for l in self.layers.iter().filter(|l| shown(l, a)) {
                        at_depth(pass, size, n, slot);
                        l.draw(pass, a, usize::MAX, f);
                    }
                }
            }
            return;
        }
        if !hidden.contains("canopy") {
            self.canopy.draw(pass, &self.order, f, |p, slot| at_depth(p, size, n, slot));
        }
        for a in ANCHORS {
            if part == Part::Fore && BACK.contains(&a) {
                continue;
            }
            if a == Anchor::TreeBehind {
                // the tree anchors, per tree in the forest's order, where its trunk stands among its crown's pieces
                for st in self.order.iter().filter(|s| s.piece.is_none()) {
                    for ta in TREE_ANCHORS {
                        for l in self.layers.iter().filter(|l| shown(l, ta)) {
                            at_depth(pass, size, n, self.slots.trunks[st.tree]);
                            l.draw(pass, ta, st.tree, f);
                        }
                    }
                }
            } else if let Some(&slot) = self.slots.anchors.get(&a) {
                for l in self.layers.iter().filter(|l| shown(l, a)) {
                    at_depth(pass, size, n, slot);
                    l.draw(pass, a, usize::MAX, f);
                }
            }
        }
    }

    /// what its layers keep falling while a journey shows no forest whole, over everything
    pub fn draw_journey(&self, pass: &mut wgpu::RenderPass, f: &Frame, hidden: &std::collections::HashSet<String>) {
        pass.set_viewport(0.0, 0.0, f.size[0] as f32, f.size[1] as f32, 0.0, 1.0);
        for l in self.layers.iter().filter(|l| !hidden.contains(l.id())) {
            l.journey(pass, f);
        }
    }

    pub fn bindings(&self) -> Vec<(&crate::gpu::Program, &crate::gpu::Bindings)> {
        self.layers.iter().flat_map(|l| l.bindings()).chain(self.canopy.bindings()).chain(self.shade.bindings()).collect()
    }
}

// the next slice is built on a thread of its own (render.rs prepare)
const _: fn() = || {
    fn send<T: Send>() {}
    send::<Slice>();
};
