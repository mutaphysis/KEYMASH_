//! The picture, as render.ts draws it: the frame's shared values (the climate's light, air and wind; what the layers
//! measured), each layer's passes of its own (the sky worked out small), then the scene in a target of its own, the
//! canopy first (opaque, front to back, writing depth), then the layers back to front at their anchors (layer.ts
//! ANCHORS: sky, ridge, ground, the trunks so far), each at its depth slot, and post finishing it onto the output. The climate is stepped by whoever runs the frames.
use std::collections::HashMap;
use std::path::Path;

use crate::assets::Assets;
use crate::climate::{self, ClimateNow};
use crate::crown::{fleck_light, fleck_share, Flecks};
use crate::floor;
use crate::ground::Terrain;
use crate::layers::canopy::{forest_order, Canopy, Step};
use crate::layers::shade::Shade;
use crate::layers::{self, Anchor, Depth, Draw, Frame, Kit, Layer, Stock, ANCHORS, DEPTH, MOSSES, SCENE, TREE_ANCHORS};
use crate::world::World;

/// the shared uniforms by name (layer.ts Shared), as numbers
pub type Common = HashMap<String, Vec<f64>>;

/// every picture the layers so far read, by the web's keys
pub const PICTURES: [&str; 10] = ["ground", "ground-c", "soil-0", "soil-1", "soil-2", "soil-3", MOSSES[0], MOSSES[1], MOSSES[2], MOSSES[3]];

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

pub struct Renderer {
    /// back to front
    layers: Vec<Box<dyn Layer>>,
    canopy: Canopy,
    shade: Shade,
    order: Vec<Step>,
    slots: Slots,
    post: Draw,
    stock: Stock,
    /// the scene's target, its depth, and the output size they are for
    scene: Option<([u32; 2], wgpu::TextureView, wgpu::TextureView)>,
    pub terrain: Terrain,
    flecks: Flecks,
    /// the shared values that stay as they are: the ground's, the pictures', the shade map's
    pub common: Common,
    /// the camera: centre x, y; half width, half height, in view units
    pub cam: [f64; 4],
    /// seconds the slice had lived when the run began (its clock: the net grows on it)
    pub age: f64,
    /// the clock at the frame before
    last: Option<f64>,
    /// the layers left out (by id), as the web's debug.hidden
    pub hidden: std::collections::HashSet<String>,
}

impl Renderer {
    /// `assets`: PICTURES loaded (what else the world stands is added); `format`: the output's
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        shaders: &Path,
        assets: &mut Assets,
        world: &World,
    ) -> Result<Renderer, String> {
        layers::trunks::load(assets, &world.trees)?;
        for k in layers::far::pictures(&assets.manifest, &world.far) {
            assets.add(&k)?;
        }
        for k in layers::buried::pictures(&assets.manifest) {
            assets.add(&k)?;
        }
        for k in layers::growth::pictures(&assets.manifest) {
            assets.add(&k)?;
        }
        for k in layers::canopy::pictures() {
            assets.add(&k)?;
        }
        let assets = &*assets;
        let terrain = world.terrain.clone();
        let mut common = Common::new();
        layers::ground::common(assets, &terrain, &mut common);
        for (k, v) in climate::uniforms(&climate::settled(&world.climate)) {
            common.entry(k.into()).or_insert(v);
        }
        let floor = floor::build(&terrain);
        let stock = Stock::new(device, queue, assets, &floor.at);
        let kit = Kit { device, queue, shaders, assets, stock: &stock };
        let buried = layers::buried::BuriedLayer::new(&kit, &terrain, &world.buried)?;
        let ground_atlas = layers::buried::ATLASES.iter().position(|a| *a == "ground-0").expect("buried: the ground atlas");
        let fall = layers::fall::FallLayer::new(&kit, &buried.views[ground_atlas], &terrain, &world.trees, &world.crown.pieces)?;
        let buried = Box::new(buried);
        // in the order the web's kinds draw at one anchor (render.ts kinds): the snow's pack before the fog's veils
        // and the mushrooms standing in them
        let layers: Vec<Box<dyn Layer>> = vec![
            Box::new(layers::sky::Sky::new(&kit)?),
            Box::new(layers::far::Far::new(&kit, &world.far)?),
            Box::new(layers::ridge::Ridge::new(&kit, &terrain)?),
            Box::new(layers::snow::Snow::new(&kit, &terrain, layers::ridge::strip_h(assets))?),
            Box::new(layers::fog::Fog::new(&kit, &terrain, &world.trees)?),
            Box::new(layers::growth::Growth::new(&kit, &terrain, &world.plants, &world.shrooms)?),
            Box::new(layers::ground::Ground::new(&kit, &floor.verts, &common)?),
            Box::new(layers::roots::Roots::new(&kit, &terrain, &world.trees, &world.roots)?),
            Box::new(layers::hyphae::HyphaeLayer::new(&kit, &terrain, &world.hyphae, &world.shrooms)?),
            Box::new(layers::trunks::Trunks::new(&kit, &terrain, &world.trees)?),
            buried,
            Box::new(fall),
            Box::new(layers::rays::Rays::new(&kit)?),
            Box::new(layers::rain::Rain::new(&kit)?),
            Box::new(layers::fireflies::Fireflies::new(&kit, &terrain)?),
        ];
        let canopy = Canopy::new(&kit, &terrain, &world.trees, &world.crown.pieces)?;
        let mut order = forest_order(&world.crown.pieces);
        let slots = assign_slots(&mut order, world.trees.len(), &layers);
        let trunks = layers::trunks::meshes(&assets.manifest, &terrain, &world.trees);
        let mut shade = Shade::new(device, shaders, stock.shade.clone(), &canopy, &trunks, &order)?;
        shade.bake_all(device, queue);
        let post = Draw::new(device, shaders, "post", Some(format), &[], None, Depth::None)?;
        let cam = [0.0, terrain.height_at(0.0) - 40.0, 320.0, 180.0];
        Ok(Renderer { layers, canopy, shade, order, slots, post, stock, scene: None, terrain, flecks: world.flecks, common, cam, age: 0.0, last: None, hidden: Default::default() })
    }

    /// uniforms no one has set: printed once, so a missing shared value doesn't pass as black
    /// the canopy's shade map, its tiles as layers/shade.rs lays them out
    pub fn shade_map(&self) -> &wgpu::Texture {
        &self.stock.shade_map
    }

    /// every layer's id, back to front
    pub fn layer_ids(&self) -> Vec<&'static str> {
        self.layers.iter().map(|l| l.id()).collect()
    }

    pub fn report_unset(&self) {
        let mut seen = std::collections::BTreeSet::new();
        for (p, b) in self.layers.iter().flat_map(|l| l.bindings()).chain(self.canopy.bindings()).chain(self.shade.bindings()).chain([self.post.bindings()]) {
            let unset: Vec<_> = p.unset(b).collect();
            if !unset.is_empty() && seen.insert(p.name.clone()) {
                eprintln!("{}: unset uniforms {unset:?}", p.name);
            }
        }
    }

    /// the scene's target for an output of `size`, and the layers' own
    fn resize(&mut self, device: &wgpu::Device, size: [u32; 2]) {
        if self.scene.as_ref().is_some_and(|(s, _, _)| *s == size) {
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
        let depth = make("scene depth", DEPTH, wgpu::TextureUsages::empty());
        self.post.bind_textures(device, &HashMap::from([("uScene", (&scene, &self.stock.clamp))]));
        let sky = layers::sky::target(device, size);
        for l in &mut self.layers {
            l.resize(device, size, &sky);
        }
        self.scene = Some((size, scene, depth));
    }

    /// one frame into `out` (`size` pixels), in the climate `now`, `time` seconds into the run (the grain's pattern)
    pub fn frame(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, out: &wgpu::TextureView, size: [u32; 2], now: &ClimateNow, time: f64) {
        self.resize(device, size);
        self.shade.frame(device, queue, now.c.sun.slant);
        let mut shared: Vec<(&str, Vec<f64>)> = self.common.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
        shared.extend(climate::uniforms(now));
        shared.push(("uFlecks", vec![self.flecks[0], fleck_share(&self.flecks, now.c.season), fleck_light(now.c.rain)]));
        shared.extend(self.shade.shared());
        shared.push(("uCam", self.cam.to_vec()));
        shared.push(("uForward", vec![0.0]));
        shared.push(("uReach", vec![0.0]));
        let f = Frame { shared, size, weathered: climate::weathered(now), age: self.age + time, gentle: false, time, dt: self.last.map_or(0.0, |l| (time - l).max(0.0)), cam: self.cam, now };
        self.last = Some(time);
        for l in &mut self.layers {
            l.set(queue, &f);
        }
        // the crown program declares the bake's values too (crown.glsl) without reading them: WebGL leaves them at 0
        let shade: [(&str, &[f64]); 3] = [("uCrownShadow", &[0.0]), ("uShadeSlant", &[0.0]), ("uRaySlant", &[0.0])];
        self.canopy.set(queue, &f, now.c.season, &shade);
        self.post.set(queue, &f.shared, &[("uAspect", &f.aspect()), ("uSeed", &[(time * 97.13) % 1000.0])]);

        let mut enc = device.create_command_encoder(&Default::default());
        for l in &self.layers {
            l.prepare(&mut enc, &f);
        }
        {
            let (_, scene, depth) = self.scene.as_ref().unwrap();
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("scene"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: scene,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
                })],
                // nothing needs the depth after the pass: not stored
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: depth,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            let n = self.slots.count;
            self.canopy.draw(&mut p, &self.order, &f, |p, slot| at_depth(p, size, n, slot));
            for a in ANCHORS {
                if a == Anchor::TreeBehind {
                    // the tree anchors, per tree in the forest's order, where its trunk stands among its crown's pieces
                    for st in self.order.iter().filter(|s| s.piece.is_none()) {
                        for ta in TREE_ANCHORS {
                            for l in self.layers.iter().filter(|l| l.anchors().contains(&ta) && !self.hidden.contains(l.id())) {
                                at_depth(&mut p, size, n, self.slots.trunks[st.tree]);
                                l.draw(&mut p, ta, st.tree, &f);
                            }
                        }
                    }
                } else if let Some(&slot) = self.slots.anchors.get(&a) {
                    for l in self.layers.iter().filter(|l| l.anchors().contains(&a) && !self.hidden.contains(l.id())) {
                        at_depth(&mut p, size, n, slot);
                        l.draw(&mut p, a, usize::MAX, &f);
                    }
                }
            }
        }
        self.post.screen(&mut pass(&mut enc, out, "post", wgpu::Color::BLACK));
        queue.submit([enc.finish()]);
    }
}
