//! The forest's sound with no speakers: `cargo run -r -p forest-sound --example levels -- [seconds] [summer|storm|night|winter]`
//! plays a forest's mood for that long on a context with no output and prints how loud it comes out each second
//! (RMS and peak, dBFS, of what leaves the master chain), and what the piano's light reads. Sound isn't heard in
//! tests: this says whether anything plays, too loud or too soft.
use std::time::{Duration, Instant};

use forest::climate::settled;
use forest::director::Phase;
use forest::mood::Listening;
use forest::world::read_world;
use forest_sound::{Engine, ForestSound};
use web_audio_api::context::BaseAudioContext;
use web_audio_api::node::AudioNode;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let secs: f64 = args.first().and_then(|s| s.parse().ok()).unwrap_or(10.0);
    let text = args.get(1).cloned().unwrap_or_else(|| "summer".into());
    let engine = Engine::new(Some("none"));
    let mut analyser = engine.ctx.create_analyser();
    analyser.set_fft_size(2048);
    engine.master.connect(&analyser);
    let piano = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../src/modes/mycelium/sound/piano");
    let mut sound = ForestSound::new(&engine, piano);
    let world = read_world(&text);
    let now = settled(&world.climate);
    sound.start(false);
    let t0 = Instant::now();
    let mut next = 1.0;
    let mut buf = vec![0.0f32; 2048];
    let (mut sum, mut n, mut peak) = (0.0f64, 0usize, 0.0f32);
    while t0.elapsed().as_secs_f64() < secs {
        let l = Listening { climate: &now, phase: Phase::Growing, shot: "bloom", blooms: &[], cam: [0.0, 300.0], view_w: 1280.0, floor_y: 0.0, christmas: false };
        sound.frame(&l, &text, 0, 0.0);
        let light = sound.light(false);
        analyser.get_float_time_domain_data(&mut buf);
        for &x in &buf {
            sum += (x as f64) * (x as f64);
            peak = peak.max(x.abs());
        }
        n += buf.len();
        let t = t0.elapsed().as_secs_f64();
        if t >= next {
            let db = |x: f64| 20.0 * x.max(1e-9).log10();
            println!("{t:5.1} s  rms {:6.1} dB  peak {:6.1} dB  light {:.2}  audio clock {:.2}", db((sum / n as f64).sqrt()), db(peak as f64), light.beat, engine.ctx.current_time());
            (sum, n, peak) = (0.0, 0, 0.0);
            next += 1.0;
        }
        std::thread::sleep(Duration::from_millis(16));
    }
}
