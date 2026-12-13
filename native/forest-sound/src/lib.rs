//! MYCELIUM_'s sound (src/modes/mycelium/sound/sound.ts) on web-audio-api-rs: the piano (music), the wind, the rain
//! and the crickets (voices), set once a frame from what the forest is (forest::mood). One bus for all of it into the
//! engine's master chain (src/engine/audio.ts: a compressor, a limiter, a soft clipper); what is above ground is heard
//! two ways, open and through the earth (dull), crossfaded as the camera goes into the soil; snow takes the highs of
//! everything. The piano is the Salamander Grand Piano (CC-BY 3.0, Alexander Holm): its credit is in
//! src/modes/mycelium/sound/piano/CREDITS.md and must ship with it.
pub mod music;
pub mod sampler;
pub mod textures;
pub mod voices;

use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;

use forest::director::Director;
use forest::lexicon::{read_words, Effect};
use forest::mood::{mood_of, Bloom, Listening};
use forest::render::Renderer;
use forest::undergrowth::life_starts;
use forest::rng::hash;
use web_audio_api::context::{AudioContext, AudioContextOptions, BaseAudioContext};
use web_audio_api::node::{AudioNode, BiquadFilterNode, BiquadFilterType, DynamicsCompressorNode, GainNode, OverSampleType, WaveShaperNode};

use music::Music;
use sampler::{load_piano, SampleSet};
use voices::{CricketVoice, RainVoice, WindVoice};

/// the music's and the wind's level at full mood (the piano 15% under the lab's volume)
const MUSIC: f64 = 0.68;
const NATURE: f64 = 0.8;
/// what is above ground heard through the earth: two gentle lowpasses (Hz), and its level; a crossfade to it, not one
/// lowpass swept down (a filter swept over the rain's noise whooshes like a synth)
const OPEN: f64 = 18000.0;
const BURIED: [f64; 2] = [600.0, 350.0];
const BURIED_LEVEL: f64 = 0.4;
/// seconds: how quickly the open sound comes in as the camera comes up, and goes as it goes down
const SURFACE: f64 = 1.2;
const SINK: f64 = 0.4;
/// snow's lowpass on everything at its fullest (Hz)
const SNOWED: f64 = 4000.0;
/// seconds: how quickly the sound follows the mood
const FOLLOW: f64 = 0.8;
/// a mushroom's answer is scheduled this far ahead (s), and comes at most once in this many
const ANSWER_AHEAD: f64 = 1.2;
const ANSWER_GAP: f64 = 4.0;
/// the mushrooms the sound hears: coming up within this many seconds either way of now, this far (view units) past
/// the view's edges
const BLOOM_SPAN: [f64; 2] = [-3.0, 3.5];
const BLOOM_MARGIN: f64 = 80.0;

/// the engine: the context and the master chain every sound goes out through
pub struct Engine {
    pub ctx: Arc<AudioContext>,
    pub master: GainNode,
    _chain: (DynamicsCompressorNode, DynamicsCompressorNode, WaveShaperNode),
    muted: bool,
}

impl Engine {
    /// a context on the default output (`sink`: "none" for none, as in tests)
    pub fn new(sink: Option<&str>) -> Engine {
        let ctx = Arc::new(AudioContext::new(AudioContextOptions { sink_id: sink.unwrap_or_default().into(), ..Default::default() }));
        let master = ctx.create_gain();
        master.gain().set_value(0.6);
        let comp = ctx.create_dynamics_compressor();
        comp.threshold().set_value(-16.0);
        comp.ratio().set_value(4.0);
        comp.attack().set_value(0.005);
        comp.release().set_value(0.2);
        let lim = ctx.create_dynamics_compressor();
        lim.threshold().set_value(-2.0);
        lim.ratio().set_value(20.0);
        lim.attack().set_value(0.001);
        lim.release().set_value(0.1);
        // a soft clipper last: nothing can make it crackle; odd length, so input 0 lands on the centre sample
        let mut clip = ctx.create_wave_shaper();
        clip.set_curve((0..2049).map(|i| ((i as f64 / 1024.0 - 1.0) * 1.6).tanh() / 1.6f64.tanh() * 0.96).map(|x| x as f32).collect());
        clip.set_oversample(OverSampleType::X2);
        master.connect(&comp).connect(&lim).connect(&clip).connect(&ctx.destination());
        Engine { ctx, master, _chain: (comp, lim, clip), muted: false }
    }

    pub fn muted(&self) -> bool {
        self.muted
    }

    /// everything quiet (or back), eased
    pub fn set_muted(&mut self, m: bool) {
        self.muted = m;
        self.master.gain().set_target_at_time(if m { 0.0 } else { 0.6 }, self.ctx.current_time(), 0.05);
    }
}

/// the piano as light, as it is heard now (layer.ts PianoLight): its notes' swell, all and per band, a chord's accent
#[derive(Clone, Copy, Debug, Default)]
pub struct PianoLight {
    pub beat: f64,
    pub bands: [f64; 3],
    pub accent: f64,
}

struct Chain {
    bus: GainNode,
    hush: BiquadFilterNode,
    open: GainNode,
    buried: GainNode,
    nature: GainNode,
    _earth: Vec<BiquadFilterNode>,
    music: Music,
    wind: Option<WindVoice>,
    rain: Option<RainVoice>,
    crickets: Option<CricketVoice>,
}

pub struct ForestSound {
    ctx: Arc<AudioContext>,
    c: Chain,
    running: bool,
    piano: PathBuf,
    loading: Option<Receiver<Result<SampleSet, String>>>,
    /// the mushrooms' lives answered, the piece they were answered in, when the last was
    answered: std::collections::HashSet<String>,
    answered_in: u32,
    last_answer: f64,
    /// when the light last read the notes (heard time; none while it didn't)
    lit: Option<f64>,
    /// voices of a stopped forest, ended once the bus has faded (audio time)
    fading: Vec<(f64, Voices)>,
    /// whether the text playing names Christmas (read once per text: the carols)
    christmas: (String, bool),
}

/// the made voices, ended together
type Voices = (Option<WindVoice>, Option<RainVoice>, Option<CricketVoice>);

fn end(v: &mut Voices) {
    if let Some(w) = &mut v.0 {
        w.stop();
    }
    if let Some(r) = &mut v.1 {
        r.stop();
    }
    if let Some(k) = &mut v.2 {
        k.stop();
    }
}

impl ForestSound {
    /// the forest's sound into `engine`, its piano from `piano` (the folder with piano.json)
    pub fn new(engine: &Engine, piano: PathBuf) -> ForestSound {
        let ctx = engine.ctx.clone();
        let c = &*ctx;
        let bus = c.create_gain();
        bus.gain().set_value(0.0);
        bus.connect(&engine.master);
        let mut hush = c.create_biquad_filter();
        hush.set_type(BiquadFilterType::Lowpass);
        hush.frequency().set_value(OPEN as f32);
        hush.connect(&bus);
        let nature = c.create_gain();
        nature.gain().set_value(NATURE as f32);
        let open = c.create_gain();
        nature.connect(&open).connect(&hush);
        let buried = c.create_gain();
        buried.gain().set_value(0.0);
        let earth: Vec<BiquadFilterNode> = BURIED
            .iter()
            .map(|&f| {
                let mut lp = c.create_biquad_filter();
                lp.set_type(BiquadFilterType::Lowpass);
                lp.frequency().set_value(f as f32);
                lp.q().set_value(0.5);
                lp
            })
            .collect();
        nature.connect(&earth[0]).connect(&earth[1]).connect(&buried).connect(&hush);
        let music = Music::new(ctx.clone(), &hush);
        let c = Chain { bus, hush, open, buried, nature, _earth: earth, music, wind: None, rain: None, crickets: None };
        ForestSound { ctx, c, running: false, piano, loading: None, answered: Default::default(), answered_in: 0, last_answer: f64::NEG_INFINITY, lit: None, fading: vec![], christmas: (String::new(), false) }
    }

    /// the forest runs: the bus up, the wind blowing, the piano in once it is decoded (on a thread of its own)
    pub fn start(&mut self, muted: bool) {
        self.running = true;
        let t = self.ctx.current_time();
        let c = &mut self.c;
        c.bus.gain().cancel_scheduled_values(t);
        c.bus.gain().set_target_at_time(if muted { 0.0 } else { 1.0 }, t, 0.6);
        let ctx = &self.ctx;
        c.wind.get_or_insert_with(|| WindVoice::new(ctx.clone(), &c.nature));
        c.rain.get_or_insert_with(|| RainVoice::new(ctx.clone(), &c.nature));
        c.crickets.get_or_insert_with(|| CricketVoice::new(ctx.clone(), &c.nature));
        if !c.music.ready() && self.loading.is_none() {
            let (tx, rx) = channel();
            let dir = self.piano.clone();
            std::thread::spawn(move || {
                let _ = tx.send(load_piano(&dir));
            });
            self.loading = Some(rx);
        }
    }

    /// once a frame: the voices eased toward what the forest is now. `src` and `slice`: the piece (a piece per slice
    /// of a text); `lands_in`: seconds until a journey lands (its bridge fills them)
    pub fn frame(&mut self, l: &Listening, src: &str, slice: u32, lands_in: f64) {
        if let Some(rx) = &self.loading {
            if let Ok(set) = rx.try_recv() {
                self.loading = None;
                match set {
                    Ok(set) => self.c.music.use_set(Arc::new(set)),
                    // no piano: the forest plays without one
                    Err(e) => eprintln!("forest-sound: the piano: {e}"),
                }
            }
        }
        let now = self.ctx.current_time();
        for (_, v) in self.fading.iter_mut().filter(|f| f.0 <= now) {
            end(v);
        }
        self.fading.retain(|f| f.0 > now);
        if !self.running {
            return;
        }
        let m = mood_of(l);
        let t = self.ctx.current_time();
        let seed = hash(&format!("{slice}\u{0}{src}"));
        let c = &mut self.c;
        c.music.play(seed, m.style, m.night, lands_in);
        self.answer(l, seed);
        let c = &mut self.c;
        c.music.tick();
        c.music.level.gain().set_target_at_time((MUSIC * m.music) as f32, t, FOLLOW);
        if let Some(w) = &mut c.wind {
            w.set(&m.wind);
        }
        if let Some(r) = &mut c.rain {
            r.set(&m.rain);
        }
        if let Some(k) = &mut c.crickets {
            k.set(&m.crickets);
        }
        // the open sound only near the surface: eased, so its highs come in over the last stretch up
        let u = 1.0 - m.muffle;
        let open = u * u * u;
        let level = (open * std::f64::consts::PI / 2.0).sin();
        let tau = if level as f32 > c.open.gain().value() { SURFACE } else { SINK };
        c.open.gain().set_target_at_time(level as f32, t, tau);
        c.buried.gain().set_target_at_time((BURIED_LEVEL * (open * std::f64::consts::PI / 2.0).cos()) as f32, t, tau);
        c.nature.gain().set_target_at_time((NATURE * m.nature) as f32, t, FOLLOW / 2.0);
        c.hush.frequency().set_target_at_time((OPEN * (SNOWED / OPEN).powf(m.hush)) as f32, t, FOLLOW * 2.0);
    }

    /// once a frame, after the director (player.ts listen): the sound hears what the forest is now (its climate, the
    /// director's story, where the camera is), and the forest sees what it hears (the piano's light into the renderer)
    pub fn listen(&mut self, r: &mut Renderer, d: &Director, dt: f64, muted: bool) {
        let Some(cur) = r.current_slice() else { return };
        if self.christmas.0 != d.src {
            self.christmas = (d.src.clone(), read_words(&d.src).has(Effect::Christmas));
        }
        // the mushrooms coming up in view around now (none with reduced motion: they stand grown)
        let [x, y, hw, _] = r.view();
        let mut blooms = vec![];
        if !r.gentle {
            let age = cur.age;
            for (i, m) in cur.world.shrooms.iter().enumerate() {
                for (n, t, mx) in life_starts(m, age + BLOOM_SPAN[0], age + BLOOM_SPAN[1]) {
                    if (mx - x).abs() < hw + BLOOM_MARGIN {
                        blooms.push(Bloom { id: format!("{i}:{n}"), at: t - age });
                    }
                }
            }
        }
        let shot = d.shot(r);
        let l = Listening {
            climate: &r.now,
            phase: d.phase,
            shot: &shot,
            blooms: &blooms,
            cam: [x, y],
            view_w: 2.0 * hw,
            floor_y: cur.world.terrain.height_at(x),
            christmas: self.christmas.1,
        };
        self.frame(&l, &d.src, d.slice, d.lands_in());
        let light = self.light(muted);
        r.piano.hear(light.beat, light.bands, light.accent, self.bead_rate(), dt);
    }

    /// a mushroom coming up in view: the piano answers as it does, scheduled to be heard then; each life once, at
    /// most one every ANSWER_GAP seconds
    fn answer(&mut self, l: &Listening, seed: u32) {
        if self.answered_in != seed {
            self.answered.clear();
            self.answered_in = seed;
        }
        let now = self.heard();
        for b in l.blooms {
            if b.at <= 0.0 || b.at > ANSWER_AHEAD || self.answered.contains(&b.id) {
                continue;
            }
            self.answered.insert(b.id.clone());
            let at = now + b.at;
            if at - self.last_answer < ANSWER_GAP {
                continue;
            }
            self.last_answer = at;
            self.c.music.answer(at);
        }
    }

    /// the audio clock's time at the speakers now: the context's, less what is still on its way out
    pub fn heard(&self) -> f64 {
        let ctx = &self.ctx;
        (ctx.current_time() - ctx.output_latency().max(ctx.base_latency())).max(0.0)
    }

    /// the piano as light, as it is heard now (zero while stopped or muted)
    pub fn light(&mut self, muted: bool) -> PianoLight {
        if !self.running || muted {
            self.lit = None;
            return PianoLight::default();
        }
        let now = self.heard();
        let mut b = [0.0; 4];
        self.c.music.swell(now, &mut b);
        let k = (self.c.music.level.gain().value() as f64 / MUSIC).min(1.0);
        // a chord struck since the last frame; the first frame after a pause takes none of what went before
        let accent = self.lit.map_or(0.0, |lit| self.c.music.accent(lit, now) * k);
        self.lit = Some(now);
        PianoLight { beat: b[3] * k, bands: [b[0] * k, b[1] * k, b[2] * k], accent }
    }

    /// the beads' pace for the music playing: one a bar; none while none plays
    pub fn bead_rate(&self) -> Option<f64> {
        if !self.running {
            return None;
        }
        self.c.music.tempo().map(|bpm| bpm / 240.0)
    }

    /// the forest stopped: everything fades, the voices end after it
    pub fn stop(&mut self) {
        self.running = false;
        let t = self.ctx.current_time();
        let c = &mut self.c;
        c.bus.gain().set_target_at_time(0.0, t, 0.35);
        c.music.rest();
        // the voices end once the bus has faded (0.35 s: gone well within two)
        self.fading.push((t + 2.0, (c.wind.take(), c.rain.take(), c.crickets.take())));
    }
}
