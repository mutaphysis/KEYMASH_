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
use forest::now::now_text;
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
    /// the text whose forest grows or comes next
    src: String,
    /// the text is the clock's (none was given): it changes as the hour crosses into another part of the day
    follows: bool,
}

/// while the thumb is on the touch surface the camera follows where its swipe says on a stiff spring (a sixth of a
/// second behind a steady swipe: it feels held)
const SWIPE_SPRING: f64 = 12.0;
/// let go, it goes on at the speed it had and friction slows it: its speed falls to a third in this many seconds (a
/// flick glides about this long times its speed)
const COAST: f64 = 0.6;
/// the zoom's spring, a little under critical damping: it settles with a soft overshoot (8 % of a press)
const ZOOM_SPRING: f64 = 4.5;
const ZOOM_DAMPING: f64 = 0.6;
/// the zoom's speed (its logarithm a second): what one press (× 1.25) reaches at its fastest, so presses on top of it
/// make the zoom go on longer, not faster
const ZOOM_MAX: f64 = 0.5;

/// the remote's camera. While the thumb is on the touch surface (`held`) a swipe moves where it is to go and the
/// camera follows on a spring; let go, it coasts on at the speed it had, friction slowing it, until a touch catches
/// it. A zoom press only moves the zoom it is to have (`to`'s third, its logarithm), a spring follows, its speed
/// capped: a second press while it zooms sets the zoom further on and it eases on there, without a kick and no faster.
/// The speed never jumps
struct Glide {
    to: [f64; 3],
    now: [f64; 3],
    vel: [f64; 3],
    held: bool,
}

impl Glide {
    fn new(r: &Renderer) -> Self {
        let now = [r.cam[0], r.cam[1], r.zoom.ln()];
        Glide { to: now, now, vel: [0.0; 3], held: false }
    }

    /// where it is to go kept inside the world at the zoom it is to have
    fn keep_in(&mut self, r: &Renderer) {
        let b = Director::bounds(r, self.to[2].exp());
        for i in 0..2 {
            self.to[i] = self.to[i].clamp(b[2 * i], b[2 * i + 1].max(b[2 * i]));
        }
    }

    /// a step of `dt` s, the renderer's camera set to it
    fn step(&mut self, r: &mut Renderer, dt: f64) {
        if dt <= 0.0 {
            return;
        }
        let v = &mut self.vel;
        if self.held {
            for i in 0..2 {
                v[i] += (SWIPE_SPRING * SWIPE_SPRING * (self.to[i] - self.now[i]) - 2.0 * SWIPE_SPRING * v[i]) * dt;
            }
        } else {
            let k = (-dt / COAST).exp();
            v[0] *= k;
            v[1] *= k;
        }
        v[2] += (ZOOM_SPRING * ZOOM_SPRING * (self.to[2] - self.now[2]) - 2.0 * ZOOM_DAMPING * ZOOM_SPRING * v[2]) * dt;
        v[2] = v[2].clamp(-ZOOM_MAX, ZOOM_MAX);
        for i in 0..3 {
            self.now[i] += v[i] * dt;
        }
        // coasting, where it is to go is where it is: the next touch catches it there
        if !self.held {
            self.to[0] = self.now[0];
            self.to[1] = self.now[1];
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

fn start(layer: *mut c_void, w: u32, h: u32, scale: f64, after: f64, resources: PathBuf, text: String, follows: bool) -> Result<Tv, String> {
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
    let mut renderer = Renderer::new(&device, &queue, config.format, &resources.join("shaders"), assets, Arc::new(read_world(&text)), [w, h])?;
    renderer.dpr = scale;
    renderer.after = after;
    renderer.budget = PixelBudget::new(std::iter::once(f64::INFINITY).chain(LADDER).collect(), START_RUNG);
    let director = Director::new(&text, false);
    let engine = Engine::new(None);
    let mut sound = ForestSound::new(&engine, resources.join("piano"));
    sound.start(false);
    eprintln!("forest: {w}×{h} {:?}, \"{text}\"", config.format);
    Ok(Tv { surface, device, queue, config, renderer, director, engine, sound, clock: 0.0, last: None, frames: 0, pace: None, glide: None, src: text, follows })
}

/// starts the forest of `text` on `layer` (a CAMetalLayer, `w` × `h` pixels, `scale` pixels a point, each pixel
/// `after` of the screen's once tvOS has scaled it), its resources in the folder `resources`; 1 if it runs. Without a
/// text it is the clock's: the words for `hour` (0–23) on `day` of `month` (1–12), local time (forest_clock keeps it so)
///
/// # Safety
/// `layer` must be a CAMetalLayer that outlives the forest; `resources` and `text` NUL-terminated UTF-8 (text may be
/// null)
#[no_mangle]
pub unsafe extern "C" fn forest_start(
    layer: *mut c_void,
    w: u32,
    h: u32,
    scale: f64,
    after: f64,
    resources: *const c_char,
    text: *const c_char,
    hour: u32,
    month: u32,
    day: u32,
) -> i32 {
    let given = text_of(text);
    let follows = given.trim().is_empty();
    let text = if follows { now_text(hour, month, day) } else { given };
    match start(layer, w, h, scale, after, PathBuf::from(text_of(resources)), text, follows) {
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
        glide.held = true;
        let k = VIEW_H * (-glide.to[2]).exp() / h;
        glide.to[0] -= dx * k;
        glide.to[1] += dy * k;
        glide.keep_in(&g.renderer);
    })
}

/// the thumb came onto the remote's touch surface (1: it catches the camera where it is, a swipe after moves it) or
/// left it (0: the camera coasts on)
#[no_mangle]
pub extern "C" fn forest_hold(on: i32) {
    with(|g| {
        if !take(g) {
            return;
        }
        let Some(glide) = g.glide.as_mut() else { return };
        glide.held = on != 0;
        glide.to[0] = glide.now[0];
        glide.to[1] = glide.now[1];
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

/// the local time now (`hour` 0–23, `day` of `month` 1–12), asked every minute and on coming back: if the text is the
/// clock's and its words changed, the new words' forest comes next, a journey away as an edit's
#[no_mangle]
pub extern "C" fn forest_clock(hour: u32, month: u32, day: u32) {
    with(|g| {
        if !g.follows {
            return;
        }
        let now = now_text(hour, month, day);
        if now != g.src {
            eprintln!("forest: the clock's text is \"{now}\" now");
            g.director.edit(&now);
            g.src = now;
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
