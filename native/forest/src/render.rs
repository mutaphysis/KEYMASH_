//! The picture, as render.ts draws it: the climate stepped and its light, air and wind shared by every program; the
//! camera (its zoom, kept inside the world); the slices, each through its view of the camera, back to front, a
//! slice's sky worked out small ahead of the scene's passes; and post finishing it onto the output. While a journey
//! moves a forest the current slice's background is drawn first (the far woods, which the next slice takes over),
//! then every slice's forest, one with an opacity into a target of its own laid over the picture with it; and the
//! weather the forests shown no longer carry over everything. What the director asks of the forest is here too.
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use std::sync::Arc;

use crate::assets::Assets;
use crate::budget::{PixelBudget, LADDER};
use crate::climate::{self, Climate, ClimateNow, ClimateRates, CLIMATE_RATES};
use crate::far::{ahead, front_of, onward, settled, FarRow, FAR_FRONT};
use crate::gpu::Shaders;
use crate::ground::WORLD;
use crate::layers::{self, Depth, Draw, Stock, Use, DEPTH, MOSSES, SCENE};
use crate::slice::{self, Part, Slice};
use crate::world::{Stand, World};

/// the shared uniforms by name (layer.ts Shared), as numbers
pub type Common = HashMap<&'static str, Vec<f64>>;

/// every picture the renderer loads with itself, by the web's keys; a slice adds what it stands (slice::pictures)
pub const PICTURES: [&str; 10] = ["ground", "ground-c", "soil-0", "soil-1", "soil-2", "soil-3", MOSSES[0], MOSSES[1], MOSSES[2], MOSSES[3]];

/// view units from the top of the stage to the bottom at zoom 1; where the floor sits at rest, a share of the view
/// from its bottom; how far out and in the camera zooms
pub const VIEW_H: f64 = 720.0;
pub const FLOOR_AT: f64 = 0.38;
pub const ZOOM: [f64; 2] = [0.5, 4.0];

/// a render pass into `view`, cleared first (a tiled GPU would load the last frame's otherwise)
pub fn pass<'a>(enc: &'a mut wgpu::CommandEncoder, view: &wgpu::TextureView, label: &str, clear: wgpu::Color) -> wgpu::RenderPass<'a> {
    enc.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(clear), store: wgpu::StoreOp::Store },
        })],
        ..Default::default()
    })
}

/// a pass into the scene's colour (cleared, or what it holds kept) with its depth cleared: each slice, or part of
/// one, is drawn over the whole depth range on its own
fn scene_pass<'a>(enc: &'a mut wgpu::CommandEncoder, view: &wgpu::TextureView, depth: &wgpu::TextureView, clear: bool) -> wgpu::RenderPass<'a> {
    enc.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("scene"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load: if clear { wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT) } else { wgpu::LoadOp::Load }, store: wgpu::StoreOp::Store },
        })],
        // nothing needs the depth after the pass: not stored
        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
            view: depth,
            depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
            stencil_ops: None,
        }),
        ..Default::default()
    })
}

/// a slice, as the director names it
pub type SliceId = u64;

/// the targets for an output size: the scene, its depth, the one a fading forest is drawn into, the sky's
struct Targets {
    size: [u32; 2],
    scene: wgpu::TextureView,
    depth: wgpu::TextureView,
    aside: wgpu::TextureView,
    sky: wgpu::TextureView,
}

/// the slice prepared for the next journey: the world it reads, the slice it follows and that one's woods then, the
/// far woods it stands; built on a thread of its own
struct Coming {
    world: Arc<World>,
    from: SliceId,
    woods: Vec<FarRow>,
    rows: Vec<FarRow>,
    state: Build,
}

/// the next slice asked for (expect): the climate then, and the sun's slant every frame since. Reading its world and
/// building it take threads as long as they take; built from this and caught up on these (Slice::catch_up), it
/// stands as it would had it been built on that frame and followed the sun since, the same in every run
struct Asked {
    now: ClimateNow,
    suns: Vec<f64>,
}

enum Build {
    /// on its thread, for the targets as they were then (their size)
    On(Receiver<Result<Slice, String>>, Option<[u32; 2]>),
    Done(Slice),
    Failed,
}

/// what building a slice takes, all of it shared, to hand to a thread: building one (its meshes, bind groups, the
/// shade map's bake, its new trees' pictures decoded and uploaded) costs tens of ms, more on an Apple TV, and a frame
/// has 16
#[derive(Clone)]
struct Builder {
    device: wgpu::Device,
    queue: wgpu::Queue,
    shaders: Arc<Shaders>,
    assets: Arc<Assets>,
    base: Arc<Stock>,
}

impl Builder {
    /// a slice for `world` standing far woods `rows`, the pictures it stands loaded first, fitted to the targets
    /// (their size and the sky's) if there are any yet; `now`: the climate it will show in, and reduced motion (Slice::new)
    fn build(&self, world: Arc<World>, rows: Vec<FarRow>, targets: Option<([u32; 2], wgpu::TextureView)>, now: Option<(ClimateNow, bool)>) -> Result<Slice, String> {
        for k in slice::pictures(&self.assets, &world, &rows) {
            self.assets.add(&k)?;
        }
        let mut s = Slice::new(&self.device, &self.queue, &self.shaders, &self.assets, &self.base, world, rows, now.as_ref().map(|(n, g)| (n, *g)))?;
        if let Some((size, sky)) = targets {
            s.resize(&self.device, size, &sky);
        }
        Ok(s)
    }
}

pub struct Renderer {
    shaders: Arc<Shaders>,
    pub assets: Arc<Assets>,
    /// the pictures every slice stands (PICTURES and what the renderer loads with them): never pruned
    fixed: HashSet<String>,
    /// the pictures every slice shares
    base: Arc<Stock>,
    post: Draw,
    /// a fading forest's target laid over the scene: a use per slice that may fade in one frame
    fade: Draw,
    fades: Vec<Use>,
    targets: Option<Targets>,
    slices: Vec<(SliceId, Slice)>,
    ids: SliceId,
    pub current: Option<SliceId>,
    coming: Option<Coming>,
    asked: Option<Asked>,
    /// held by every thread building a slice: pictures aren't pruned while one is, it may be decoding some
    building: Arc<()>,
    /// the climate going on, what the text asks of it, and an edit's journey under way (the text it goes to, the
    /// climate as it set out, where the text starts)
    pub now: ClimateNow,
    text: Climate,
    trip: Option<(Climate, ClimateNow, ClimateNow)>,
    pub rates: ClimateRates,
    pub gentle: bool,
    /// the camera: where the view's middle stands, its zoom (1: VIEW_H tall); the output's size
    pub cam: [f64; 2],
    pub zoom: f64,
    size: [u32; 2],
    /// the scene target's pixels: a pixel per output pixel at most, fewer as frames come slowly (post stretches it)
    pub budget: PixelBudget,
    /// output pixels per point: the scene draws a pixel per point at most (a retina screen's post stretches it 2:1,
    /// evenly soft and steady as it pans), as the web's a pixel per CSS pixel
    pub dpr: f64,
    /// screen pixels per output pixel after post (1: the output is the screen's; the Apple TV draws 1080p that tvOS
    /// scales onto a 4K screen: 2); post stretches the scene smoothly when the whole stretch is large
    pub after: f64,
    /// the piano as the forest sees it (the host sets what it heard: Piano::hear)
    pub piano: layers::Piano,
    /// how far the camera has flown forward on a journey (depths: the forest stands at 1)
    pub forward: f64,
    last: Option<f64>,
    /// the layers left out (by id), as the web's debug.hidden
    pub hidden: HashSet<String>,
    /// frames drawn offline (the desktop's --play): what a thread reads or builds is waited for where a live frame
    /// goes on without it, so the journey sets out on the same frame in every run
    pub wait: bool,
}

impl Renderer {
    /// `assets`: PICTURES loaded; `world`: the first slice, in its own climate settled; `size`: the output's
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat, shaders: &Path, assets: Assets, world: Arc<World>, size: [u32; 2]) -> Result<Renderer, String> {
        for k in layers::buried::pictures(&assets.manifest).into_iter().chain(layers::growth::pictures(&assets.manifest)).chain(layers::canopy::pictures()) {
            assets.add(&k)?;
        }
        let fixed = assets.keys();
        let base = Arc::new(Stock::new(device, queue, &assets));
        let assets = Arc::new(assets);
        let shaders = Arc::new(Shaders::new(shaders));
        let post = Draw::new(device, &shaders, "post", Some(format), &[], None, Depth::None)?;
        let fade = Draw::new(device, &shaders, "fade", None, &[], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::None)?;
        let now = climate::settled(&world.climate);
        let text = world.climate;
        let mut r = Renderer {
            shaders,
            assets,
            fixed,
            base,
            post,
            fade,
            fades: vec![],
            targets: None,
            slices: vec![],
            ids: 0,
            current: None,
            coming: None,
            asked: None,
            building: Arc::new(()),
            now,
            text,
            trip: None,
            rates: CLIMATE_RATES,
            gentle: false,
            cam: [0.0, 0.0],
            zoom: 1.0,
            size,
            piano: Default::default(),
            budget: PixelBudget::new(std::iter::once(f64::INFINITY).chain(LADDER).collect(), 0),
            dpr: 1.0,
            after: 1.0,
            forward: 0.0,
            last: None,
            hidden: Default::default(),
            wait: false,
        };
        let rows = world.far.clone();
        let s = r.builder(device, queue).build(world, rows, None, None)?;
        r.push(s);
        r.home(0.0);
        Ok(r)
    }

    fn builder(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> Builder {
        Builder { device: device.clone(), queue: queue.clone(), shaders: self.shaders.clone(), assets: self.assets.clone(), base: self.base.clone() }
    }

    /// the targets as a slice built now fits them
    fn fit(&self) -> Option<([u32; 2], wgpu::TextureView)> {
        self.targets.as_ref().map(|t| (t.size, t.sky.clone()))
    }

    /// a slice for `world` standing far woods `rows`, built here and now, for the climate as it stands
    fn build(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, world: Arc<World>, rows: Vec<FarRow>) -> Result<Slice, String> {
        self.builder(device, queue).build(world, rows, self.fit(), Some((self.now.clone(), self.gentle)))
    }

    fn push(&mut self, s: Slice) -> SliceId {
        self.ids += 1;
        self.slices.push((self.ids, s));
        self.current = Some(self.ids);
        self.ids
    }

    pub fn slice(&self, id: SliceId) -> Option<&Slice> {
        self.slices.iter().find(|(i, _)| *i == id).map(|(_, s)| s)
    }

    pub fn slice_mut(&mut self, id: SliceId) -> Option<&mut Slice> {
        self.slices.iter_mut().find(|(i, _)| *i == id).map(|(_, s)| s)
    }

    pub fn current_slice(&self) -> Option<&Slice> {
        self.current.and_then(|id| self.slice(id))
    }

    pub fn current_mut(&mut self) -> Option<&mut Slice> {
        self.current.and_then(|id| self.slice_mut(id))
    }

    /// the current slice's shade map, its tiles as layers/shade.rs lays them out
    pub fn shade_map(&self) -> &wgpu::Texture {
        self.current_slice().expect("a slice").shade_map()
    }

    /// every layer's id, back to front
    pub fn layer_ids(&self) -> Vec<&'static str> {
        self.current_slice().map_or(vec![], |s| s.layer_ids())
    }

    /// uniforms no one has set: printed once, so a missing shared value doesn't pass as black
    pub fn report_unset(&self) {
        let mut seen = std::collections::BTreeSet::new();
        let all = self.slices.iter().flat_map(|(_, s)| s.bindings()).chain([self.post.bindings()]);
        for (p, b) in all {
            let unset: Vec<_> = p.unset(b).collect();
            if !unset.is_empty() && seen.insert(p.name.clone()) {
                eprintln!("{}: unset uniforms {unset:?}", p.name);
            }
        }
    }

    // the camera

    /// view units from the top of the output to the bottom at the zoom now
    pub fn view_h(&self) -> f64 {
        VIEW_H / self.zoom
    }

    /// the output's width over its height
    pub fn aspect(&self) -> f64 {
        self.size[0] as f64 / self.size[1].max(1) as f64
    }

    /// the camera as the layers read it: centre, half width, half height
    pub fn view(&self) -> [f64; 4] {
        let hh = self.view_h() / 2.0;
        [self.cam[0], self.cam[1], hh * self.aspect(), hh]
    }

    /// where the camera rests over x: the floor under it at FLOOR_AT of the view
    pub fn home_y(&self, x: f64) -> f64 {
        self.current_slice().map_or(0.0, |s| s.world.terrain.height_at(x)) + self.view_h() * (FLOOR_AT - 0.5)
    }

    pub fn home(&mut self, x: f64) {
        self.cam = [x, self.home_y(x)];
        self.clamp();
    }

    /// moves the camera by a drag of dx, dy output pixels (the world follows the hand)
    pub fn pan(&mut self, dx: f64, dy: f64) {
        let k = self.view_h() / self.size[1].max(1) as f64;
        self.cam[0] -= dx * k;
        self.cam[1] += dy * k;
        self.clamp();
    }

    /// zooms by `f` (> 1: closer) about the output point x, y (pixels): what is under it stays there
    pub fn zoom_at(&mut self, f: f64, x: f64, y: f64) {
        let [w, h] = [self.size[0] as f64, self.size[1].max(1) as f64];
        let k = self.view_h() / h;
        let (wx, wy) = (self.cam[0] + (x - w / 2.0) * k, self.cam[1] - (y - h / 2.0) * k);
        self.zoom = (self.zoom * f).clamp(ZOOM[0], ZOOM[1]);
        let k = self.view_h() / h;
        self.cam = [wx - (x - w / 2.0) * k, wy + (y - h / 2.0) * k];
        self.clamp();
    }

    /// the view kept inside the world (its middle, where the view is wider)
    pub fn clamp(&mut self) {
        let hh = self.view_h() / 2.0;
        let hw = hh * self.aspect();
        let c = &mut self.cam;
        c[0] = if WORLD.x1 - WORLD.x0 <= 2.0 * hw { (WORLD.x0 + WORLD.x1) / 2.0 } else { c[0].clamp(WORLD.x0 + hw, WORLD.x1 - hw) };
        c[1] = if WORLD.top - WORLD.bottom <= 2.0 * hh { (WORLD.top + WORLD.bottom) / 2.0 } else { c[1].clamp(WORLD.bottom + hh, WORLD.top - hh) };
    }

    /// the middle of the widest gap between two trunks of the slice shown near x (a gap further off counts less)
    pub fn gap_near(&self, x: f64) -> f64 {
        let mut xs: Vec<f64> = self.current_slice().map_or(vec![], |s| s.world.trees.iter().map(|t| t.x).collect());
        xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let (mut best, mut score) = (x, f64::NEG_INFINITY);
        for w in xs.windows(2) {
            let mid = (w[0] + w[1]) / 2.0;
            let s = w[1] - w[0] - 0.8 * (mid - x).abs();
            if s > score {
                (best, score) = (mid, s);
            }
        }
        best
    }

    // the climate

    /// an edit's journey: the climate `share` of the way to where `text` starts, from where it was as the journey
    /// set out; at 1 it is there, and the text is what the climate follows
    pub fn travel(&mut self, text: &Climate, share: f64) {
        if self.trip.as_ref().is_none_or(|t| t.0 != *text) {
            self.trip = Some((*text, self.now.clone(), climate::settled(text)));
        }
        self.text = *text;
        let (_, from, to) = self.trip.clone().unwrap();
        climate::travel_climate(&mut self.now, &from, &to, share);
        if share >= 1.0 {
            self.trip = None;
        }
    }

    /// the climate going on, as the next slice reads it, `seasons` on
    pub fn ongoing(&mut self, seasons: f64) -> Climate {
        climate::enter_slice(&mut self.now);
        climate::climate_of(&self.now, seasons)
    }

    /// on a journey: the year on by `seasons`
    pub fn pass_year(&mut self, seasons: f64) {
        climate::pass_year(&mut self.now, seasons);
    }

    // the slices, for the director

    /// a new slice for `world`, over the others, the current one; it takes over `from`'s far woods onward (as they
    /// will stand once the journey has flown a step), its own giving only their back row
    pub fn add_slice(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, world: Arc<World>, from: SliceId) -> Option<SliceId> {
        let woods = self.slice_mut(from)?.far_rows();
        self.poll(device);
        let asked = self.asked.take();
        if let Some(c) = self.coming.take() {
            if Arc::ptr_eq(&c.world, &world) && c.from == from && c.woods == woods {
                let built = match c.state {
                    Build::Done(s) => Some(s),
                    // asked for before its thread was done (the director waits for ready): waited for
                    Build::On(rx, _) => rx.recv().ok().and_then(Result::ok).map(|mut s| {
                        if let Some(t) = &self.targets {
                            s.resize(device, t.size, &t.sky);
                        }
                        s.catch_up(asked.as_ref().map_or(&[][..], |a| &a.suns));
                        s
                    }),
                    Build::Failed => None,
                };
                if let Some(s) = built {
                    return Some(self.push(s));
                }
            }
        }
        let rows = onward(&woods, &world.far);
        match self.build(device, queue, world, rows) {
            Ok(s) => Some(self.push(s)),
            Err(e) => {
                eprintln!("forest: the next slice: {e}");
                None
            }
        }
    }

    /// the director asks for the next slice (its world read on a thread, then prepare): it is built from the climate
    /// now, whenever that is
    pub fn expect(&mut self) {
        self.asked = Some(Asked { now: self.now.clone(), suns: vec![] });
    }

    /// add_slice(world, from) is coming: built now, on a thread, while the forest grows, so neither a frame nor the
    /// journey waits for it (ready says when it is there)
    pub fn prepare(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, world: Arc<World>, from: SliceId) {
        let Some(woods) = self.slice_mut(from).map(|s| s.far_rows()) else { return };
        if self.coming.as_ref().is_some_and(|c| Arc::ptr_eq(&c.world, &world) && c.from == from && c.woods == woods) {
            return;
        }
        let rows = onward(&woods, &world.far);
        let now = self.asked.as_ref().map_or(&self.now, |a| &a.now).clone();
        let (b, fit, token, now) = (self.builder(device, queue), self.fit(), self.building.clone(), Some((now, self.gentle)));
        let size = fit.as_ref().map(|f| f.0);
        let (w, r) = (world.clone(), rows.clone());
        let (tx, rx) = channel();
        // a slice asked for meanwhile drops this one's receiver: the thread's slice then goes with it, there
        std::thread::spawn(move || {
            let _building = token;
            let _ = tx.send(b.build(w, r, fit, now));
        });
        self.coming = Some(Coming { world, from, woods, rows, state: Build::On(rx, size) });
    }

    /// the coming slice, if its thread is done: fitted to the targets if they changed meanwhile
    fn poll(&mut self, device: &wgpu::Device) {
        let Some(c) = &mut self.coming else { return };
        let Build::On(rx, size) = &c.state else { return };
        let state = match rx.try_recv() {
            Err(TryRecvError::Empty) => return,
            Ok(Ok(mut s)) => {
                if let Some(t) = self.targets.as_ref().filter(|t| Some(t.size) != *size) {
                    s.resize(device, t.size, &t.sky);
                }
                // caught up, it follows the sun frame by frame from here
                if let Some(a) = self.asked.take() {
                    s.catch_up(&a.suns);
                }
                Build::Done(s)
            }
            Ok(Err(e)) => {
                eprintln!("forest: preparing the next slice: {e}");
                Build::Failed
            }
            Err(TryRecvError::Disconnected) => {
                eprintln!("forest: preparing the next slice: its thread failed");
                Build::Failed
            }
        };
        c.state = state;
    }

    /// whether a journey from slice `from` may set out: what it flies to is built (or couldn't be, and add_slice
    /// tries again)
    pub fn ready(&mut self, device: &wgpu::Device, from: SliceId) -> bool {
        self.poll(device);
        if self.wait {
            while self.coming.as_ref().is_some_and(|c| c.from == from && matches!(c.state, Build::On(..))) {
                std::thread::sleep(std::time::Duration::from_millis(1));
                self.poll(device);
            }
        }
        !self.coming.as_ref().is_some_and(|c| c.from == from && matches!(c.state, Build::On(..)))
    }

    pub fn drop_slice(&mut self, id: SliceId) {
        if self.coming.as_ref().is_some_and(|c| c.from == id) {
            self.coming = None;
        }
        self.slices.retain(|(i, _)| *i != id);
        if self.current == Some(id) {
            self.current = self.slices.last().map(|(i, _)| *i);
        }
        self.prune();
    }

    /// the pictures no slice stands any more go (a slice goes, or its far woods lose a row)
    fn prune(&mut self) {
        if Arc::strong_count(&self.building) > 1 {
            return;
        }
        let mut keep = self.fixed.clone();
        let mut stood = |world: &World, rows: &[FarRow]| keep.extend(slice::pictures(&self.assets, world, rows));
        for (_, s) in &mut self.slices {
            stood(&s.world.clone(), &s.far_rows());
        }
        if let Some(c) = &self.coming {
            stood(&c.world, &c.rows);
        }
        self.assets.prune(&keep);
    }

    /// what the next slice stands on: the forest in slice `id`'s front far row
    pub fn stand(&mut self, id: SliceId) -> Option<Stand> {
        front_of(&self.slice_mut(id)?.far_rows(), WORLD.x0, WORLD.x1)
    }

    /// `world`'s forest (an edit's) in slice `id`'s front far row from now on: what a journey flies to
    pub fn preview(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, id: SliceId, world: &World) {
        let row = FarRow { depth: FAR_FRONT, terrain: world.terrain.clone(), trees: world.trees.clone() };
        let Some(rows) = self.slice_mut(id).map(|s| ahead(&s.far_rows(), &row)) else { return };
        for k in layers::far::pictures(&self.assets.manifest, &rows) {
            if let Err(e) = self.assets.add(&k) {
                eprintln!("forest: {e}");
            }
        }
        let Some(s) = self.slices.iter_mut().find(|(i, _)| *i == id).map(|(_, s)| s) else { return };
        s.set_far(device, queue, &self.assets, rows);
    }

    /// how far slice `id`'s far row at `depth` has sunk into the mist
    pub fn mist(&mut self, id: SliceId, depth: f64, m: f64) {
        if let Some(s) = self.slice_mut(id) {
            s.mist(depth, m);
        }
    }

    /// slice `id`'s far woods without the row that came to stand where its forest stands: the journey is over
    pub fn settle(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, id: SliceId) {
        let Some(s) = self.slices.iter_mut().find(|(i, _)| *i == id).map(|(_, s)| s) else { return };
        let rows = settled(&s.far_rows());
        s.set_far(device, queue, &self.assets, rows);
        self.prune();
    }

    // the frame

    /// the scene's size for an output of `size` in the budget now
    pub fn scene_size(&self, size: [u32; 2]) -> [u32; 2] {
        let k = (1.0 / self.dpr).min(self.budget.scale(size[0], size[1]));
        [((size[0] as f64 * k).round() as u32).max(1), ((size[1] as f64 * k).round() as u32).max(1)]
    }

    /// the targets for a scene of `size`, and the slices' own
    fn resize(&mut self, device: &wgpu::Device, size: [u32; 2]) {
        if self.targets.as_ref().is_some_and(|t| t.size == size) {
            return;
        }
        let make = |label: &str, format: wgpu::TextureFormat, usage: wgpu::TextureUsages| {
            device
                .create_texture(&wgpu::TextureDescriptor {
                    label: Some(label),
                    size: wgpu::Extent3d { width: size[0].max(1), height: size[1].max(1), depth_or_array_layers: 1 },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format,
                    usage: usage | wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                })
                .create_view(&Default::default())
        };
        let scene = make("scene", SCENE, wgpu::TextureUsages::TEXTURE_BINDING);
        let aside = make("aside", SCENE, wgpu::TextureUsages::TEXTURE_BINDING);
        let depth = make("scene depth", DEPTH, wgpu::TextureUsages::empty());
        self.post.bind_textures(device, &HashMap::from([("uScene", (&scene, &self.base.clamp))]));
        let tex = HashMap::from([("uScene", (&aside, &self.base.clamp))]);
        self.fades = (0..2).map(|_| self.fade.fork(device, &tex)).collect();
        let sky = layers::sky::target(device, size);
        for (_, s) in &mut self.slices {
            s.resize(device, size, &sky);
        }
        if let Some(Coming { state: Build::Done(s), .. }) = &mut self.coming {
            s.resize(device, size, &sky);
        }
        self.targets = Some(Targets { size, scene, depth, aside, sky });
    }

    /// one frame into `out` (`size` pixels), `time` seconds into the run: the climate and the slices' clocks on by
    /// the time since the last frame; the budget judges the frames by `time` too (the host's clock, in real time)
    pub fn frame(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, out: &wgpu::TextureView, size: [u32; 2], time: f64) {
        let dt = self.last.map_or(0.0, |l| (time - l).max(0.0));
        self.last = Some(time);
        self.size = size;
        self.budget.frame(dt, time * 1000.0);
        let size = self.scene_size(size);
        self.resize(device, size);
        let Some(cur) = self.current else { return };
        self.piano.run += dt * self.piano.rate;
        // the climate goes on toward what the text asks (an edit's journey keeps the text it goes to, the forest it
        // leaves still shown)
        let g = &self.slice(cur).unwrap().world;
        if !g.carried && self.trip.as_ref().is_none_or(|t| t.0 == g.climate) {
            self.text = g.climate;
        }
        climate::step_climate(&mut self.now, &self.text, dt, self.gentle, &self.rates, None);
        self.clamp();
        for (_, s) in &mut self.slices {
            s.step(device, queue, dt, &self.now);
        }
        // the coming slice's shade keeps up with the sun too, so it isn't all baked again in the frame it first shows;
        // until it is there, the sun is kept for it to catch up on (polled every frame, so that falls on whichever
        // frame its thread is done, not on the journey's first)
        self.poll(device);
        if let Some(Coming { state: Build::Done(s), .. }) = &mut self.coming {
            s.follow(device, queue, &self.now);
        } else if let Some(a) = &mut self.asked {
            a.suns.push(self.now.c.sun.slant);
        }

        // a slice drawn whole; while a journey moves a forest, the current slice's background first, then every
        // slice's forest
        let split = self.slices.len() > 1 || self.slices.iter().any(|(_, s)| s.split());
        let shown = self.slices.iter().map(|(_, s)| s.view.opacity.min(1.0)).fold(0.0, f64::max);
        let journey = if split && shown < 1.0 { 1.0 - shown } else { 0.0 };
        let mut shared = climate::uniforms(&self.now);
        shared.push(("uForward", vec![self.forward]));
        shared.push(("uReach", vec![if split { 1.0 } else { 0.0 }]));
        let cam = self.view();
        let (now, gentle, piano) = (&self.now, self.gentle, self.piano);
        let mut frames = vec![];
        for (id, s) in &mut self.slices {
            let f = s.frame(&shared, cam, size, now, time, dt, if *id == cur { journey } else { 0.0 }, gentle, piano);
            s.set(queue, &f);
            frames.push(f);
        }
        let ci = self.slices.iter().position(|(i, _)| *i == cur).unwrap();
        let draws: Vec<(usize, Part)> =
            if split { std::iter::once((ci, Part::Back)).chain((0..self.slices.len()).map(|i| (i, Part::Fore))).collect() } else { (0..self.slices.len()).map(|i| (i, Part::All)).collect() };
        // a forest with an opacity is drawn aside and laid over with it: its fade's uniforms
        let mut fades = 0;
        for (i, part) in &draws {
            let opacity = if *part == Part::Back { 1.0 } else { self.slices[*i].1.view.opacity };
            if opacity > 0.0 && opacity < 1.0 && fades < self.fades.len() {
                self.fade.set_use(&mut self.fades[fades], &[], &[("uOpacity", &[opacity])]);
                fades += 1;
            }
        }
        let seed = if self.gentle { 0.0 } else { (time * 97.13) % 1000.0 };
        self.post.set(&frames[ci].still, &[("uAspect", &[self.aspect(), 1.0]), ("uAfter", &[self.after]), ("uSeed", &[seed])]);

        let t = self.targets.as_ref().unwrap();
        let mut enc = device.create_command_encoder(&Default::default());
        let mut fresh = true;
        let mut fade = 0;
        for (i, part) in draws {
            let s = &self.slices[i].1;
            let f = &frames[i];
            let opacity = if part == Part::Back { 1.0 } else { s.view.opacity };
            if opacity <= 0.0 {
                continue;
            }
            s.prepare(&mut enc, f, part);
            let aside = opacity < 1.0 && fade < fades;
            {
                let into = if aside { &t.aside } else { &t.scene };
                let mut p = scene_pass(&mut enc, into, &t.depth, aside || fresh);
                s.draw(&mut p, f, part, &self.hidden);
            }
            if !aside {
                fresh = false;
                continue;
            }
            // laid over the picture with its opacity
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("fade"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &t.scene,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: if fresh { wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT) } else { wgpu::LoadOp::Load }, store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            fresh = false;
            self.fade.bind_use(&mut p, &self.fades[fade]);
            p.draw(0..3, 0..1);
            fade += 1;
        }
        // the weather the session keeps: what of it the forests shown no longer carry, over everything
        if journey > 0.0 {
            let mut p = scene_pass(&mut enc, &t.scene, &t.depth, fresh);
            fresh = false;
            self.slices[ci].1.draw_journey(&mut p, &frames[ci], &self.hidden);
        }
        if fresh {
            // nothing drawn at all: cleared still
            drop(pass(&mut enc, &t.scene, "scene", wgpu::Color::TRANSPARENT));
        }
        self.post.screen(&mut pass(&mut enc, out, "post", wgpu::Color::BLACK));
        self.shaders.uniforms.flush(queue);
        queue.submit([enc.finish()]);
    }
}
