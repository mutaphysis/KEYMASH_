// MYCELIUM_'s piano: the composer (composer.ts) played on the Salamander's three soft layers (piano/, packed by
// scripts/sound/pack.ts) through the tone found in the sound lab: a felt lowpass and a warm made room. A piece per
// slice of forest: the director's journey fades the old one out, the next forest brings its own (its seed: the text
// and the slice), so moving on through the forest is moving through a playlist that never repeats.
import { Sampler, SOFT_PIANO, loadSampleSet } from '../../../engine/sampler';
import type { SampleSet } from '../../../engine/sampler';
import { roomImpulse } from '../../../engine/room';
import { Composer, bridge } from './composer';
import type { Handover, Style } from './composer';
import piano from './piano/piano.json';

/** the tone set in the lab (scripts/sound/picks.json): the felt's cutoff, the room's share, soft notes' darkness,
 * the hammer's softening and the damper */
const TONE = { felt: 3200, room: 0.32, dark: 700, attack: 0.006, release: 0.35 };
/** seconds of music scheduled ahead of the audio clock: frames may stall (or a hidden tab slow them) that long */
const AHEAD = 2;
/** a journey shorter than this (seconds left to its landing) gets no bridge: the next piece just starts */
const MIN_BRIDGE = 2.5;
/** seconds the last notes of a piece take to ring out when it ends */
const RING = 2.5;
/** a piece handing over to a bridge plays to its bar line if that comes within this many seconds, else to its next
 * beat (stopping at any moment, off the beat, sounded wrong: user, 3 Dec) */
const TO_BAR = 1.5;
/** seconds its last notes take to fade under the bridge: a pedal let up slowly, so its chord doesn't blur the next */
const HAND_RING = 0.9;
/** notes are placed a little loose (composer.ts): one meant for the handover's beat may start this early */
const LOOSE = 0.03;

/** the rate the piano is decoded at: everything it plays passes the felt (TONE.felt) and nothing above half of this
 * is heard, and at half of 44.1 kHz its eight minutes of stereo take 85 MB of memory instead of 170 */
const DECODE_RATE = 22050;

/** the piano's bytes (piano.json: written with it), for the loading bar before its download starts */
export const PIANO_BYTES = piano.bytes;

export type Progress = (loaded: number, total: number) => void;
let pending: Promise<SampleSet> | null = null;
let loaded = 0;
const listeners = new Set<Progress>();

/** the piano, fetched and decoded once, with no audio context needed (an offline one decodes it: the buffers play in
 * any context), so it can load as soon as the mode opens; `onProgress` hears its bytes come in. A failed download is
 * tried again next time */
export function loadPiano(onProgress?: Progress): Promise<SampleSet> {
  if (onProgress) {
    listeners.add(onProgress);
    onProgress(loaded, piano.bytes);
  }
  pending ??= download().catch((e: unknown) => {
    pending = null;
    loaded = 0;
    throw e;
  });
  const p = pending;
  if (onProgress) void p.finally(() => listeners.delete(onProgress)).catch(() => {});
  return p;
}

function download(): Promise<SampleSet> {
  // here, not at the top: the tests load this module under bun, which has no import.meta.glob
  const urls = import.meta.glob<string>('./piano/*.m4a', { eager: true, query: '?url', import: 'default' });
  const decoder = new OfflineAudioContext(2, 1, DECODE_RATE);
  const bytes = async (url: string): Promise<ArrayBuffer> => {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
    // read as a stream to count bytes as they arrive
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded = Math.min(piano.bytes, loaded + value.length);
      for (const l of listeners) l(loaded, piano.bytes);
    }
    return new Blob(chunks as BlobPart[]).arrayBuffer();
  };
  return loadSampleSet(
    decoder,
    piano.layers.map((l) => ({
      upTo: l.upTo,
      notes: Object.fromEntries(Object.entries(l.notes).map(([m, f]) => [m, urls[`./piano/${f}`]!])),
    })),
    piano.gain,
    bytes,
  );
}

/** a piece playing: its composer, its sampler and the gain it fades out with, and where its next bar starts */
interface Piece {
  seed: number;
  composer: Composer;
  sampler: Sampler;
  out: GainNode;
  next: number;
}

/** a piece as the lab names it: its key, season and night */
export interface PieceName {
  key: string;
  season: Style;
  night: number;
}
/** a bridge played, for the lab (times on the audio clock): when the journey asked for it, where the old piece handed
 * over (on its bar line, its next beat, or at once with no bar sounding) and on what chord, the chords it went
 * through (the last the new piece's first, peeked), when it landed */
export interface BridgeLog {
  asked: number;
  at: number;
  how: 'bar line' | 'beat' | 'at once';
  stopped: string | null;
  from: PieceName;
  to: PieceName;
  chords: { t: number; name: string }[];
  lands: number;
}
/** what the music is doing, for the lab: the piece playing, its bars scheduled (on the audio clock, their chords),
 * the last bridges (newest first) */
export interface MusicInfo {
  now: number;
  piece: (PieceName & { bpm: number }) | null;
  bars: readonly { t0: number; t1: number; chord: string; index: number; section: string; beats: number; carol?: string }[];
  bridges: readonly BridgeLog[];
}
/** how many bridges the lab's log keeps */
const LOGGED = 8;

/** seconds a note's light (onsets) takes to rise and to die away (its time constant), and how long one is kept */
const SWELL_RISE = 0.03;
const SWELL_FADE = 0.25;
const SWELL_KEEP = 3;
/** a note this loud swells the light to 1 */
const SWELL_VEL = 0.5;
/** a chord as the light reads it: the notes struck within ACCENT_GAP seconds of its first; its accent is how loud
 * they are together over the running mean of the chords before (each eases it by ACCENT_EASE; ACCENT_MEAN to start
 * from), so a quiet night piece has its strong chords as a loud summer one does (accent 1.4 came every 2.4 to 3.8 s
 * in every mood, at least 1.5 s apart) */
const ACCENT_GAP = 0.05;
const ACCENT_EASE = 0.08;
const ACCENT_MEAN = 0.3;
/** where the light's bands part (MIDI): the bass (the left hand's roots) under LOW, the tune from HIGH up */
const LOW = 50;
const HIGH = 69;
/** a mushroom's answer: its chord's tones rolled up from here (MIDI), this far apart (s), this loud, held this long */
const ANSWER_FROM = 74;
const ANSWER_ROLL = 0.09;
const ANSWER_VEL = 0.26;
const ANSWER_HOLD = 2.5;

/** a mushroom's answer to a chord's tones (root, third, fifth, seventh, ninth: Bar.tones): its fifth, root, third and
 * ninth rising from ANSWER_FROM; the seventh for a ninth a half step over the root, which grates (as the left hand
 * voices it: composer.ts voicing) */
export function answerPitches(tones: readonly number[]): number[] {
  const flat9 = (((tones[4]! - tones[0]!) % 12) + 12) % 12 === 1;
  let m = ANSWER_FROM - 1;
  return [2, 0, 1, flat9 ? 3 : 4].map((k) => {
    const pc = tones[k]! % 12;
    m += 1 + ((((pc - m - 1) % 12) + 12) % 12);
    return m;
  });
}

export class Music {
  /** the music's level (the mood's), into the felt and the room */
  readonly level: GainNode;
  /** the notes scheduled, for the light (swell): when each starts on the audio clock, how loud, its band (0 bass,
   * 1 middle, 2 high) */
  private onsets: { t: number; vel: number; band: number }[] = [];
  /** the chords' running mean loudness (accent) */
  private chordMean = ACCENT_MEAN;
  /** the bars scheduled: when each starts and ends on the audio clock, its beat (seconds), its chord's tones (a
   * mushroom's answer, a bridge's start) */
  private bars: {
    t0: number;
    t1: number;
    spb: number;
    tones: number[];
    chord: string;
    index: number;
    section: string;
    beats: number;
    carol?: string;
  }[] = [];
  private bridges: BridgeLog[] = [];
  private set: SampleSet | null = null;
  private piece: Piece | null = null;

  constructor(
    readonly ctx: AudioContext,
    out: AudioNode,
  ) {
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    const felt = ctx.createBiquadFilter();
    felt.type = 'lowpass';
    felt.Q.value = 0.4;
    felt.frequency.value = TONE.felt;
    const dry = ctx.createGain();
    dry.gain.value = 1 - TONE.room * 0.5;
    const wet = ctx.createGain();
    wet.gain.value = TONE.room * 1.4;
    const room = ctx.createConvolver();
    room.buffer = roomImpulse(ctx);
    this.level.connect(felt);
    felt.connect(dry).connect(out);
    felt.connect(room).connect(wet).connect(out);
  }

  get ready(): boolean {
    return this.set !== null;
  }

  /** the piano decoded: pieces can start */
  use(set: SampleSet): void {
    this.set = set;
  }

  /** plays the piece of `seed` in `season` at `night`: the one playing if it is that one (taking the season and the
   * time of day at its next phrase), else a new one, the old one ending. `lead`: seconds until the new one should
   * start (the director's journey lands then): the old one plays on to its bar line or its next beat, a bridge from
   * there into the new one fills the rest */
  play(seed: number, season: Style, night: number, lead = 0): void {
    if (!this.set) return;
    const p = this.piece;
    if (p && p.seed === seed) {
      p.composer.season = season;
      p.composer.night = night;
      return;
    }
    const now = this.ctx.currentTime + 0.05;
    const bridged = p && lead >= MIN_BRIDGE;
    const hand = bridged ? this.handover(p, now) : null;
    if (p) this.end(p, hand ? hand.t : this.ctx.currentTime, hand ? HAND_RING : RING);
    const out = this.ctx.createGain();
    out.connect(this.level);
    const sampler = new Sampler(this.ctx, out, { ...SOFT_PIANO, dark: TONE.dark, attack: TONE.attack, release: TONE.release });
    sampler.use(this.set);
    const composer = new Composer(seed, season, night);
    if (p && hand) {
      const b = bridge(p.composer, composer, now + lead - hand.t, hand);
      for (const n of b.notes) this.note(sampler, hand.t + n.t, n.midi, n.dur, n.vel, n.hand);
      const named = (c: Composer): PieceName => ({ key: c.keyName, season: c.season, night: c.night });
      this.bridges.unshift({
        asked: now,
        at: hand.t,
        how: hand.how,
        stopped: hand.chord,
        from: named(p.composer),
        to: named(composer),
        chords: b.chords.map((c) => ({ t: hand.t + c.t, name: c.name })),
        lands: now + lead,
      });
      this.bridges.length = Math.min(this.bridges.length, LOGGED);
    }
    this.piece = { seed, composer, sampler, out, next: bridged ? now + lead : now + 0.25 };
  }

  /** where piece p hands over to a bridge, from audio time `now` on: the bar line of the bar sounding if it comes
   * within TO_BAR, else its next beat; with that bar's beat and chord (none sounding: now, its tempo's beat) */
  private handover(p: Piece, now: number): Handover & { t: number; how: BridgeLog['how']; chord: string | null } {
    const bar = this.bars.find((b) => b.t0 <= now && now < b.t1);
    if (!bar) return { t: now, beat: 60 / p.composer.tempo, tones: null, how: 'at once', chord: null };
    const line = bar.t1 - now <= TO_BAR;
    const t = line ? bar.t1 : bar.t0 + Math.ceil((now - bar.t0) / bar.spb - 1e-6) * bar.spb;
    return { t, beat: bar.spb, tones: bar.tones, how: line ? 'bar line' : 'beat', chord: bar.chord };
  }

  /** what it is doing (the lab's read-out) */
  info(): MusicInfo {
    const c = this.piece?.composer;
    return {
      now: this.ctx.currentTime,
      piece: c ? { key: c.keyName, season: c.season, night: c.night, bpm: c.tempo } : null,
      bars: this.bars,
      bridges: this.bridges,
    };
  }

  private note(s: Sampler, t: number, midi: number, dur: number, vel: number, hand: 'lh' | 'rh'): void {
    s.noteOn(midi, vel, t, hand === 'lh' ? -0.2 : 0.15).release(t + dur);
    // kept in time order (an answer may come between notes scheduled ahead)
    let i = this.onsets.length;
    while (i > 0 && this.onsets[i - 1]!.t > t) i--;
    this.onsets.splice(i, 0, { t, vel, band: midi < LOW ? 0 : midi < HIGH ? 1 : 2 });
  }

  /** the notes as light at audio time `heard` (what is coming out of the speakers now): each a swell that rises in a
   * moment and dies away, louder notes more; into `out` per band (bass, middle, high) and all of them (0 … 1.5 each) */
  swell(heard: number, out: Float32Array): void {
    while (this.onsets.length && this.onsets[0]!.t < heard - SWELL_KEEP) this.onsets.shift();
    out.fill(0);
    for (const n of this.onsets) {
      const dt = heard - n.t;
      if (dt < 0) break;
      const s = (n.vel / SWELL_VEL) * (1 - Math.exp(-dt / SWELL_RISE)) * Math.exp(-dt / SWELL_FADE);
      out[n.band]! += s;
      out[3]! += s;
    }
    // a soft ceiling: chords and quick runs swell more, never without end
    for (let k = 0; k < 4; k++) out[k] = 1.5 * (1 - Math.exp(-out[k]! / 1.5));
  }

  /** the strongest chord struck as heard between audio times `from` and `to` (at most a quarter second back), as
   * its accent: its notes' summed velocity over the chords' running mean (1: as loud as usual), 0 if none was; each
   * chord counts once, ask with `from` the last call's `to`. Called right after swell(), which trims what is gone */
  accent(from: number, to: number): number {
    from = Math.max(from, to - 0.25);
    let most = 0;
    const on = this.onsets;
    for (let i = 0; i < on.length; i++) {
      const o = on[i]!;
      if (o.t > to) break;
      // a chord starts where no note came just before it
      if (o.t <= from || (i > 0 && o.t - on[i - 1]!.t < ACCENT_GAP)) continue;
      let sum = 0;
      for (let j = i; j < on.length && on[j]!.t - o.t < ACCENT_GAP; j++) sum += on[j]!.vel;
      most = Math.max(most, sum / this.chordMean);
      this.chordMean += (sum - this.chordMean) * ACCENT_EASE;
    }
    return most;
  }

  /** a mushroom comes up at audio time t: the piano answers with the chord sounding then, its tones rolled up high
   * and held, softly (no answer between pieces: no bar sounds then) */
  answer(t: number): void {
    const p = this.piece;
    const bar = this.bars.find((b) => b.t0 <= t && t < b.t1);
    if (!p || !bar) return;
    answerPitches(bar.tones).forEach((m, i) =>
      this.note(p.sampler, t + ANSWER_ROLL * i, m, ANSWER_HOLD - ANSWER_ROLL * i, ANSWER_VEL - 0.02 * i, 'rh'),
    );
  }

  /** the tempo playing (bpm), or null while no piece is */
  get tempo(): number | null {
    return this.piece?.composer.tempo ?? null;
  }

  /** schedules every bar that starts within AHEAD seconds; call often (each frame, and a timer for hidden tabs) */
  tick(): void {
    const p = this.piece;
    if (!p) return;
    const now = this.ctx.currentTime;
    // fallen far behind (the context was suspended): pick up from now instead of rushing through the backlog
    if (p.next < now - 0.5) p.next = now + 0.1;
    while (p.next < now + AHEAD) {
      const bar = p.composer.next();
      const spb = (60 / bar.bpm) * bar.stretch;
      const t = p.next;
      // the pedal first: the notes let go in the bar hear it
      for (const e of bar.pedal) p.sampler.pedal(e.down, t + e.beat * spb);
      for (const n of bar.notes) this.note(p.sampler, t + n.beat * spb, n.midi, n.dur * spb, n.vel, n.hand);
      p.next = t + bar.beats * spb;
      const { tones, chord, index, section, beats, carol } = bar;
      this.bars.push({ t0: t, t1: p.next, spb, tones, chord, index, section, beats, carol });
      while (this.bars.length && this.bars[0]!.t1 < now - 1) this.bars.shift();
    }
    // swell() trims them too, but nothing calls it while muted: a second's slack, as heard lies a little behind now
    while (this.onsets.length && this.onsets[0]!.t < now - SWELL_KEEP - 1) this.onsets.shift();
  }

  /** the piece playing ends: the pianist stops, what sounds rings out; nothing new until play() */
  rest(): void {
    if (this.piece) this.end(this.piece, this.ctx.currentTime, RING);
    this.piece = null;
  }

  /** a piece ends at audio time `at` (now, or where it hands over to a bridge): the notes scheduled after it never
   * sound (two pieces in two keys overlapped, user, 3 Dec), the ones sounding ring out over `ring` seconds */
  private end(p: Piece, at: number, ring: number): void {
    const t = Math.max(this.ctx.currentTime, at - LOOSE);
    p.sampler.cancel(t);
    // the cancelled notes never sound: no light for them either, and no answer in a bar that won't come
    this.onsets = this.onsets.filter((n) => n.t <= t);
    this.bars = this.bars.filter((b) => b.t0 <= t);
    // the bar it stops in ends there: a bridge on a beat came while it was still listed as sounding, and an answer
    // then rolled the old key's chord over the pivot
    for (const b of this.bars) b.t1 = Math.min(b.t1, at);
    p.sampler.hush(at, ring);
    setTimeout(() => p.out.disconnect(), (at - this.ctx.currentTime + ring + 1) * 1000);
  }
}
