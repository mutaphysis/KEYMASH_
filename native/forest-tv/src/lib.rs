//! MYCELIUM_ on the Apple TV: the forest (forest::render), its director and its sound (forest-sound) behind a C API
//! the tvOS app calls (app/ForestTV/main.m). The app hands over its view's CAMetalLayer and the bundle's resources
//! (assets, shaders, piano), then calls forest_frame on every display frame; the Siri Remote pans, clicks on, mutes.
//! Everything runs on the main thread: the state is that thread's (the layers and the director aren't Send).
use std::ffi::{c_char, c_void, CStr};
use std::path::PathBuf;
use std::cell::RefCell;
use std::sync::Arc;

use forest::assets::Assets;
use forest::budget::{PixelBudget, LADDER};
use forest::director::{Director, Stage};
use forest::render::{Renderer, PICTURES, VIEW_H, ZOOM};
use forest::world::read_world;
use forest_sound::{Engine, ForestSound};

struct Tv {
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    renderer: Renderer,
    director: Director,
    engine: Engine,
    sound: ForestSound,
    /// the run's clock (s): the host's, a long stall counted short
    clock: f64,
    last: Option<f64>,
    /// frames since `pace` and the time they took (logged every ten seconds)
    frames: u32,
    pace: Option<f64>,
    /// the remote's camera, once a swipe or a press has taken it
    glide: Option<Glide>,
}

/// the remote's camera springs (per second): critically damped, so the camera starts at once and eases out; the
/// pan stiff enough to stay with the thumb (90 % of the way in half a second), a zoom press 90 % there in 0.8 s
const GLIDE_SPRING: f64 = 8.0;
const GLIDE_ZOOM_SPRING: f64 = 5.0;
/// how fast it may pan: the view's short side three times a second
const GLIDE_PAN_MAX: f64 = 3.0;
/// and zoom (its logarithm a second): what one press (× 1.25) reaches at its fastest, so presses on top of it make the
/// zoom go on longer, not faster (one, two, three quickly: at most 0.42, 0.45, 0.45 a second)
const GLIDE_ZOOM_MAX: f64 = 0.45;

/// the remote's camera: a swipe or a press only moves where it is to go (`to`: x, y and the zoom's logarithm); the
/// camera follows on a spring, its speed held under GLIDE_PAN_MAX and GLIDE_ZOOM_MAX. Its speed never jumps: a second
/// press while it zooms sets the zoom further on and it eases on there, without a kick and no faster
struct Glide {
    to: [f64; 3],
    now: [f64; 3],
    vel: [f64; 3],
}

impl Glide {
    fn new(r: &Renderer) -> Self {
        let now = [r.cam[0], r.cam[1], r.zoom.ln()];
        Glide { to: now, now, vel: [0.0; 3] }
    }

    /// where it is to go kept inside the world at the zoom it is to have
    fn keep_in(&mut self, r: &Renderer) {
        let b = Director::bounds(r, self.to[2].exp());
        for i in 0..2 {
            self.to[i] = self.to[i].clamp(b[2 * i], b[2 * i + 1].max(b[2 * i]));
        }
    }

    /// a step of `dt` s toward `to`, the renderer's camera set to it
    fn step(&mut self, r: &mut Renderer, dt: f64) {
        if dt <= 0.0 {
            return;
        }
        let short = r.view_h() * r.aspect().min(1.0);
        let v = &mut self.vel;
        for i in 0..3 {
            let w = if i < 2 { GLIDE_SPRING } else { GLIDE_ZOOM_SPRING };
            v[i] += (w * w * (self.to[i] - self.now[i]) - 2.0 * w * v[i]) * dt;
        }
        let speed = v[0].hypot(v[1]) / (GLIDE_PAN_MAX * short);
        if speed > 1.0 {
            v[0] /= speed;
            v[1] /= speed;
        }
        v[2] = v[2].clamp(-GLIDE_ZOOM_MAX, GLIDE_ZOOM_MAX);
        for i in 0..3 {
            self.now[i] += v[i] * dt;
        }
        // inside the world at the zoom now: an axis held at its edge stops there (its springs too)
        let b = Director::bounds(r, self.now[2].exp());
        for i in 0..2 {
            let v = self.now[i].clamp(b[2 * i], b[2 * i + 1].max(b[2 * i]));
            if v != self.now[i] {
                self.now[i] = v;
                self.vel[i] = 0.0;
            }
        }
        r.cam = [self.now[0], self.now[1]];
        r.zoom = self.now[2].exp();
    }
}

thread_local! {
    static TV: RefCell<Option<Tv>> = const { RefCell::new(None) };
}

/// `f` on the forest, if it runs
fn with<R: Default>(f: impl FnOnce(&mut Tv) -> R) -> R {
    TV.with_borrow_mut(|tv| tv.as_mut().map(f).unwrap_or_default())
}

/// the TV starts a rung under the top of the pixel ladder (1.4 MP): an A12 draws the full 1080p scene late, and the
/// budget only steps down
const START_RUNG: usize = 1;

unsafe fn text_of(p: *const c_char) -> String {
    if p.is_null() {
        String::new()
    } else {
        CStr::from_ptr(p).to_string_lossy().into_owned()
    }
}

fn start(layer: *mut c_void, w: u32, h: u32, scale: f64, after: f64, resources: PathBuf, text: &str) -> Result<Tv, String> {
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = wgpu::Backends::METAL;
    let instance = wgpu::Instance::new(desc);
    // SAFETY: the app keeps its view (and so its layer) for as long as the forest runs
    let surface = unsafe { instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(layer)) }.map_err(|e| e.to_string())?;
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { compatible_surface: Some(&surface), ..Default::default() })).map_err(|e| e.to_string())?;
    eprintln!("forest: {:?}", adapter.get_info().name);
    // the simulator's GPU has fewer inter-stage variables than wgpu's defaults: ask for what it has
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_limits: adapter.limits(), ..Default::default() })).map_err(|e| e.to_string())?;
    let mut config = surface.get_default_config(&adapter, w.max(1), h.max(1)).ok_or("no surface config")?;
    // WebGL's canvas takes the shaders' numbers as they are: no sRGB encoding on the way out
    config.format = config.format.remove_srgb_suffix();
    surface.configure(&device, &config);
    let assets = Assets::load(&resources.join("assets"), &PICTURES)?;
    let text = if text.trim().is_empty() { "summer" } else { text };
    let mut renderer = Renderer::new(&device, &queue, config.format, &resources.join("shaders"), assets, Arc::new(read_world(text)), [w, h])?;
    renderer.dpr = scale;
    renderer.after = after;
    renderer.budget = PixelBudget::new(std::iter::once(f64::INFINITY).chain(LADDER).collect(), START_RUNG);
    let director = Director::new(text, false);
    let engine = Engine::new(None);
    let mut sound = ForestSound::new(&engine, resources.join("piano"));
    sound.start(false);
    eprintln!("forest: {w}×{h} {:?}, \"{text}\"", config.format);
    Ok(Tv { surface, device, queue, config, renderer, director, engine, sound, clock: 0.0, last: None, frames: 0, pace: None, glide: None })
}

/// starts the forest of `text` on `layer` (a CAMetalLayer, `w` × `h` pixels, `scale` pixels a point, each pixel
/// `after` of the screen's once tvOS has scaled it), its resources in the folder `resources`; 1 if it runs
///
/// # Safety
/// `layer` must be a CAMetalLayer that outlives the forest; `resources` and `text` NUL-terminated UTF-8 (text may be
/// null)
#[no_mangle]
pub unsafe extern "C" fn forest_start(layer: *mut c_void, w: u32, h: u32, scale: f64, after: f64, resources: *const c_char, text: *const c_char) -> i32 {
    match start(layer, w, h, scale, after, PathBuf::from(text_of(resources)), &text_of(text)) {
        Ok(tv) => {
            TV.with_borrow_mut(|t| *t = Some(tv));
            1
        }
        Err(e) => {
            eprintln!("forest: {e}");
            0
        }
    }
}

/// a frame at `t` seconds on the host's clock (the display link's)
#[no_mangle]
pub extern "C" fn forest_frame(t: f64) {
    with(|g| frame(g, t))
}

fn frame(g: &mut Tv, t: f64) {
    // a long stall (the app away) is not minutes of weather at once
    let dt = g.last.map_or(0.0, |l| (t - l).clamp(0.0, 0.25));
    g.last = Some(t);
    g.clock += dt;
    let frame = match g.surface.get_current_texture() {
        wgpu::CurrentSurfaceTexture::Success(f) | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
        wgpu::CurrentSurfaceTexture::Occluded => return,
        other => {
            eprintln!("forest: no frame: {other:?}");
            g.surface.configure(&g.device, &g.config);
            return;
        }
    };
    let view = frame.texture.create_view(&Default::default());
    // the remote's camera until a journey takes it (the next slice is the story's again)
    if g.director.travelling() {
        g.glide = None;
    }
    if let Some(glide) = &mut g.glide {
        glide.step(&mut g.renderer, dt);
    }
    g.director.frame(&mut Stage { r: &mut g.renderer, device: &g.device, queue: &g.queue }, dt);
    g.sound.listen(&mut g.renderer, &g.director, dt, g.engine.muted());
    let size = [g.config.width, g.config.height];
    g.renderer.frame(&g.device, &g.queue, &view, size, g.clock);
    g.queue.present(frame);
    g.frames += 1;
    let pace = *g.pace.get_or_insert(t);
    if t - pace >= 10.0 {
        let [sw, sh] = g.renderer.scene_size(size);
        eprintln!("forest: {:.1} ms a frame, scene {sw}×{sh} · {} · slice {}", (t - pace) * 1000.0 / g.frames as f64, g.director.shot(&g.renderer), g.director.slice);
        (g.frames, g.pace) = (0, Some(t));
    }
}

/// the layer's new size (pixels)
#[no_mangle]
pub extern "C" fn forest_resize(w: u32, h: u32) {
    with(|g| {
        g.config.width = w.max(1);
        g.config.height = h.max(1);
        g.surface.configure(&g.device, &g.config);
    })
}

/// the remote takes the camera from the director (until the next slice), from where it is now; false while a journey
/// has it
fn take(g: &mut Tv) -> bool {
    if g.director.travelling() {
        return false;
    }
    g.director.hand(&g.renderer);
    if g.glide.is_none() {
        g.glide = Some(Glide::new(&g.renderer));
    }
    true
}

/// a drag of dx, dy output pixels (as Renderer::pan takes it; the app turns the thumb's the other way, so the camera
/// follows it): where the camera is to go moves by it, and it glides there
#[no_mangle]
pub extern "C" fn forest_pan(dx: f64, dy: f64) {
    with(|g| {
        if !take(g) {
            return;
        }
        let h = g.config.height.max(1) as f64;
        let Some(glide) = g.glide.as_mut() else { return };
        let k = VIEW_H * (-glide.to[2]).exp() / h;
        glide.to[0] -= dx * k;
        glide.to[1] += dy * k;
        glide.keep_in(&g.renderer);
    })
}

/// the zoom it is to have by `f` (> 1: closer), about the middle: it eases there
#[no_mangle]
pub extern "C" fn forest_zoom(f: f64) {
    with(|g| {
        if !take(g) {
            return;
        }
        let Some(glide) = g.glide.as_mut() else { return };
        glide.to[2] = (glide.to[2] + f.ln()).clamp(ZOOM[0].ln(), ZOOM[1].ln());
        glide.keep_in(&g.renderer);
    })
}

/// on to the next slice now
#[no_mangle]
pub extern "C" fn forest_move_on() {
    with(|g| g.director.move_on())
}

/// the sound off or on; whether it is muted now
#[no_mangle]
pub extern "C" fn forest_toggle_mute() -> i32 {
    with(|g| {
        let m = !g.engine.muted();
        g.engine.set_muted(m);
        m as i32
    })
}

/// the app went away (into the background): its frames say nothing about the GPU, and the clock skips the gap
#[no_mangle]
pub extern "C" fn forest_away() {
    with(|g| {
        g.renderer.budget.away();
        g.last = None;
    })
}
