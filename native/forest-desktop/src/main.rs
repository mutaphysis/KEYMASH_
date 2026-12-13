//! The forest in a desktop window, for quick runs: `cargo run -p forest-desktop -- [text]` (from native/, after
//! `cargo run -p shaders`). Drag with the mouse or the arrow keys to pan, the wheel (about the cursor) or + and - to zoom; . and , move the day an hour, y the year a season; the
//! climate runs on as on the web (a day in five minutes, spells of weather). `--shade map.png` beside `--shot` writes
//! the canopy's shade map too; `--bench n` draws n frames at 1920×1080 first and says how long each took (red: sky light left, green: what shows; its rows bottom-up, as WebGL's).
//! The director moves the camera along the slice's story and on to the next slice; a drag or the wheel takes the camera
//! (the hand's until the next slice), Space moves on at once. The forest's sound plays (m mutes it): the piano (the
//! Salamander Grand Piano, CC-BY 3.0, src/modes/mycelium/sound/piano/CREDITS.md), the wind, the rain, the crickets;
//! `--mute` starts it muted.
//! `--shot out.png [text]` draws one frame
//! headless (1280 × 720) into a PNG and exits: for checking a change without a window; `--cam x,y,halfW,halfH` sets its
//! camera (the web's uCam, to compare with a frame of the web), `--at seconds` steps the climate that long first, `--age seconds` how long the slice has grown (the net); `--hide a,b` leaves layers out by
//! their web ids, `--only a,b` draws only those (the canopy always draws); `--play seconds` lets the director run that
//! long first, at 60 frames a second (journeys included), `--move-on` asking it to move on at once.
use std::path::PathBuf;
use std::sync::Arc;

use std::time::Instant;

use forest::assets::Assets;
use forest::climate::{pass_year, set_clock, step_climate, CLIMATE_RATES, RATES};
use forest::director::{Director, Stage};
use forest::render::{Renderer, PICTURES, VIEW_H};
use forest::world::read_world;
use forest_sound::{Engine, ForestSound};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, KeyEvent, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::{Key, NamedKey};
use winit::window::{Window, WindowId};

struct Gpu {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    renderer: Renderer,
    director: Director,
    /// the sound: its engine (the output) and the forest's voices
    engine: Engine,
    sound: ForestSound,
    last: Instant,
    /// the run's clock: seconds, a long stall counted short
    clock: f64,
    /// where the cursor is, in physical pixels; whether a drag pans
    cursor: (f64, f64),
    dragging: bool,
    /// frames since `pace`, and the time they took (printed every two seconds)
    frames: u32,
    pace: Instant,
}

struct App {
    text: String,
    /// start with the sound muted (m turns it on)
    mute: bool,
    root: PathBuf,
    gpu: Option<Gpu>,
}

/// a renderer for `text`'s first slice of forest, its climate settled, drawing at `size`
fn begin(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat, root: &std::path::Path, text: &str, size: [u32; 2]) -> Result<Renderer, String> {
    let assets = Assets::load(&root.join("../src/modes/mycelium/assets"), &PICTURES)?;
    Renderer::new(device, queue, format, &root.join("target/shaders"), assets, Arc::new(read_world(text)), size)
}

impl App {
    fn start(&self, event_loop: &ActiveEventLoop) -> Result<Gpu, String> {
        let window = Arc::new(
            event_loop
                .create_window(Window::default_attributes().with_title(format!("MYCELIUM_ · {}", self.text)).with_inner_size(winit::dpi::LogicalSize::new(1280, 720)))
                .map_err(|e| e.to_string())?,
        );
        let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
        desc.backends = wgpu::Backends::METAL;
        let instance = wgpu::Instance::new(desc);
        let surface = instance.create_surface(window.clone()).map_err(|e| e.to_string())?;
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { compatible_surface: Some(&surface), ..Default::default() }))
            .map_err(|e| e.to_string())?;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_limits: adapter.limits(), ..Default::default() }))
            .map_err(|e| e.to_string())?;
        let size = window.inner_size();
        let mut config = surface.get_default_config(&adapter, size.width.max(1), size.height.max(1)).ok_or("no surface config")?;
        // WebGL's canvas takes the shaders' numbers as they are: no sRGB encoding on the way out
        config.format = config.format.remove_srgb_suffix();
        surface.configure(&device, &config);

        let mut renderer = begin(&device, &queue, config.format, &self.root, &self.text, [size.width.max(1), size.height.max(1)])?;
        renderer.frame(&device, &queue, &device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: config.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        }).create_view(&Default::default()), [1, 1], 0.0);
        renderer.report_unset();
        renderer.dpr = window.scale_factor();
        let director = Director::new(&self.text, false);
        let mut engine = Engine::new(None);
        if self.mute {
            engine.set_muted(true);
        }
        let mut sound = ForestSound::new(&engine, self.root.join("../src/modes/mycelium/sound/piano"));
        sound.start(false);
        Ok(Gpu { window, surface, device, queue, config, renderer, director, engine, sound, last: Instant::now(), clock: 0.0, cursor: (0.0, 0.0), dragging: false, frames: 0, pace: Instant::now() })
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.gpu.is_some() {
            return;
        }
        match self.start(event_loop) {
            Ok(g) => {
                g.window.request_redraw();
                self.gpu = Some(g);
            }
            Err(e) => {
                eprintln!("forest: {e}");
                event_loop.exit();
            }
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
        let Some(g) = self.gpu.as_mut() else { return };
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(size) => {
                g.config.width = size.width.max(1);
                g.config.height = size.height.max(1);
                g.surface.configure(&g.device, &g.config);
                g.window.request_redraw();
            }
            WindowEvent::Occluded(false) => g.window.request_redraw(),
            // hidden: its frames (if any come) say nothing about the GPU
            WindowEvent::Occluded(true) => g.renderer.budget.away(),
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => g.renderer.dpr = scale_factor,
            WindowEvent::MouseInput { state, button: MouseButton::Left, .. } => g.dragging = state == ElementState::Pressed,
            WindowEvent::CursorMoved { position, .. } => {
                let (dx, dy) = (position.x - g.cursor.0, position.y - g.cursor.1);
                g.cursor = (position.x, position.y);
                if g.dragging && !g.director.travelling() {
                    // the world under the cursor stays under it
                    g.renderer.pan(dx, dy);
                    g.director.hand(&g.renderer);
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let steps = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y as f64,
                    MouseScrollDelta::PixelDelta(p) => p.y / 50.0,
                };
                // about the cursor: the world point under it stays there
                if !g.director.travelling() {
                    g.renderer.zoom_at(1.15f64.powf(steps), g.cursor.0, g.cursor.1);
                    g.director.hand(&g.renderer);
                }
            }
            WindowEvent::KeyboardInput { event: KeyEvent { logical_key, state: ElementState::Pressed, .. }, .. } => {
                let r = &mut g.renderer;
                let day = r.now.c.day;
                // a tenth of the view's height a press
                let step = g.config.height as f64 * 0.1;
                let (w, h) = (g.config.width as f64 / 2.0, g.config.height as f64 / 2.0);
                let mut hand = true;
                match logical_key.as_ref() {
                    Key::Named(NamedKey::ArrowLeft) => r.pan(step, 0.0),
                    Key::Named(NamedKey::ArrowRight) => r.pan(-step, 0.0),
                    Key::Named(NamedKey::ArrowUp) => r.pan(0.0, step),
                    Key::Named(NamedKey::ArrowDown) => r.pan(0.0, -step),
                    Key::Character("+") | Key::Character("=") => r.zoom_at(1.25, w, h),
                    Key::Character("-") => r.zoom_at(0.8, w, h),
                    other => {
                        hand = false;
                        match other {
                            Key::Character(".") => set_clock(&mut r.now, Some(day + 1.0 / 24.0), None),
                            Key::Character(",") => set_clock(&mut r.now, Some(day - 1.0 / 24.0), None),
                            Key::Character("y") => pass_year(&mut r.now, 1.0),
                            Key::Named(NamedKey::Space) => g.director.move_on(),
                            Key::Character("m") => {
                                let m = !g.engine.muted();
                                g.engine.set_muted(m);
                            }
                            Key::Named(NamedKey::Escape) => event_loop.exit(),
                            _ => {}
                        }
                    }
                }
                if hand && !g.director.travelling() {
                    g.director.hand(&g.renderer);
                }
            }
            WindowEvent::RedrawRequested => {
                let frame = match g.surface.get_current_texture() {
                    wgpu::CurrentSurfaceTexture::Success(f) | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
                    // hidden: nothing to draw until it shows again (Occluded(false) asks for a frame)
                    wgpu::CurrentSurfaceTexture::Occluded => return,
                    other => {
                        eprintln!("forest: no frame: {other:?}");
                        g.surface.configure(&g.device, &g.config);
                        return;
                    }
                };
                let view = frame.texture.create_view(&Default::default());
                // a long stall (the window dragged, the machine asleep) is not five minutes of weather at once
                let dt = g.last.elapsed().as_secs_f64().min(0.25);
                g.last = Instant::now();
                g.clock += dt;
                let size = [g.config.width, g.config.height];
                g.director.frame(&mut Stage { r: &mut g.renderer, device: &g.device, queue: &g.queue }, dt);
                g.sound.listen(&mut g.renderer, &g.director, dt, g.engine.muted());
                g.renderer.frame(&g.device, &g.queue, &view, size, g.clock);
                g.queue.present(frame);
                g.frames += 1;
                let span = g.pace.elapsed().as_secs_f64();
                if span >= 2.0 {
                    let [sw, sh] = g.renderer.scene_size(size);
                    eprintln!("{}×{} (scene {sw}×{sh}): {:.1} ms a frame · {} · slice {}", size[0], size[1], span * 1000.0 / g.frames as f64, g.director.shot(&g.renderer), g.director.slice);
                    (g.frames, g.pace) = (0, Instant::now());
                }
                g.window.request_redraw();
            }
            _ => {}
        }
    }
}

/// one frame of `text` into a PNG, no window
/// a texture's texels, `bytes` each, read back (rows padded as copies need them, then unpadded)
fn read_back(device: &wgpu::Device, queue: &wgpu::Queue, t: &wgpu::Texture, bytes: u32) -> Result<Vec<u8>, String> {
    let (w, h) = (t.width(), t.height());
    let row = (w * bytes).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: (row * h) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&Default::default());
    enc.copy_texture_to_buffer(
        t.as_image_copy(),
        wgpu::TexelCopyBufferInfo { buffer: &buf, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(h) } },
        wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
    );
    queue.submit([enc.finish()]);
    buf.slice(..).map_async(wgpu::MapMode::Read, |_| {});
    device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
    let data = buf.slice(..).get_mapped_range().map_err(|e| format!("{e:?}"))?.to_vec();
    Ok(data.chunks(row as usize).flat_map(|r| r[..(w * bytes) as usize].to_vec()).collect())
}

/// what a shot is asked for (the flags)
struct Shot {
    cam: Option<[f64; 4]>,
    at: f64,
    age: f64,
    bench: u32,
    shade: Option<String>,
    /// layers left out by id, or only these drawn
    hide: Vec<String>,
    only: Option<Vec<String>>,
    /// seconds the director runs first, and whether it moves on at once
    play: f64,
    move_on: bool,
}

fn shot(root: &std::path::Path, text: &str, out: &str, o: &Shot) -> Result<(), String> {
    let (shade, cam, at, age, bench) = (o.shade.as_deref(), o.cam, o.at, o.age, o.bench);
    // a bench draws as large as a TV's frame (before its pixel budget)
    let (w, h) = if bench > 0 { (1920u32, 1080u32) } else { (1280u32, 720u32) };
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = wgpu::Backends::METAL;
    let instance = wgpu::Instance::new(desc);
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).map_err(|e| e.to_string())?;
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_limits: adapter.limits(), ..Default::default() }))
        .map_err(|e| e.to_string())?;
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let mut r = begin(&device, &queue, format, root, text, [w, h])?;
    // the web's frames are 1/60 s apart: stepping by them keeps the spells of weather where the web's fall
    let goal = r.current_slice().unwrap().world.climate;
    for _ in 0..(at * 60.0).round() as u64 {
        step_climate(&mut r.now, &goal, 1.0 / 60.0, false, &CLIMATE_RATES, None);
    }
    r.current_mut().unwrap().age = age;
    r.hidden = r.layer_ids().into_iter().filter(|id| o.hide.iter().any(|h| h == id) || o.only.as_ref().is_some_and(|k| !k.iter().any(|h| h == id))).map(String::from).collect();
    if let Some(c) = cam {
        r.cam = [c[0], c[1]];
        r.zoom = VIEW_H / (2.0 * c[3]);
    }
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("shot"),
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = target.create_view(&Default::default());
    let mut time = at;
    if o.play > 0.0 {
        // the director's own run, frame by frame, the climate going on as on the web
        let mut d = Director::new(text, false);
        r.wait = true;
        let t = std::time::Instant::now();
        for _ in 0..(o.play * 60.0).round() as u64 {
            if o.move_on && !d.travelling() && d.slice == 0 {
                d.move_on();
            }
            d.frame(&mut Stage { r: &mut r, device: &device, queue: &queue }, 1.0 / 60.0);
            r.frame(&device, &queue, &view, [w, h], time);
            time += 1.0 / 60.0;
        }
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
        eprintln!("played {:.0} s in {:.1} s: {} · slice {}", o.play, t.elapsed().as_secs_f64(), d.shot(&r), d.slice);
    }
    // the shot itself in the climate as it stands
    r.rates = RATES;
    if bench > 0 {
        // the frames one after another, each waited for: the GPU's time per frame, not how many fit in flight
        r.frame(&device, &queue, &view, [w, h], time);
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
        let t = std::time::Instant::now();
        for i in 0..bench {
            r.frame(&device, &queue, &view, [w, h], time + (i + 1) as f64 / 60.0);
            device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
        }
        eprintln!("{bench} frames at {w}×{h}: {:.2} ms each", t.elapsed().as_secs_f64() * 1000.0 / bench as f64);
    }
    let t0 = std::time::Instant::now();
    r.frame(&device, &queue, &view, [w, h], time + if bench > 0 { (bench + 1) as f64 / 60.0 } else { 0.0 });
    r.report_unset();
    let buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: (w * h * 4) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&Default::default());
    enc.copy_texture_to_buffer(
        target.as_image_copy(),
        wgpu::TexelCopyBufferInfo { buffer: &buf, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: Some(h) } },
        wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
    );
    queue.submit([enc.finish()]);
    buf.slice(..).map_async(wgpu::MapMode::Read, |_| {});
    device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
    eprintln!("frame drawn and read back in {:.1} ms", t0.elapsed().as_secs_f64() * 1000.0);
    let pixels = buf.slice(..).get_mapped_range().map_err(|e| format!("{e:?}"))?.to_vec();
    image::RgbaImage::from_raw(w, h, pixels).ok_or("readback size")?.save(out).map_err(|e| e.to_string())?;
    if let Some(path) = shade {
        let m = r.shade_map();
        let rg = read_back(&device, &queue, m, 2)?;
        let rgb: Vec<u8> = rg.chunks(2).flat_map(|p| [p[0], p[1], 0]).collect();
        // flipped to stand upright: the map keeps WebGL's bottom-up rows
        let img = image::RgbImage::from_raw(m.width(), m.height(), rgb).ok_or("shade map size")?;
        image::imageops::flip_vertical(&img).save(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// the value after flag `name`, taken out of `args`
fn flag(args: &mut Vec<String>, name: &str) -> Option<String> {
    let i = args.iter().position(|a| a == name)?;
    let v = args.get(i + 1).cloned();
    args.drain(i..(i + 2).min(args.len()));
    v
}

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let list = |v: Option<String>| v.map(|s| s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect::<Vec<_>>());
    let opts = Shot {
        cam: flag(&mut args, "--cam").and_then(|s| <[f64; 4]>::try_from(s.split(',').filter_map(|x| x.trim().parse().ok()).collect::<Vec<f64>>().as_slice()).ok()),
        at: flag(&mut args, "--at").and_then(|s| s.parse().ok()).unwrap_or(0.0),
        age: flag(&mut args, "--age").and_then(|s| s.parse().ok()).unwrap_or(0.0),
        bench: flag(&mut args, "--bench").map(|s| s.parse().unwrap_or(60)).unwrap_or(0),
        shade: flag(&mut args, "--shade"),
        hide: list(flag(&mut args, "--hide")).unwrap_or_default(),
        only: list(flag(&mut args, "--only")),
        play: flag(&mut args, "--play").and_then(|s| s.parse().ok()).unwrap_or(0.0),
        move_on: args.iter().position(|a| a == "--move-on").map(|i| args.remove(i)).is_some(),
    };
    if let Some(out) = flag(&mut args, "--shot") {
        let text = if args.is_empty() { "summer".to_string() } else { args.join(" ") };
        if let Err(e) = shot(&root, &text, &out, &opts) {
            eprintln!("forest: {e}");
            std::process::exit(1);
        }
        return;
    }
    let mute = args.iter().position(|a| a == "--mute").map(|i| args.remove(i)).is_some();
    let text = args.join(" ");
    let text = if text.is_empty() { "summer".to_string() } else { text };
    let event_loop = EventLoop::new().expect("event loop");
    let mut app = App { text, mute, root, gpu: None };
    event_loop.run_app(&mut app).expect("run");
}
