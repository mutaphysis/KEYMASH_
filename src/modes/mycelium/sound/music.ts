// MYCELIUM_'s piano: the composer (composer.ts) played on the Salamander's three soft layers (piano/, packed by
// scripts/sound/pack.ts) through the tone found in the sound lab: a felt lowpass and a warm made room. A piece per
// slice of forest: the director's journey fades the old one out, the next forest brings its own (its seed: the text
// and the slice), so moving on through the forest is moving through a playlist that never repeats.
import { Sampler, SOFT_PIANO, loadSampleSet } from '../../../engine/sampler';
import type { SampleSet } from '../../../engine/sampler';
import { roomImpulse } from '../../../engine/room';
import { Composer } from './composer';
import type { Season } from './composer';
import piano from './piano/piano.json';

const URLS = import.meta.glob<string>('./piano/*.m4a', { eager: true, query: '?url', import: 'default' });

/** the tone set in the lab (scripts/sound/picks.json): the felt's cutoff, the room's share, soft notes' darkness,
 * the hammer's softening and the damper */
const TONE = { felt: 3200, room: 0.32, dark: 700, attack: 0.006, release: 0.35 };
/** seconds of music scheduled ahead of the audio clock: frames may stall (or a hidden tab slow them) that long */
const AHEAD = 2;
/** seconds an old piece takes to fade when the next one starts */
const FADE = 3;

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
      notes: Object.fromEntries(Object.entries(l.notes).map(([m, f]) => [m, URLS[`./piano/${f}`]!])),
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

export class Music {
  /** the music's level (the mood's), into the felt and the room */
  readonly level: GainNode;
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
   * time of day at its next phrase), else a new one, the old fading out */
  play(seed: number, season: Season, night: number): void {
    if (!this.set) return;
    const p = this.piece;
    if (p && p.seed === seed) {
      p.composer.season = season;
      p.composer.night = night;
      return;
    }
    if (p) this.fade(p);
    const out = this.ctx.createGain();
    out.connect(this.level);
    const sampler = new Sampler(this.ctx, out, { ...SOFT_PIANO, dark: TONE.dark, attack: TONE.attack, release: TONE.release });
    sampler.use(this.set);
    this.piece = { seed, composer: new Composer(seed, season, night), sampler, out, next: this.ctx.currentTime + 0.3 };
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
      for (const n of bar.notes)
        p.sampler.noteOn(n.midi, n.vel, t + n.beat * spb, n.hand === 'lh' ? -0.2 : 0.15).release(t + (n.beat + n.dur) * spb);
      for (const e of bar.pedal) p.sampler.pedal(e.down, t + e.beat * spb);
      p.next = t + bar.beats * spb;
    }
  }

  /** the piece playing fades out; nothing new until play() */
  stop(): void {
    if (this.piece) this.fade(this.piece);
    this.piece = null;
  }

  private fade(p: Piece): void {
    const t = this.ctx.currentTime;
    p.out.gain.setTargetAtTime(0, t, FADE / 4);
    setTimeout(() => p.out.disconnect(), (FADE + AHEAD + 1) * 1000);
  }
}
