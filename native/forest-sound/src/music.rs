//! sound/music.ts: the composer played on the Salamander's three soft layers through the tone found in the sound lab
//! (a felt lowpass and a warm made room). A piece per slice of forest: the director's journey ends the old one, a
//! bridge plays into the next forest's own (its seed: the text and the slice), so moving on through the forest is
//! moving through a playlist that never repeats.
use std::sync::Arc;

use forest::composer::{bridge, Composer, Hand, Handover, Style};
use web_audio_api::context::{AudioContext, BaseAudioContext};
use web_audio_api::node::{AudioNode, BiquadFilterNode, BiquadFilterType, ConvolverNode, GainNode};

use crate::sampler::{room_impulse, SampleSet, Sampler, SamplerTone, SOFT_PIANO, WARM_ROOM};

/// the tone set in the lab: the felt's cutoff, the room's share, soft notes' darkness, the hammer, the damper
const FELT: f64 = 3200.0;
const ROOM: f64 = 0.32;
const TONE: SamplerTone = SamplerTone { dark: 700.0, attack: 0.006, release: 0.35, ..SOFT_PIANO };
/// seconds of music scheduled ahead of the audio clock: frames may stall that long
const AHEAD: f64 = 2.0;
/// a journey shorter than this (seconds left to its landing) gets no bridge: the next piece just starts
const MIN_BRIDGE: f64 = 2.5;
/// seconds the last notes of a piece take to ring out when it ends
const RING: f64 = 2.5;
/// a piece handing over to a bridge plays to its bar line if that comes within this many seconds, else to its next
/// beat (stopping at any moment, off the beat, sounds wrong)
const TO_BAR: f64 = 1.5;
/// seconds its last notes take to fade under the bridge
const HAND_RING: f64 = 0.9;
/// notes are placed a little loose: one meant for the handover's beat may start this early
const LOOSE: f64 = 0.03;

/// seconds a note's light takes to rise and to die away, and how long one is kept
const SWELL_RISE: f64 = 0.03;
const SWELL_FADE: f64 = 0.25;
const SWELL_KEEP: f64 = 3.0;
/// a note this loud swells the light to 1
const SWELL_VEL: f64 = 0.5;
/// a chord as the light reads it: the notes struck within ACCENT_GAP of its first; its accent is how loud they are
/// together over the running mean of the chords before
const ACCENT_GAP: f64 = 0.05;
const ACCENT_EASE: f64 = 0.08;
const ACCENT_MEAN: f64 = 0.3;
/// where the light's bands part (MIDI): the bass under LOW, the tune from HIGH up
const LOW: f64 = 50.0;
const HIGH: f64 = 69.0;
/// a mushroom's answer: its chord's tones rolled up from here, this far apart (s), this loud, held this long
const ANSWER_FROM: f64 = 74.0;
const ANSWER_ROLL: f64 = 0.09;
const ANSWER_VEL: f64 = 0.26;
const ANSWER_HOLD: f64 = 2.5;

/// a mushroom's answer to a chord's tones: its fifth, root, third and ninth rising from ANSWER_FROM; the seventh for
/// a ninth a half step over the root, which grates
pub fn answer_pitches(tones: &[f64; 5]) -> [f64; 4] {
    let flat9 = (tones[4] - tones[0]).rem_euclid(12.0) == 1.0;
    let mut m = ANSWER_FROM - 1.0;
    [2, 0, 1, if flat9 { 3 } else { 4 }].map(|k| {
        let pc = tones[k] % 12.0;
        m += 1.0 + (pc - m - 1.0).rem_euclid(12.0);
        m
    })
}

struct Onset {
    t: f64,
    vel: f64,
    band: usize,
}

/// a bar scheduled: when it starts and ends on the audio clock, its beat (seconds), its chord's tones
pub struct BarLog {
    pub t0: f64,
    pub t1: f64,
    pub spb: f64,
    pub tones: [f64; 5],
    pub chord: String,
}

struct Piece {
    seed: u32,
    composer: Composer,
    sampler: Sampler,
    next: f64,
}

pub struct Music {
    ctx: Arc<AudioContext>,
    /// the music's level (the mood's), into the felt and the room
    pub level: GainNode,
    _felt: BiquadFilterNode,
    _room: ConvolverNode,
    _gains: [GainNode; 2],
    onsets: Vec<Onset>,
    chord_mean: f64,
    pub bars: Vec<BarLog>,
    set: Option<Arc<SampleSet>>,
    piece: Option<Piece>,
    /// pieces that ended, kept until their last notes have rung out (then let go of)
    ended: Vec<(f64, Piece)>,
}

impl Music {
    pub fn new(ctx: Arc<AudioContext>, out: &dyn AudioNode) -> Music {
        let level = ctx.create_gain();
        level.gain().set_value(0.0);
        let mut felt = ctx.create_biquad_filter();
        felt.set_type(BiquadFilterType::Lowpass);
        felt.q().set_value(0.4);
        felt.frequency().set_value(FELT as f32);
        let dry = ctx.create_gain();
        dry.gain().set_value((1.0 - ROOM * 0.5) as f32);
        let wet = ctx.create_gain();
        wet.gain().set_value((ROOM * 1.4) as f32);
        let mut room = ctx.create_convolver();
        room.set_buffer(room_impulse(ctx.sample_rate(), WARM_ROOM, 1));
        level.connect(&felt);
        felt.connect(&dry).connect(out);
        felt.connect(&room).connect(&wet).connect(out);
        Music { ctx, level, _felt: felt, _room: room, _gains: [dry, wet], onsets: vec![], chord_mean: ACCENT_MEAN, bars: vec![], set: None, piece: None, ended: vec![] }
    }

    pub fn ready(&self) -> bool {
        self.set.is_some()
    }

    /// the piano decoded: pieces can start
    pub fn use_set(&mut self, set: Arc<SampleSet>) {
        self.set = Some(set);
    }

    /// plays the piece of `seed` in `style` at `night`: the one playing if it is that one (taking the style and the
    /// time of day at its next phrase), else a new one, the old one ending. `lead`: seconds until the new one should
    /// start (the journey lands then): the old one plays on to its bar line or its next beat, a bridge fills the rest
    pub fn play(&mut self, seed: u32, style: Style, night: f64, lead: f64) {
        let Some(set) = self.set.clone() else { return };
        if let Some(p) = &mut self.piece {
            if p.seed == seed {
                p.composer.season = style;
                p.composer.night = night;
                return;
            }
        }
        let now = self.ctx.current_time() + 0.05;
        let old = self.piece.take();
        let bridged = old.is_some() && lead >= MIN_BRIDGE;
        let hand = if bridged { old.as_ref().map(|p| self.handover(p, now)) } else { None };
        let out = self.ctx.create_gain();
        out.connect(&self.level);
        let mut sampler = Sampler::new(self.ctx.clone(), out, TONE);
        sampler.use_set(set);
        let mut composer = Composer::new(seed, style, night, None);
        if let (Some(p), Some((t, h))) = (&old, &hand) {
            let b = bridge(&p.composer, &mut composer, now + lead - t, h);
            for n in b.notes {
                self.note(&mut sampler, t + n.t, n.midi, n.dur, n.vel, n.hand);
            }
        }
        if let Some(p) = old {
            let (at, ring) = hand.as_ref().map_or((self.ctx.current_time(), RING), |(t, _)| (*t, HAND_RING));
            self.end(p, at, ring);
        }
        self.piece = Some(Piece { seed, composer, sampler, next: if bridged { now + lead } else { now + 0.25 } });
    }

    /// where piece p hands over to a bridge, from audio time `now` on: the bar line of the bar sounding if it comes
    /// within TO_BAR, else its next beat; with that bar's beat and chord (none sounding: now, its tempo's beat)
    fn handover(&self, p: &Piece, now: f64) -> (f64, Handover) {
        match self.bars.iter().find(|b| b.t0 <= now && now < b.t1) {
            None => (now, Handover { beat: 60.0 / p.composer.tempo(), tones: None }),
            Some(bar) => {
                let t = if bar.t1 - now <= TO_BAR { bar.t1 } else { bar.t0 + ((now - bar.t0) / bar.spb - 1e-6).ceil() * bar.spb };
                (t, Handover { beat: bar.spb, tones: Some(bar.tones) })
            }
        }
    }

    fn note(&mut self, s: &mut Sampler, t: f64, midi: f64, dur: f64, vel: f64, hand: Hand) {
        s.note(midi, vel, t, if hand == Hand::Lh { -0.2 } else { 0.15 }, t + dur);
        // kept in time order (an answer may come between notes scheduled ahead)
        let i = self.onsets.iter().rposition(|o| o.t <= t).map_or(0, |i| i + 1);
        self.onsets.insert(i, Onset { t, vel, band: if midi < LOW { 0 } else if midi < HIGH { 1 } else { 2 } });
    }

    /// the notes as light at audio time `heard`: each a swell that rises in a moment and dies away, louder notes more;
    /// per band (bass, middle, high) and all of them (0 … 1.5 each)
    pub fn swell(&mut self, heard: f64, out: &mut [f64; 4]) {
        let gone = self.onsets.iter().take_while(|o| o.t < heard - SWELL_KEEP).count();
        self.onsets.drain(..gone);
        *out = [0.0; 4];
        for n in &self.onsets {
            let dt = heard - n.t;
            if dt < 0.0 {
                break;
            }
            let s = (n.vel / SWELL_VEL) * (1.0 - (-dt / SWELL_RISE).exp()) * (-dt / SWELL_FADE).exp();
            out[n.band] += s;
            out[3] += s;
        }
        // a soft ceiling: chords and quick runs swell more, never without end
        for x in out.iter_mut() {
            *x = 1.5 * (1.0 - (-*x / 1.5).exp());
        }
    }

    /// the strongest chord struck as heard between `from` and `to` (at most a quarter second back), as its accent
    /// over the chords' running mean, 0 if none was; ask with `from` the last call's `to`
    pub fn accent(&mut self, from: f64, to: f64) -> f64 {
        let from = from.max(to - 0.25);
        let mut most: f64 = 0.0;
        let on = &self.onsets;
        for i in 0..on.len() {
            let o = &on[i];
            if o.t > to {
                break;
            }
            // a chord starts where no note came just before it
            if o.t <= from || (i > 0 && o.t - on[i - 1].t < ACCENT_GAP) {
                continue;
            }
            let sum: f64 = on[i..].iter().take_while(|x| x.t - o.t < ACCENT_GAP).map(|x| x.vel).sum();
            most = most.max(sum / self.chord_mean);
            self.chord_mean += (sum - self.chord_mean) * ACCENT_EASE;
        }
        most
    }

    /// a mushroom comes up at audio time t: the piano answers with the chord sounding then, rolled up high and held
    pub fn answer(&mut self, t: f64) {
        let Some(tones) = self.bars.iter().find(|b| b.t0 <= t && t < b.t1).map(|b| b.tones) else { return };
        let Some(mut p) = self.piece.take() else { return };
        for (i, m) in answer_pitches(&tones).into_iter().enumerate() {
            let i = i as f64;
            self.note(&mut p.sampler, t + ANSWER_ROLL * i, m, ANSWER_HOLD - ANSWER_ROLL * i, ANSWER_VEL - 0.02 * i, Hand::Rh);
        }
        self.piece = Some(p);
    }

    /// the tempo playing (bpm), none while no piece is
    pub fn tempo(&self) -> Option<f64> {
        self.piece.as_ref().map(|p| p.composer.tempo())
    }

    /// schedules every bar that starts within AHEAD seconds; call often
    pub fn tick(&mut self) {
        let now = self.ctx.current_time();
        self.ended.retain(|(until, _)| *until > now);
        let Some(mut p) = self.piece.take() else { return };
        // fallen far behind (the context was suspended): pick up from now instead of rushing through the backlog
        if p.next < now - 0.5 {
            p.next = now + 0.1;
        }
        while p.next < now + AHEAD {
            let bar = p.composer.next();
            let spb = (60.0 / bar.bpm) * bar.stretch;
            let t = p.next;
            // the pedal first: the notes let go in the bar hear it
            for e in &bar.pedal {
                p.sampler.pedal(e.down, t + e.beat * spb);
            }
            for n in &bar.notes {
                self.note(&mut p.sampler, t + n.beat * spb, n.midi, n.dur * spb, n.vel, n.hand);
            }
            p.next = t + bar.beats * spb;
            self.bars.push(BarLog { t0: t, t1: p.next, spb, tones: bar.tones, chord: bar.chord });
            let gone = self.bars.iter().take_while(|b| b.t1 < now - 1.0).count();
            self.bars.drain(..gone);
        }
        self.piece = Some(p);
        // swell() trims them too, but nothing calls it while muted
        let gone = self.onsets.iter().take_while(|o| o.t < now - SWELL_KEEP - 1.0).count();
        self.onsets.drain(..gone);
    }

    /// the piece playing ends: what sounds rings out; nothing new until play()
    pub fn rest(&mut self) {
        if let Some(p) = self.piece.take() {
            let now = self.ctx.current_time();
            self.end(p, now, RING);
        }
    }

    /// a piece ends at audio time `at`: the notes scheduled after it never sound, the ones sounding ring out
    fn end(&mut self, mut p: Piece, at: f64, ring: f64) {
        let t = self.ctx.current_time().max(at - LOOSE);
        p.sampler.cancel(t);
        // the cancelled notes never sound: no light for them either, and no answer in a bar that won't come
        self.onsets.retain(|n| n.t <= t);
        self.bars.retain(|b| b.t0 <= t);
        for b in &mut self.bars {
            b.t1 = b.t1.min(at);
        }
        p.sampler.hush(at, ring);
        self.ended.push((at + ring + 1.0, p));
    }
}

impl Drop for Piece {
    fn drop(&mut self) {
        self.sampler.out().disconnect();
    }
}
