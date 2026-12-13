//! The layers of a slice of forest, as layers/*.ts: each draws at its anchor (layer.ts ANCHORS), back to front, with
//! the web's own programs. What they share: `Draw` (a program ready to draw), `Lit` (a lit program and its WEATHER
//! twin), `Stock` (the textures every layer may read), and the frame's values (`Frame`).
use std::collections::HashMap;

use crate::assets::Assets;
use crate::gpu::{self, Bindings, Program, Shaders};

pub mod buried;
pub mod canopy;
pub mod fall;
pub mod far;
pub mod fireflies;
pub mod fog;
pub mod ground;
pub mod growth;
pub mod hyphae;
pub mod rain;
pub mod rays;
pub mod ridge;
pub mod roots;
pub mod shade;
pub mod snow;
pub mod sky;
pub mod trunks;

/// the scene's targets: RGBA8, as gl.ts's target(); WebGL's numbers as they are, no sRGB
pub const SCENE: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// the scene's depth: a slot per draw (slice.ts assignSlots), the canopy writing its pieces'
pub const DEPTH: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;

/// where a layer draws, back to front (layer.ts ANCHORS); the tree anchors once per tree, in the forest's order
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Anchor {
    Sky,
    Far,
    Ridge,
    FloorBack,
    Ground,
    SoilVoids,
    SoilRoots,
    SoilFungi,
    AirBack,
    TreeBehind,
    TreeTrunk,
    TreeFront,
    FloorFront,
    SoilFront,
    AirFront,
}

pub const ANCHORS: [Anchor; 15] = [
    Anchor::Sky,
    Anchor::Far,
    Anchor::Ridge,
    Anchor::FloorBack,
    Anchor::Ground,
    Anchor::SoilVoids,
    Anchor::SoilRoots,
    Anchor::SoilFungi,
    Anchor::AirBack,
    Anchor::TreeBehind,
    Anchor::TreeTrunk,
    Anchor::TreeFront,
    Anchor::FloorFront,
    Anchor::SoilFront,
    Anchor::AirFront,
];
pub const TREE_ANCHORS: [Anchor; 3] = [Anchor::TreeBehind, Anchor::TreeTrunk, Anchor::TreeFront];

/// how a draw meets the scene's depth: not at all (a pass without depth), tested against what lies nearer (every
/// layer: WebGL's LESS, not writing it), or tested and written (the canopy, opaque)
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Depth {
    None,
    Test,
    Write,
}

impl Depth {
    fn state(self) -> Option<wgpu::DepthStencilState> {
        (self != Depth::None).then(|| wgpu::DepthStencilState {
            format: DEPTH,
            depth_write_enabled: Some(self == Depth::Write),
            depth_compare: Some(wgpu::CompareFunction::Less),
            stencil: Default::default(),
            bias: Default::default(),
        })
    }
}

/// what a layer needs to make its draws
pub struct Kit<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub shaders: &'a Shaders,
    pub assets: &'a Assets,
    pub stock: &'a Stock,
}

/// textures 32-bit float (read with texelFetch), which most GPUs can't filter
const UNFILTERABLE: [&str; 1] = ["uGroundAt"];

/// textures and samplers several layers read (layer.ts Shared): the canopy's shade map (shade.rs bakes it), the
/// floor's strip, soils and moss carpets (layers/ground.ts), the floor's lookup
pub struct Stock {
    pub shade: wgpu::TextureView,
    /// the shade map itself, to read back (the desktop's --shade)
    pub shade_map: wgpu::Texture,
    pub moss: wgpu::TextureView,
    pub strip: wgpu::TextureView,
    pub soil: wgpu::TextureView,
    /// the floor's lookup per mesh column (floor.rs `at`): RGBA32F, a texel each
    pub ground_at: wgpu::TextureView,
    /// gl.ts's wraps, trilinear
    pub clamp: wgpu::Sampler,
    pub repeat: wgpu::Sampler,
    /// for what is read exactly (texelFetch)
    pub nearest: wgpu::Sampler,
}

pub type Textures<'a> = HashMap<&'a str, (&'a wgpu::TextureView, &'a wgpu::Sampler)>;

impl Stock {
    /// the pictures every slice shares, and slice-less stand-ins for a ground's own (with_ground makes those)
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, assets: &Assets) -> Stock {
        let (shade, shade_map, ground_at) = Self::own(device, queue, &[0.0; crate::floor::AT_STRIDE]);
        let view = |t: &wgpu::Texture| t.create_view(&Default::default());
        Stock {
            shade,
            shade_map,
            moss: view(&assets.texture(device, queue, &MOSSES)),
            strip: view(&assets.texture(device, queue, &["ground"])),
            soil: view(&assets.texture(device, queue, &SOILS)),
            ground_at,
            clamp: gpu::sampler(device, "clamp", "clamp"),
            repeat: gpu::sampler(device, "repeat", "repeat"),
            nearest: gpu::nearest(device),
        }
    }

    /// the same pictures with a ground's own: its shade map (empty, for shade.rs to bake) and the floor's lookup `at`
    /// (floor.rs build)
    pub fn with_ground(&self, device: &wgpu::Device, queue: &wgpu::Queue, at: &[f32]) -> Stock {
        let (shade, shade_map, ground_at) = Self::own(device, queue, at);
        Stock { shade, shade_map, ground_at, moss: self.moss.clone(), strip: self.strip.clone(), soil: self.soil.clone(), clamp: self.clamp.clone(), repeat: self.repeat.clone(), nearest: self.nearest.clone() }
    }

    fn own(device: &wgpu::Device, queue: &wgpu::Queue, at: &[f32]) -> (wgpu::TextureView, wgpu::Texture, wgpu::TextureView) {
        let shade = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shade map"),
            size: wgpu::Extent3d { width: shade::SIZE[0], height: shade::SIZE[1], depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: shade::FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let cols = (at.len() / crate::floor::AT_STRIDE) as u32;
        let ground_at = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("ground at"),
            size: wgpu::Extent3d { width: cols, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            ground_at.as_image_copy(),
            bytemuck::cast_slice(at),
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(16 * cols), rows_per_image: None },
            wgpu::Extent3d { width: cols, height: 1, depth_or_array_layers: 1 },
        );
        (shade.create_view(&Default::default()), shade, ground_at.create_view(&Default::default()))
    }

    /// the shared textures by their GLSL names; a layer adds its own
    pub fn textures(&self) -> Textures<'_> {
        HashMap::from([
            ("uShadeMap", (&self.shade, &self.clamp)),
            ("uMossFill", (&self.moss, &self.repeat)),
            ("uStrip", (&self.strip, &self.clamp)),
            ("uSoil", (&self.soil, &self.repeat)),
            ("uGroundAt", (&self.ground_at, &self.nearest)),
        ])
    }
}

/// the moss carpets (layers/ground.ts): one array, repeating
pub const MOSSES: [&str; 4] = ["moss-0", "moss-1", "moss-2", "moss-3"];
/// the soil horizons in layer order (leafy humus is 3, stony 1)
pub const SOILS: [&str; 4] = ["soil-0", "soil-1", "soil-2", "soil-3"];

/// the mycelium's beads: periods a second they run at while no music plays
pub const BEAD_RUN: f64 = 0.25;
/// how far the net may grow ahead of its slice's clock or fall behind it (s), how strongly the notes push it, how
/// strongly it is pulled back toward the clock; the mean beat to start from
pub const GROW_AHEAD: f64 = 1.5;
pub const GROW_PUSH: f64 = 1.0;
pub const GROW_PULL: f64 = 0.4;
pub const MEAN_BEAT: f64 = 0.3;

/// the piano as the forest sees it (layer.ts PianoLight): its notes' swell, all and per band, a chord's accent; how
/// far the net has grown ahead of its clock, around the music's mean beat; the beads' pace and where they run
#[derive(Clone, Copy, Debug)]
pub struct Piano {
    pub beat: f64,
    pub bands: [f64; 3],
    pub accent: f64,
    pub ahead: f64,
    pub mean: f64,
    pub rate: f64,
    pub run: f64,
}

impl Default for Piano {
    fn default() -> Piano {
        Piano { beat: 0.0, bands: [0.0; 3], accent: 0.0, ahead: 0.0, mean: MEAN_BEAT, rate: BEAD_RUN, run: 0.0 }
    }
}

impl Piano {
    /// what the sound heard this frame (player.ts listen): the beads run at the music's pace (eased over a couple of
    /// seconds: a new piece's tempo doesn't jerk them), and the net grows on with it: faster on a note, slower between,
    /// around the music's mean, pulled back toward its clock; never backwards, never further than GROW_AHEAD from it
    pub fn hear(&mut self, beat: f64, bands: [f64; 3], accent: f64, bead_rate: Option<f64>, dt: f64) {
        (self.beat, self.bands, self.accent) = (beat, bands, accent);
        self.rate += (bead_rate.unwrap_or(BEAD_RUN) - self.rate) * (dt / 2.0).min(1.0);
        self.mean += (self.beat - self.mean) * (dt / 2.0).min(1.0);
        let speed = (1.0 + GROW_PUSH * (self.beat - self.mean) - GROW_PULL * self.ahead).max(0.3);
        self.ahead = (self.ahead + (speed - 1.0) * dt).clamp(-GROW_AHEAD, GROW_AHEAD);
    }
}

/// this frame's values every layer may take: the shared uniforms by name, the output's size, whether the climate
/// brings weather (the lit programs' twins draw then)
pub struct Frame<'a> {
    /// the shared uniforms through the slice's view of the camera (its forest), and through the camera as it is (its
    /// background at BACK, what a journey keeps falling): the same while no journey moves the forest
    pub shared: Vec<(&'a str, Vec<f64>)>,
    pub still: Vec<(&'a str, Vec<f64>)>,
    pub size: [u32; 2],
    pub weathered: bool,
    /// seconds of the slice's life (its clock: the net grows on it), and reduced motion (all of it there at once)
    pub age: f64,
    pub gentle: bool,
    /// the renderer's clock, seconds, and since the frame before
    pub time: f64,
    pub dt: f64,
    /// the slice's view of the camera: centre x, y; half width, half height
    pub cam: [f64; 4],
    /// how much of the weather a journey shows no forest carrying (slice.ts drawJourney): 0 none
    pub journey: f64,
    /// the climate as it is now
    pub now: &'a crate::climate::ClimateNow,
    /// the piano as light
    pub piano: Piano,
}

impl Frame<'_> {
    /// the view's half width over its half height
    pub fn view_aspect(&self) -> f64 {
        self.size[0] as f64 / self.size[1].max(1) as f64
    }

    pub fn aspect(&self) -> [f64; 2] {
        [self.size[0] as f64 / self.size[1].max(1) as f64, 1.0]
    }
}

pub trait Layer: Send {
    /// the web's id for it (layers/*.ts LayerKind.id): what a debug view hides it by
    fn id(&self) -> &'static str;
    /// its uniforms for this frame, uploaded
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame);
    /// what it draws ahead of the scene's pass, in passes of its own (the sky)
    fn prepare(&self, _enc: &mut wgpu::CommandEncoder, _f: &Frame) {}
    /// the anchors it draws at
    fn anchors(&self) -> &'static [Anchor];
    /// its draws at anchor `at` in the scene's pass (at a tree anchor, tree `tree`'s), its depth already set
    fn draw(&self, pass: &mut wgpu::RenderPass, at: Anchor, tree: usize, f: &Frame);
    /// what it keeps falling while a journey shows no forest whole, `f.journey` of it, through the camera as it is
    fn journey(&self, _pass: &mut wgpu::RenderPass, _f: &Frame) {}
    /// the far woods, which the director changes on its way
    fn far(&mut self) -> Option<&mut far::Far> {
        None
    }
    /// a new output size, and the sky's target for it (sky.rs works it out, the far woods fade into it)
    fn resize(&mut self, _device: &wgpu::Device, _size: [u32; 2], _sky: &wgpu::TextureView) {}
    /// its programs and their uniforms, for reporting what nothing set
    fn bindings(&self) -> Vec<(&Program, &Bindings)>;
}

/// another set of a program's uniforms and textures: for a layer drawing it several times in one pass with different
/// ones (a trunk each), since every draw recorded in a pass reads its buffer as it is when the pass runs
pub struct Use {
    pub bind: Bindings,
    pub group: wgpu::BindGroup,
}

/// a program ready to draw: its pipeline, uniforms and textures (None until the textures it reads exist)
pub struct Draw {
    pub program: Program,
    pub pipe: wgpu::RenderPipeline,
    pub bind: Bindings,
    pub group: Option<wgpu::BindGroup>,
}

impl Draw {
    /// `onto`: the output's format, for the draw onto it (post); None for one into the frame's targets
    pub fn new(
        device: &wgpu::Device,
        shaders: &Shaders,
        name: &str,
        onto: Option<wgpu::TextureFormat>,
        buffers: &[Option<wgpu::VertexBufferLayout>],
        blend: Option<wgpu::BlendState>,
        depth: Depth,
    ) -> Result<Draw, String> {
        Draw::with_format(device, shaders, name, onto.unwrap_or(SCENE), onto.is_none(), buffers, blend, depth)
    }

    /// into a target of `format` of its own (`target`: one read again, its rows stored as WebGL stores them)
    #[allow(clippy::too_many_arguments)]
    pub fn with_format(
        device: &wgpu::Device,
        shaders: &Shaders,
        name: &str,
        format: wgpu::TextureFormat,
        target: bool,
        buffers: &[Option<wgpu::VertexBufferLayout>],
        blend: Option<wgpu::BlendState>,
        depth: Depth,
    ) -> Result<Draw, String> {
        let program = shaders.program(device, name, &UNFILTERABLE)?;
        let pipe = shaders.pipeline(device, &program, format, buffers, blend, target, depth.state());
        let bind = program.bindings(device);
        Ok(Draw { program, pipe, bind, group: None })
    }

    /// a layer's draw into the scene, premultiplied as render.ts blends every layer (ONE, ONE_MINUS_SRC_ALPHA), its
    /// textures bound
    pub fn layer(kit: &Kit, name: &str, buffers: &[Option<wgpu::VertexBufferLayout>], textures: &Textures) -> Result<Draw, String> {
        let mut d = Draw::new(kit.device, kit.shaders, name, None, buffers, Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::Test)?;
        d.bind_textures(kit.device, textures);
        Ok(d)
    }

    pub fn bind_textures(&mut self, device: &wgpu::Device, textures: &Textures) {
        self.group = Some(self.program.bind_group(device, &self.bind, textures));
    }

    /// its uniforms: the shared values, then its own; uploaded
    pub fn set(&mut self, shared: &[(&str, Vec<f64>)], own: &[(&str, &[f64])]) {
        for (k, v) in shared {
            self.program.set(&mut self.bind, k, v);
        }
        for (k, v) in own {
            self.program.set(&mut self.bind, k, v);
        }
        self.bind.upload();
    }

    /// its pipeline and textures on `pass`, for draws of its own
    pub fn bind<'p>(&self, pass: &mut wgpu::RenderPass<'p>) {
        pass.set_pipeline(&self.pipe);
        pass.set_bind_group(0, self.group.as_ref().expect("a draw without its textures"), &[]);
    }

    /// another set of its uniforms and textures
    pub fn fork(&self, device: &wgpu::Device, textures: &Textures) -> Use {
        let bind = self.program.bindings(device);
        let group = self.program.bind_group(device, &bind, textures);
        Use { bind, group }
    }

    pub fn set_use(&self, u: &mut Use, shared: &[(&str, Vec<f64>)], own: &[(&str, &[f64])]) {
        for (k, v) in shared.iter().map(|(k, v)| (*k, v.as_slice())).chain(own.iter().copied()) {
            self.program.set(&mut u.bind, k, v);
        }
        u.bind.upload();
    }

    /// the shared values into its own bindings, once a frame, for set_from to copy into each use: a layer with many
    /// uses of one program (the far woods: one per row and trunk picture) gives each the same ~50 values, and setting
    /// them name by name for each was most of its frame
    pub fn share(&mut self, shared: &[(&str, Vec<f64>)]) {
        for (k, v) in shared {
            self.program.set(&mut self.bind, k, v);
        }
    }

    /// a use's uniforms: the shared values as share set them, then `own`; uploaded
    pub fn set_from(&self, u: &mut Use, own: &[(&str, &[f64])]) {
        self.program.copy_set(&mut u.bind, &self.bind);
        for (k, v) in own {
            self.program.set(&mut u.bind, k, v);
        }
        u.bind.upload();
    }

    /// its pipeline and a use's uniforms and textures on `pass`
    pub fn bind_use<'p>(&self, pass: &mut wgpu::RenderPass<'p>, u: &Use) {
        pass.set_pipeline(&self.pipe);
        pass.set_bind_group(0, &u.group, &[]);
    }

    pub fn bindings(&self) -> (&Program, &Bindings) {
        (&self.program, &self.bind)
    }

    /// a full-screen triangle (screen.vert: no buffers)
    pub fn screen(&self, pass: &mut wgpu::RenderPass) {
        self.bind(pass);
        pass.draw(0..3, 0..1);
    }
}

/// a lit program and its WEATHER twin (shaders/index.ts): a frame draws with the twin while the climate brings any
/// weather to the surfaces, as slice.ts does. Both kept up to date, so the frame the weather comes or goes draws with
/// everything set
pub struct Lit(pub [Draw; 2]);

impl Lit {
    pub fn new(kit: &Kit, name: &str, buffers: &[Option<wgpu::VertexBufferLayout>], textures: &Textures) -> Result<Lit, String> {
        Ok(Lit([Draw::layer(kit, name, buffers, textures)?, Draw::layer(kit, &format!("{name}Weather"), buffers, textures)?]))
    }

    pub fn set(&mut self, shared: &[(&str, Vec<f64>)], own: &[(&str, &[f64])]) {
        for d in &mut self.0 {
            d.set(shared, own);
        }
    }

    /// the pair without textures of their own: for a layer that forks a use per draw (a tree's roots, an atlas)
    pub fn bare(kit: &Kit, name: &str, buffers: &[Option<wgpu::VertexBufferLayout>]) -> Result<Lit, String> {
        let make = |n: &str| Draw::new(kit.device, kit.shaders, n, None, buffers, Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::Test);
        Ok(Lit([make(name)?, make(&format!("{name}Weather"))?]))
    }

    /// another set of uniforms and textures, for each of the pair
    pub fn fork(&self, device: &wgpu::Device, textures: &Textures) -> [Use; 2] {
        [self.0[0].fork(device, textures), self.0[1].fork(device, textures)]
    }

    pub fn set_use(&self, u: &mut [Use; 2], shared: &[(&str, Vec<f64>)], own: &[(&str, &[f64])]) {
        for (d, u) in self.0.iter().zip(u.iter_mut()) {
            d.set_use(u, shared, own);
        }
    }

    /// Draw::share for each of the pair
    pub fn share(&mut self, shared: &[(&str, Vec<f64>)]) {
        for d in &mut self.0 {
            d.share(shared);
        }
    }

    /// Draw::set_from for each of the pair
    pub fn set_from(&self, u: &mut [Use; 2], own: &[(&str, &[f64])]) {
        for (d, u) in self.0.iter().zip(u.iter_mut()) {
            d.set_from(u, own);
        }
    }

    /// the frame's program of the pair with its use on `pass`
    pub fn bind_use<'p>(&self, pass: &mut wgpu::RenderPass<'p>, u: &[Use; 2], f: &Frame) {
        let w = f.weathered as usize;
        self.0[w].bind_use(pass, &u[w]);
    }

    pub fn use_bindings<'a>(&'a self, u: &'a [Use; 2]) -> Vec<(&'a Program, &'a Bindings)> {
        self.0.iter().zip(u).map(|(d, u)| (&d.program, &u.bind)).collect()
    }

    pub fn pick(&self, f: &Frame) -> &Draw {
        &self.0[f.weathered as usize]
    }

    pub fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.0.iter().map(Draw::bindings).collect()
    }
}

/// a buffer holding `bytes` (padded to 4, as wgpu copies)
pub fn buffer(device: &wgpu::Device, queue: &wgpu::Queue, label: &str, usage: wgpu::BufferUsages, bytes: &[u8]) -> wgpu::Buffer {
    let size = bytes.len().next_multiple_of(4).max(4);
    let b = device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: size as u64, usage: usage | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let mut padded = bytes.to_vec();
    padded.resize(size, 0);
    queue.write_buffer(&b, 0, &padded);
    b
}
