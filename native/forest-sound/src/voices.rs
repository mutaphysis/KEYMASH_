//! The made voices (sound/wind.ts, rain.ts, crickets.ts), each playing into the node it is given, set once a frame
//! and easing by the audio clock, so a jumpy frame rate never zips.
//!
//! The wind follows the one wind field that sways the crowns: a low roar; the crowns rustling (a sparse and a dense
//! texture, green and dry, one pair per side, each fed the gust where it blows); bare twigs whistling in a strong
//! wind; a trunk creaking now and then in a gust. The rain: the hiss of far drops in four wandering bands, the
//! patter on the leaves near and far, fat drops on the litter, drips from wet crowns after it, under a soft ceiling
//! with the trunks' early reflections. The crickets sing when the fireflies are out, each on its own pitch and beat,
//! in bouts and pauses, slower and lower as the season cools, silent in a strong wind.
use std::f64::consts::PI;
use std::sync::Arc;

use forest::mood::{CricketsNow, RainNow, WindNow};
use web_audio_api::context::{AudioContext, BaseAudioContext};
use web_audio_api::node::{AudioBufferSourceNode, AudioNode, AudioScheduledSourceNode, BiquadFilterNode, BiquadFilterType, ConvolverNode, DelayNode, GainNode, OscillatorNode, OscillatorType, StereoPannerNode};
use web_audio_api::AudioParam;

use crate::sampler::{buffer, room_impulse, RoomShape};
use crate::textures::{self, loose, Rng};

/// the nodes a voice made, kept so they live as long as it does and are let go of together
#[derive(Default)]
struct Kept {
    sources: Vec<AudioBufferSourceNode>,
    oscillators: Vec<OscillatorNode>,
    nodes: Vec<Box<dyn AudioNode>>,
}

impl Kept {
    fn stop(&mut self) {
        for s in &mut self.sources {
            s.stop();
        }
        for o in &mut self.oscillators {
            o.stop();
        }
        for n in &self.nodes {
            n.disconnect();
        }
    }
}

fn gain(ctx: &AudioContext, v: f64) -> GainNode {
    let g = ctx.create_gain();
    g.gain().set_value(v as f32);
    g
}
fn filter(ctx: &AudioContext, kind: BiquadFilterType, f: f64, q: f64) -> BiquadFilterNode {
    let mut b = ctx.create_biquad_filter();
    b.set_type(kind);
    b.frequency().set_value(f as f32);
    b.q().set_value(q as f32);
    b
}
fn panner(ctx: &AudioContext, p: f64) -> StereoPannerNode {
    let s = ctx.create_stereo_panner();
    s.pan().set_value(p as f32);
    s
}
/// a texture looping from somewhere in it
fn looped(ctx: &AudioContext, d: &[f32], rate: f64, r: &mut Rng) -> AudioBufferSourceNode {
    let mut s = ctx.create_buffer_source();
    let b = buffer(d);
    let dur = b.duration();
    s.set_buffer(b);
    s.set_loop(true);
    s.playback_rate().set_value(rate as f32);
    s.start_at_with_offset(0.0, r.next() * dur);
    s
}
fn ease(p: &AudioParam, v: f64, t: f64, tau: f64) {
    p.set_target_at_time(v as f32, t, tau);
}

/// how strong the wind has to blow before the crowns are heard; creaks and whistles only come with a strong wind
const STIR: f64 = 0.12;
const STRONG: f64 = 0.5;

pub struct WindVoice {
    ctx: Arc<AudioContext>,
    out: GainNode,
    air: (BiquadFilterNode, GainNode),
    /// per side: green sparse, green dense, dry sparse, dry dense
    sides: Vec<[GainNode; 4]>,
    whistles: Vec<(OscillatorNode, GainNode, f64)>,
    kept: Kept,
    last: f64,
    r: Rng,
    creak_at: f64,
    /// creaks sounding: let go of once they have ended
    creaks: Vec<(f64, Kept)>,
}

impl WindVoice {
    pub fn new(ctx: Arc<AudioContext>, out: &dyn AudioNode) -> WindVoice {
        let c = &*ctx;
        let tex = textures::wind();
        let mut r = loose();
        let mut kept = Kept::default();
        let into = gain(c, 1.0);
        into.connect(out);
        // the roar: centred, low
        let lp = filter(c, BiquadFilterType::Lowpass, 200.0, 0.6);
        let ag = gain(c, 0.0);
        let src = looped(c, &tex.air, 1.0, &mut r);
        src.connect(&lp).connect(&ag).connect(&into);
        kept.sources.push(src);
        // the rustles, one pair per side
        let sides = [-0.75, 0.75]
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                let pan = panner(c, p);
                pan.connect(&into);
                let layers = [0, 1, 2, 3].map(|k| {
                    let g = gain(c, 0.0);
                    let s = looped(c, &tex.sides[i][k], 1.0, &mut r);
                    s.connect(&g).connect(&pan);
                    kept.sources.push(s);
                    g
                });
                kept.nodes.push(Box::new(pan));
                layers
            })
            .collect();
        // whistles: two thin tones, each wobbling on its own slow noise
        let whistles = [880.0, 1320.0]
            .iter()
            .enumerate()
            .map(|(i, &base)| {
                let mut o = c.create_oscillator();
                o.set_type(OscillatorType::Sine);
                o.frequency().set_value(base as f32);
                let wob = gain(c, base * 0.02);
                let s = looped(c, &tex.wobble[i], 0.02, &mut r);
                let lp3 = filter(c, BiquadFilterType::Lowpass, 3.0, 0.5);
                s.connect(&lp3).connect(&wob).connect(o.frequency());
                kept.sources.push(s);
                let g = gain(c, 0.0);
                let pan = panner(c, if i == 1 { 0.5 } else { -0.4 });
                o.connect(&g).connect(&pan).connect(&into);
                o.start();
                kept.nodes.push(Box::new(lp3));
                kept.nodes.push(Box::new(wob));
                kept.nodes.push(Box::new(pan));
                (o, g, base)
            })
            .collect();
        WindVoice { ctx: ctx.clone(), out: into, air: (lp, ag), sides, whistles, kept, last: 0.0, r: Rng::new(7), creak_at: 0.0, creaks: vec![] }
    }

    /// once a frame: eases toward `w`
    pub fn set(&mut self, w: &WindNow) {
        let tau = 0.25;
        let t = self.ctx.current_time();
        let dt = (t - self.last).clamp(0.0, 0.5);
        self.last = t;
        self.creaks.retain(|(until, _)| *until > t);
        let mid = (w.left + w.right) / 2.0;
        // a calm breeze is a whisper; the roar comes with real wind
        ease(self.air.1.gain(), 0.015 + 0.55 * mid * mid, t, tau);
        ease(self.air.0.frequency(), 140.0 + 700.0 * mid, t, tau);
        for (i, s) in self.sides.iter().enumerate() {
            let v = if i == 1 { w.right } else { w.left };
            // steep: a calm gust a faint stir, a storm all of it
            let level = (0.02 + 0.9 * w.leafy) * ((v - STIR).max(0.0) / (1.0 - STIR)).powf(2.6);
            // the dense texture takes over as the wind grows
            let dense = (v * 1.6).min(1.0);
            ease(s[0].gain(), level * (1.0 - w.dry) * (1.0 - dense) * 1.4, t, tau);
            ease(s[1].gain(), level * (1.0 - w.dry) * dense, t, tau);
            ease(s[2].gain(), level * w.dry * (1.0 - dense) * 1.4, t, tau);
            ease(s[3].gain(), level * w.dry * dense, t, tau);
        }
        for (i, (o, g, base)) in self.whistles.iter().enumerate() {
            let above = (mid - STRONG).max(0.0) / (1.0 - STRONG);
            ease(g.gain(), w.whistle * 0.012 * above * if i == 1 { 0.6 } else { 1.0 }, t, tau);
            ease(o.frequency(), base * (0.75 + 0.6 * mid), t, tau);
        }
        // creaks: only in a strong wind, now and then, likelier the harder it blows; never faint
        self.creak_at -= dt;
        if w.creak > 0.0 && mid > STRONG && self.creak_at <= 0.0 {
            self.creak_at = 2.0 + self.r.next() * 6.0;
            if self.r.next() < w.creak * (mid - STRONG) * 3.0 {
                self.creak(t + 0.05, 0.7 + 0.3 * mid);
            }
        }
    }

    /// a creak: a stick-slip pulse and the friction's noise pulsing with it, through two broad wooden resonances,
    /// swelling in and dying away over a second or so
    fn creak(&mut self, t: f64, vel: f64) {
        let c = &*self.ctx;
        let r = &mut self.r;
        let mut kept = Kept::default();
        let dur = 0.5 + r.next() * 1.3;
        let mut o = c.create_oscillator();
        o.set_type(OscillatorType::Sawtooth);
        // the slip rate: a slow glide with a wobble, 30 … 90 pulses a second
        let mut f = 35.0 + r.next() * 25.0;
        let curve: Vec<f32> = (0..16)
            .map(|_| {
                f = (f * (0.92 + r.next() * 0.2)).clamp(30.0, 90.0);
                f as f32
            })
            .collect();
        o.frequency().set_value_curve_at_time(&curve, t, dur);
        let g = gain(c, 0.0);
        g.gain().set_value_at_time(0.0, t);
        g.gain().linear_ramp_to_value_at_time((0.05 * vel) as f32, t + dur * 0.3);
        g.gain().set_target_at_time(0.0, t + dur * 0.6, dur * 0.15);
        let pan = panner(c, r.next() * 1.6 - 0.8);
        o.connect(&g);
        // the friction: noise whose loudness follows the pulse (the saw drives its gain)
        let mut grain = c.create_buffer_source();
        grain.set_buffer(buffer(&textures::wind().grain));
        let rasp = gain(c, 0.0);
        o.connect(rasp.gain());
        let level = gain(c, 0.6);
        grain.connect(&rasp).connect(&level).connect(&g);
        grain.start_at_with_offset(t, r.next() * 1.5);
        grain.stop_at(t + dur + 0.5);
        for (fc, q, a) in [(350.0 + r.next() * 250.0, 4.0, 1.0), (900.0 + r.next() * 600.0, 3.0, 0.5)] {
            let bp = filter(c, BiquadFilterType::Bandpass, fc, q);
            let ga = gain(c, a);
            g.connect(&bp).connect(&ga).connect(&pan);
            kept.nodes.push(Box::new(bp));
            kept.nodes.push(Box::new(ga));
        }
        pan.connect(&self.out);
        o.start_at(t);
        o.stop_at(t + dur + 0.5);
        kept.oscillators.push(o);
        kept.sources.push(grain);
        kept.nodes.push(Box::new(g));
        kept.nodes.push(Box::new(rasp));
        kept.nodes.push(Box::new(level));
        kept.nodes.push(Box::new(pan));
        self.creaks.push((t + dur + 1.0, kept));
    }

    /// stops at once, its graph let go of (the sound fades the bus out first)
    pub fn stop(&mut self) {
        self.kept.stop();
        for (o, _, _) in &mut self.whistles {
            o.stop();
        }
        self.out.disconnect();
    }
}

/// the rain's layers' levels at full rain, and the drips'
const HISS: f64 = 0.038;
const PATTER: f64 = 0.11;
const SPARSE: f64 = 2.5;
const FAR: f64 = 0.075;
const THUD: f64 = 0.063;
const DRIP: f64 = 0.1;
/// the rain's strength up to which the noisy layers grow (past it, a downpour is more drops)
const STEADY: f64 = 0.5;
/// drips a second at their most, and how much more a full gust shakes loose
const DRIPS: f64 = 2.5;
const SHAKE: f64 = 3.0;
/// the hiss's bands: centre (Hz), Q, level, how far its random walk takes it either way
const BANDS: [(f64, f64, f64, f64); 4] = [(430.0, 0.45, 1.0, 0.22), (1400.0, 0.5, 0.95, 0.34), (4200.0, 0.55, 0.55, 0.42), (8200.0, 0.6, 0.2, 0.45)];
/// a band's walk: how far it steps (per square root of a second), how quickly its level follows (s)
const WALK: f64 = 0.5;
const WALK_EASE: f64 = 0.4;
/// the whole rain's slow breathing: period (s), depth
const SWELL: [(f64, f64); 3] = [(90.0, 0.25), (16.7, 0.18), (2.0, 0.05)];
/// the early reflections per side (ms, level), and how much of the drops they get
const ECHOES: [[(f64, f64); 6]; 2] = [
    [(11.0, 0.55), (19.0, 0.42), (31.0, 0.32), (47.0, 0.24), (66.0, 0.17), (89.0, 0.11)],
    [(13.1, 0.55), (17.3, 0.42), (29.1, 0.32), (51.2, 0.24), (63.1, 0.17), (93.0, 0.11)],
];
const ECHO: f64 = 0.35;

pub struct RainVoice {
    ctx: Arc<AudioContext>,
    out: GainNode,
    bands: Vec<Vec<(GainNode, f64)>>,
    hiss: GainNode,
    sides: Vec<[GainNode; 3]>,
    far: GainNode,
    ceiling: BiquadFilterNode,
    drops: GainNode,
    kept: Kept,
    r: Rng,
    last: f64,
    drips: Vec<(f64, AudioBufferSourceNode, GainNode, StereoPannerNode)>,
}

impl RainVoice {
    pub fn new(ctx: Arc<AudioContext>, out: &dyn AudioNode) -> RainVoice {
        let c = &*ctx;
        let tex = textures::rain();
        let mut r = loose();
        let mut kept = Kept::default();
        let into = gain(c, 1.0);
        into.connect(out);
        // the hiss: white noise from two places in its loop, one a side, each in four bands of its own
        let hiss = gain(c, 0.0);
        hiss.connect(&into);
        let bands = [-0.6, 0.6]
            .iter()
            .map(|&p| {
                let pan = panner(c, p);
                pan.connect(&hiss);
                let src = looped(c, &textures::wind().grain, 1.0, &mut r);
                let side = BANDS
                    .iter()
                    .map(|&(f, q, _, _)| {
                        let g = gain(c, 0.0);
                        let bp = filter(c, BiquadFilterType::Bandpass, f, q);
                        src.connect(&bp).connect(&g).connect(&pan);
                        kept.nodes.push(Box::new(bp));
                        (g, 0.0)
                    })
                    .collect();
                kept.sources.push(src);
                kept.nodes.push(Box::new(pan));
                side
            })
            .collect();
        // the drops: under a ceiling, dry and through the reflections
        let drops = gain(c, 1.0);
        let ceiling = filter(c, BiquadFilterType::Lowpass, 2600.0, 0.5);
        drops.connect(&ceiling).connect(&into);
        let echo = gain(c, ECHO);
        ceiling.connect(&echo);
        for (side, taps) in ECHOES.iter().enumerate() {
            let pan = panner(c, if side == 1 { 1.0 } else { -1.0 });
            pan.connect(&into);
            for &(ms, level) in taps {
                let d: DelayNode = c.create_delay(0.2);
                d.delay_time().set_value((ms / 1000.0) as f32);
                let g = gain(c, level);
                echo.connect(&d).connect(&g).connect(&pan);
                kept.nodes.push(Box::new(d));
                kept.nodes.push(Box::new(g));
            }
            kept.nodes.push(Box::new(pan));
        }
        kept.nodes.push(Box::new(echo));
        let sides = [-0.75, 0.75]
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                let pan = panner(c, p);
                pan.connect(&drops);
                let layers = [0, 1, 2].map(|k| {
                    let g = gain(c, 0.0);
                    let s = looped(c, &tex.sides[i][k], 1.0, &mut r);
                    s.connect(&g).connect(&pan);
                    kept.sources.push(s);
                    g
                });
                kept.nodes.push(Box::new(pan));
                layers
            })
            .collect();
        // the far patter: narrow, duller
        let far = gain(c, 0.0);
        let s = looped(c, &tex.far, 1.0, &mut r);
        let lp = filter(c, BiquadFilterType::Lowpass, 1800.0, 0.7);
        let pan = panner(c, 0.15);
        s.connect(&lp).connect(&far).connect(&pan).connect(&drops);
        kept.sources.push(s);
        kept.nodes.push(Box::new(lp));
        kept.nodes.push(Box::new(pan));
        RainVoice { ctx: ctx.clone(), out: into, bands, hiss, sides, far, ceiling, drops, kept, r: Rng::new(13), last: 0.0, drips: vec![] }
    }

    /// once a frame: eases toward `w`
    pub fn set(&mut self, w: &RainNow) {
        let tau = 0.6;
        let t = self.ctx.current_time();
        let dt = (t - self.last).clamp(0.0, 0.5);
        self.last = t;
        self.drips.retain(|d| d.0 > t);
        let r = w.rain;
        // the slow breathing of it all
        let breath = SWELL.iter().fold(1.0, |s, &(period, depth)| s * (1.0 + depth * (2.0 * PI * t / period).sin()));
        // the noisy layers grow up to a steady rain and hardly past it: a downpour is more drops, not more noise
        let wash = r.min(STEADY) + 0.25 * (r - STEADY).max(0.0);
        ease(self.hiss.gain(), HISS * (wash / STEADY).powf(1.3) * STEADY * breath, t, tau);
        // each band wanders on its own; the high ones come in as it pours
        let step = WALK * dt.sqrt();
        for side in &mut self.bands {
            for (k, (g, walk)) in side.iter_mut().enumerate() {
                let (_, _, level, depth) = BANDS[k];
                *walk = (*walk + (self.r.next() * 2.0 - 1.0) * step).clamp(-depth, depth);
                let bright = match k {
                    0 | 1 => 1.0,
                    2 => 0.5 + 0.5 * wash,
                    _ => 0.3 + 0.3 * wash,
                };
                ease(g.gain(), level * bright * (1.0 + *walk), t, WALK_EASE);
            }
        }
        // the dense patter takes over as it pours; the drops' ceiling opens a little with it
        let dense = ((r - 0.15) / 0.55).clamp(0.0, 1.0);
        let leaves = 0.35 + 0.65 * w.leafy;
        for [sparse, full, thuds] in &self.sides {
            ease(sparse.gain(), PATTER * SPARSE * leaves * r.sqrt() * (1.0 - dense) * breath, t, tau);
            ease(full.gain(), PATTER * leaves * r * dense * breath, t, tau);
            ease(thuds.gain(), THUD * r.powf(1.2) * (1.2 - 0.6 * w.leafy), t, tau);
        }
        ease(self.far.gain(), FAR * leaves * wash * breath, t, tau);
        ease(self.ceiling.frequency(), 2600.0 + 2400.0 * r, t, tau);
        // drips: from wet crowns, more in a gust; masked by the rain while it falls hard
        let rate = DRIPS * w.wet * (0.3 + 0.7 * w.leafy) * (1.0 + SHAKE * w.gust * w.gust) * (1.0 - 0.8 * (r * 2.0).min(1.0));
        if self.r.next() < rate * dt {
            let at = t + self.r.next() * 0.05;
            self.drip(at);
        }
    }

    /// one drip: a picked drop, somewhere left or right, a little higher or lower, louder or softer
    fn drip(&mut self, t: f64) {
        let c = &*self.ctx;
        let tex = textures::rain();
        let mut s = c.create_buffer_source();
        let d = &tex.drips[(self.r.next() * tex.drips.len() as f64) as usize % tex.drips.len()];
        s.set_buffer(buffer(d));
        s.playback_rate().set_value((0.85 + self.r.next() * 0.35) as f32);
        let g = gain(c, DRIP * (0.3 + 0.7 * self.r.next()));
        let pan = panner(c, self.r.next() * 1.8 - 0.9);
        s.connect(&g).connect(&pan).connect(&self.drops);
        s.start_at(t);
        self.drips.push((t + 0.5, s, g, pan));
    }

    pub fn stop(&mut self) {
        self.kept.stop();
        self.out.disconnect();
    }
}

/// how loud a full field of crickets is, and what share goes to the reverb
const CRICKETS: f64 = 0.0209;
const CRICKET_ROOM: f64 = 0.35;
/// bouts: seconds a cricket sings, then pauses, and how quickly it starts and stops
const BOUT: [f64; 2] = [5.0, 24.0];
const PAUSE: [f64; 2] = [1.5, 9.0];
const ONSET: f64 = 0.4;
/// how much slower and lower at the season's cool edge than on a summer night
const COOL: f64 = 0.82;
/// a wind this strong starts to silence them, and this strong does
const HUSH: [f64; 2] = [0.2, 0.5];
/// the reverb: outdoors, open, the highs dying in the air
const AIR: RoomShape = RoomShape { length: 2.2, decay: 4.0, damp: 0.55, predelay: 0.03 };

struct Cricket {
    src: AudioBufferSourceNode,
    g: GainNode,
    level: f64,
    singing: bool,
    until: f64,
}

pub struct CricketVoice {
    ctx: Arc<AudioContext>,
    out: GainNode,
    crickets: Vec<Cricket>,
    _room: ConvolverNode,
    kept: Kept,
    r: Rng,
}

impl CricketVoice {
    pub fn new(ctx: Arc<AudioContext>, into: &dyn AudioNode) -> CricketVoice {
        let c = &*ctx;
        let tex = textures::crickets();
        let mut kept = Kept::default();
        let mut lr = loose();
        let mut r = Rng::new(29);
        let out = gain(c, 0.0);
        out.connect(into);
        let mut room = c.create_convolver();
        room.set_buffer(room_impulse(c.sample_rate(), AIR, 7));
        let wet = gain(c, CRICKET_ROOM);
        room.connect(&wet).connect(&out);
        kept.nodes.push(Box::new(wet));
        let t = c.current_time();
        let crickets = textures::FIELD
            .iter()
            .enumerate()
            .map(|(i, &(trill, pan, far, _))| {
                let src = looped(c, &tex[i], 1.0, &mut lr);
                let g = gain(c, 0.0);
                let p = panner(c, pan);
                src.connect(&g).connect(&p);
                p.connect(&out);
                p.connect(&room);
                kept.nodes.push(Box::new(p));
                // near ones louder
                let level = (1.0 - 0.7 * far) * if trill { 0.5 } else { 1.0 };
                // the first ones start within a moment or two, not a whole pause in
                Cricket { src, g, level, singing: false, until: t + r.next() * 2.0 }
            })
            .collect();
        CricketVoice { ctx, out, crickets, _room: room, kept, r }
    }

    pub fn set(&mut self, w: &CricketsNow) {
        let tau = 1.5;
        let t = self.ctx.current_time();
        let hush = ((w.wind - HUSH[0]) / (HUSH[1] - HUSH[0])).clamp(0.0, 1.0);
        let out = w.out * (1.0 - hush);
        ease(self.out.gain(), CRICKETS * out, t, tau);
        let rate = COOL + (1.0 - COOL) * w.warm;
        for c in &mut self.crickets {
            ease(c.src.playback_rate(), rate, t, tau * 2.0);
            if t < c.until {
                continue;
            }
            // a bout ends, or a pause: fewer sing as they come out
            c.singing = !c.singing && self.r.next() < 0.25 + 0.75 * out;
            let span = if c.singing { BOUT } else { PAUSE };
            c.until = t + span[0] + self.r.next() * (span[1] - span[0]);
            ease(c.g.gain(), if c.singing { c.level } else { 0.0 }, t, ONSET);
        }
    }

    pub fn stop(&mut self) {
        for c in &mut self.crickets {
            c.src.stop();
        }
        self.kept.stop();
        self.out.disconnect();
    }
}
