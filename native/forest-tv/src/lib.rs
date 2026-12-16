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
use forest::render::{Renderer, PICTURES};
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
    Ok(Tv { surface, device, queue, config, renderer, director, engine, sound, clock: 0.0, last: None, frames: 0, pace: None })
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

/// the remote moved the camera by dx, dy pixels (the world follows): the camera is the hand's until the next slice
#[no_mangle]
pub extern "C" fn forest_pan(dx: f64, dy: f64) {
    with(|g| {
        if !g.director.travelling() {
            g.renderer.pan(dx, dy);
            g.director.hand(&g.renderer);
        }
    })
}

/// zooms by `f` (> 1: closer) about the middle
#[no_mangle]
pub extern "C" fn forest_zoom(f: f64) {
    with(|g| {
        if !g.director.travelling() {
            let (w, h) = (g.config.width as f64 / 2.0, g.config.height as f64 / 2.0);
            g.renderer.zoom_at(f, w, h);
            g.director.hand(&g.renderer);
        }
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
