//! src/engine/sampler.ts and room.ts. A sampled instrument: recorded notes a few semitones apart, each played at the
//! pitch asked for by its playback rate. Made for a soft piano: velocity picks the recorded layer (a harder strike is
//! brighter, not only louder), sets loudness and how dark the note is, the hammer's first milliseconds are rounded
//! off, and a sustain pedal holds released notes. And a room to put it in: a convolution reverb whose impulse is
//! made, not recorded.
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use web_audio_api::context::{AudioContext, BaseAudioContext, OfflineAudioContext};
use web_audio_api::node::{AudioBufferSourceNode, AudioNode, AudioScheduledSourceNode, BiquadFilterNode, BiquadFilterType, GainNode, StereoPannerNode};
use web_audio_api::AudioBuffer;

/// a recording: its buffer, and where its sound starts (recordings and AAC's encoder delay leave silence ahead)
pub struct Recording {
    pub buffer: AudioBuffer,
    pub onset: f64,
}

/// one velocity layer: root note (MIDI) → its recording; played up to velocity `up_to`
pub struct SampleLayer {
    pub up_to: f64,
    pub notes: BTreeMap<i32, Recording>,
}

/// the recordings, softest layer first; the loudness that levels the set; how loudness follows velocity (vel^curve)
pub struct SampleSet {
    pub layers: Vec<SampleLayer>,
    pub gain: f64,
    pub curve: f64,
}

fn onset(b: &AudioBuffer) -> f64 {
    let d = b.get_channel_data(0);
    let rate = b.sample_rate() as f64;
    let n = d.len().min((rate * 0.3) as usize);
    d[..n].iter().position(|x| x.abs() > 0.002).map_or(0.0, |i| (i as f64 / rate - 0.002).max(0.0))
}

/// an MP4's boxes at the top of `d`: (type, start, length)
fn boxes(d: &[u8]) -> Vec<([u8; 4], usize, usize)> {
    let mut out = vec![];
    let mut i = 0;
    while i + 8 <= d.len() {
        let n = u32::from_be_bytes(d[i..i + 4].try_into().unwrap()) as usize;
        if n < 8 || i + n > d.len() {
            break;
        }
        out.push((d[i + 4..i + 8].try_into().unwrap(), i, n));
        i += n;
    }
    out
}

/// every chunk offset in a moov box moved by `by` (into its tracks' sample tables: stco, co64)
fn shift_chunks(moov: &mut [u8], by: u64) {
    for (kind, at, n) in boxes(&moov[8..]) {
        let b = &mut moov[8 + at..8 + at + n];
        match &kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => shift_chunks(b, by),
            b"stco" | b"co64" => {
                let wide = &kind == b"co64";
                let count = u32::from_be_bytes(b[12..16].try_into().unwrap()) as usize;
                for k in 0..count {
                    if wide {
                        let o = 16 + 8 * k;
                        let v = u64::from_be_bytes(b[o..o + 8].try_into().unwrap()) + by;
                        b[o..o + 8].copy_from_slice(&v.to_be_bytes());
                    } else {
                        let o = 16 + 4 * k;
                        let v = u32::from_be_bytes(b[o..o + 4].try_into().unwrap()) as u64 + by;
                        b[o..o + 4].copy_from_slice(&(v as u32).to_be_bytes());
                    }
                }
            }
            _ => {}
        }
    }
}

/// an MP4 with its index (moov) ahead of its data (mdat), as a stream can be decoded: the piano's files keep it at
/// their end, which a decoder reading from the front can't find. Anything else is returned as it was
fn faststart(d: Vec<u8>) -> Vec<u8> {
    let top = boxes(&d);
    let (Some(mdat), Some(moov)) = (top.iter().find(|b| &b.0 == b"mdat"), top.iter().find(|b| &b.0 == b"moov")) else { return d };
    if moov.1 < mdat.1 {
        return d;
    }
    let mut m = d[moov.1..moov.1 + moov.2].to_vec();
    shift_chunks(&mut m, moov.2 as u64);
    let mut out = Vec::with_capacity(d.len());
    for b in &top {
        if b.1 == mdat.1 {
            out.extend_from_slice(&m);
        }
        if b.1 != moov.1 {
            out.extend_from_slice(&d[b.1..b.1 + b.2]);
        }
    }
    out
}

/// the rate the piano is decoded at: everything it plays passes the felt and nothing above half of this is heard; at
/// half of 44.1 kHz its eight minutes of stereo take half the memory
pub const DECODE_RATE: f32 = 22050.0;

/// the piano in `dir` (piano.json: its gain and per layer the notes' files), decoded on a few threads
pub fn load_piano(dir: &Path) -> Result<SampleSet, String> {
    let json: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("piano.json")).map_err(|e| format!("piano.json: {e}"))?).map_err(|e| e.to_string())?;
    let gain = json["gain"].as_f64().ok_or("piano.json: no gain")?;
    let layers = json["layers"].as_array().ok_or("piano.json: no layers")?;
    let jobs: Vec<(usize, i32, std::path::PathBuf)> = layers
        .iter()
        .enumerate()
        .flat_map(|(k, l)| l["notes"].as_object().into_iter().flatten().map(move |(m, f)| (k, m.parse().unwrap_or(60), dir.join(f.as_str().unwrap_or_default()))))
        .collect();
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).min(8);
    let decoded: Vec<Result<(usize, i32, Recording), String>> = std::thread::scope(|s| {
        let handles: Vec<_> = jobs
            .chunks(jobs.len().div_ceil(threads).max(1))
            .map(|chunk| {
                s.spawn(move || {
                    let ctx = OfflineAudioContext::new(2, 1, DECODE_RATE);
                    chunk
                        .iter()
                        .map(|(k, m, path)| {
                            let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
                            let buffer = ctx.decode_audio_data_sync(std::io::Cursor::new(faststart(bytes))).map_err(|e| format!("{}: {e}", path.display()))?;
                            let onset = onset(&buffer);
                            Ok((*k, *m, Recording { buffer, onset }))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles.into_iter().flat_map(|h| h.join().unwrap_or_default()).collect()
    });
    let mut set: Vec<SampleLayer> = layers.iter().map(|l| SampleLayer { up_to: l["upTo"].as_f64().unwrap_or(1.0), notes: BTreeMap::new() }).collect();
    for d in decoded {
        let (k, m, r) = d?;
        set[k].notes.insert(m, r);
    }
    let curve = if set.len() > 1 { 0.8 } else { 1.6 };
    Ok(SampleSet { layers: set, gain, curve })
}

/// how a sampler shapes its notes: the lowpass at the softest and the loudest note, the fade in (felt), the damper,
/// the most notes sounding at once
#[derive(Clone, Copy)]
pub struct SamplerTone {
    pub dark: f64,
    pub bright: f64,
    pub attack: f64,
    pub release: f64,
    pub voices: usize,
}
pub const SOFT_PIANO: SamplerTone = SamplerTone { dark: 700.0, bright: 7000.0, attack: 0.006, release: 0.35, voices: 40 };

struct Playing {
    midi: f64,
    start: f64,
    vel: f64,
    /// when the hand let it go, while the pedal held it and no pedal-up after was known yet
    held: Option<f64>,
    /// fading out: gone at `ends`
    ends: f64,
    src: AudioBufferSourceNode,
    amp: GainNode,
    _lp: BiquadFilterNode,
    pan: StereoPannerNode,
}

pub struct Sampler {
    ctx: Arc<AudioContext>,
    out: GainNode,
    pub tone: SamplerTone,
    set: Option<Arc<SampleSet>>,
    playing: Vec<Playing>,
    /// the pedal's moves by time, as scheduled
    moves: Vec<(f64, bool)>,
}

impl Sampler {
    /// plays into `out` (a gain of its own, so a piece fades and is let go of as one)
    pub fn new(ctx: Arc<AudioContext>, out: GainNode, tone: SamplerTone) -> Sampler {
        Sampler { ctx, out, tone, set: None, playing: vec![], moves: vec![] }
    }

    pub fn out(&self) -> &GainNode {
        &self.out
    }

    pub fn use_set(&mut self, set: Arc<SampleSet>) {
        self.set = Some(set);
    }

    /// the nearest recorded root to midi (ties: the one below, shifted up sounds brighter than down sounds dull)
    fn root_of(notes: &BTreeMap<i32, Recording>, midi: f64) -> i32 {
        let mut best = *notes.keys().next().unwrap();
        for &r in notes.keys() {
            let (a, b) = ((r as f64 - midi).abs(), (best as f64 - midi).abs());
            if a < b || (a == b && r < best) {
                best = r;
            }
        }
        best
    }

    /// plays midi at time t, vel 0 … 1, pan -1 … 1, let go at `release` (held on while the pedal is down)
    pub fn note(&mut self, midi: f64, vel: f64, t: f64, pan: f64, release: f64) {
        let Some(set) = self.set.clone() else { return };
        if set.layers.is_empty() || !(vel > 0.0) {
            return;
        }
        let now = self.ctx.current_time();
        // the notes long gone: let go of their nodes
        self.playing.retain(|p| p.ends > now - 0.5);
        let t = t.max(now);
        let vel = vel.min(1.0);
        let k = set.layers.iter().position(|l| vel <= l.up_to).unwrap_or(set.layers.len() - 1);
        let layer = &set.layers[k];
        if layer.notes.is_empty() {
            return;
        }
        let root = Self::root_of(&layer.notes, midi);
        let rec = &layer.notes[&root];
        let tone = self.tone;
        let ctx = &self.ctx;
        let mut src = ctx.create_buffer_source();
        src.set_buffer(rec.buffer.clone());
        let rate = 2f64.powf((midi - root as f64) / 12.0);
        src.playback_rate().set_value(rate as f32);
        // felt: soft notes dark, loud ones open; a high note keeps a few of its own harmonics however soft
        let mut lp = ctx.create_biquad_filter();
        lp.set_type(BiquadFilterType::Lowpass);
        lp.q().set_value(0.5);
        let f = 440.0 * 2f64.powf((midi - 69.0) / 12.0);
        lp.frequency().set_value((tone.dark + (tone.bright - tone.dark) * vel * vel).max(f * 3.0) as f32);
        let amp = ctx.create_gain();
        amp.gain().set_value(0.0);
        let peak = set.gain * vel.powf(set.curve);
        amp.gain().set_value_at_time(0.0, t);
        amp.gain().linear_ramp_to_value_at_time(peak as f32, t + tone.attack + 0.0005);
        let pan2 = ctx.create_stereo_panner();
        pan2.pan().set_value(pan.clamp(-1.0, 1.0) as f32);
        src.connect(&lp);
        lp.connect(&amp);
        amp.connect(&pan2);
        pan2.connect(&self.out);
        src.start_at_with_offset(t, rec.onset);
        let ends = t + (rec.buffer.duration() - rec.onset) / rate;
        let mut p = Playing { midi, start: t, vel, held: None, ends, src, amp, _lp: lp, pan: pan2 };
        // the same key struck again damps the string it rang on; one struck later damps this one when it comes
        let mut next = f64::INFINITY;
        let mut damp = vec![];
        for (i, q) in self.playing.iter().enumerate() {
            if q.midi != midi || q.ends <= t {
                continue;
            } else if q.start <= t {
                damp.push(i);
            } else {
                next = next.min(q.start);
            }
        }
        for i in damp {
            Self::fade(&tone, &mut self.playing[i], t, 0.08);
        }
        if next < f64::INFINITY {
            Self::fade(&tone, &mut p, next, 0.08);
        }
        self.playing.push(p);
        self.steal(t);
        let i = self.playing.len() - 1;
        self.up(i, release);
    }

    /// the sustain pedal at time t: down holds every note let go from then on, up lets them all fall silent. Schedule
    /// a span's pedal before the notes let go in it
    pub fn pedal(&mut self, down: bool, t: f64) {
        let keep = self.ctx.current_time() - 1.0;
        let i = self.moves.iter().rposition(|m| m.0 <= t).map_or(0, |i| i + 1);
        self.moves.insert(i, (t, down));
        while self.moves.len() > 1 && self.moves[1].0 < keep {
            self.moves.remove(0);
        }
        if down {
            return;
        }
        let tone = self.tone;
        for p in &mut self.playing {
            if p.held.is_some_and(|h| h <= t) {
                p.held = None;
                Self::fade(&tone, p, t, tone.release);
            }
        }
    }

    fn down_at(&self, t: f64) -> bool {
        let mut down = false;
        for m in &self.moves {
            if m.0 > t {
                break;
            }
            down = m.1;
        }
        down
    }

    /// everything silent within `sec`
    pub fn hush(&mut self, t: f64, sec: f64) {
        let tone = self.tone;
        for p in &mut self.playing {
            Self::fade(&tone, p, t, sec);
        }
    }

    /// the notes scheduled to start after `t` never sound
    pub fn cancel(&mut self, t: f64) {
        self.playing.retain_mut(|p| {
            if p.start <= t {
                return true;
            }
            p.src.stop();
            p.amp.disconnect();
            p.pan.disconnect();
            false
        });
    }

    /// the hand lets go at t: the damper falls then, or with the pedal's next rise if it is down then
    fn up(&mut self, i: usize, t: f64) {
        let tone = self.tone;
        if !self.down_at(t) {
            return Self::fade(&tone, &mut self.playing[i], t, tone.release);
        }
        match self.moves.iter().find(|m| m.0 > t && !m.1) {
            Some(&(rise, _)) => Self::fade(&tone, &mut self.playing[i], rise, tone.release),
            None => self.playing[i].held = Some(t),
        }
    }

    fn fade(tone: &SamplerTone, p: &mut Playing, t: f64, sec: f64) {
        let t = t.max(p.start + tone.attack + 0.001);
        if t + sec >= p.ends {
            return;
        }
        p.amp.gain().cancel_scheduled_values(t);
        p.amp.gain().set_target_at_time(0.0, t, sec / 4.0);
        p.ends = t + sec;
        p.src.stop_at(t + sec + 0.05);
    }

    /// too many notes sounding at t: the oldest of the quietest make way, quickly but not with a click
    fn steal(&mut self, t: f64) {
        let mut live: Vec<usize> = (0..self.playing.len()).filter(|&i| self.playing[i].start <= t && self.playing[i].ends > t).collect();
        if live.len() <= self.tone.voices {
            return;
        }
        let key = |p: &Playing| p.vel * 0.5 + p.start * 0.1;
        live.sort_by(|&a, &b| key(&self.playing[a]).partial_cmp(&key(&self.playing[b])).unwrap());
        let tone = self.tone;
        for &i in &live[..live.len() - self.tone.voices] {
            Self::fade(&tone, &mut self.playing[i], t, 0.05);
        }
    }
}

/// a room's shape: seconds until the tail is gone, how fast it dies, how much darker it turns, silence ahead of it
#[derive(Clone, Copy)]
pub struct RoomShape {
    pub length: f64,
    pub decay: f64,
    pub damp: f64,
    pub predelay: f64,
}
pub const WARM_ROOM: RoomShape = RoomShape { length: 4.5, decay: 3.2, damp: 0.85, predelay: 0.018 };

/// noise dying away like a room's tail, each channel its own (wide), darker as it dies, after a short pre-delay
pub fn room_impulse(rate: f32, shape: RoomShape, seed: u32) -> AudioBuffer {
    let rate64 = rate as f64;
    let pre = (shape.predelay * rate64) as usize;
    let n = pre + (shape.length * rate64) as usize;
    let mut r = crate::textures::Rng::new(seed);
    let channels: Vec<Vec<f32>> = (0..2)
        .map(|_| {
            let mut d = vec![0.0f32; n];
            let mut lp = 0.0;
            for (i, x) in d.iter_mut().enumerate().skip(pre) {
                let k = (i - pre) as f64 / (n - pre) as f64;
                // a one-pole lowpass closing over the tail
                let a = 1.0 - shape.damp * (k * 2.2).min(1.0) * 0.97;
                lp += a * (r.next() * 2.0 - 1.0 - lp);
                // early reflections a little denser and louder, then the exponential tail
                *x = (lp * (-shape.decay * k * 2.3).exp() * if k < 0.02 { 1.3 } else { 1.0 }) as f32;
            }
            d
        })
        .collect();
    AudioBuffer::from(channels, rate)
}

/// a mono buffer at the textures' rate
pub fn buffer(d: &[f32]) -> AudioBuffer {
    AudioBuffer::from(vec![d.to_vec()], crate::textures::RATE as f32)
}
