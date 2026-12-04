// Crickets on warm nights: they sing when the fireflies are out (layers/fireflies.ts fliesOut: from dusk, late spring
// through summer, none in rain or snow), and fall silent in a strong wind. Made, not recorded, so each forest has its
// own field of them, never a loop heard:
//   field crickets   each chirping on its own pitch (4 … 5.2 kHz) and beat: three to five short pulses a chirp, two
//                    or three chirps a second, the pulses falling a little in pitch (a wing's file and scraper)
//   tree crickets    lower (2.6 … 3.2 kHz), a soft trill of pulses running on for seconds, the warm night's hum
// Each sings in bouts and pauses on its own, placed left to right and near to far; as the season cools they sing
// slower and lower (a cricket's song follows the warmth, Dolbear's law). All through a soft open-air reverb.
// Like the wind and the rain it plays into the node it is given, is set once a frame and eases by the audio clock.
import { RATE, rng } from './wind';
import { roomImpulse } from '../../../engine/room';

/** how many crickets are out now (0 … 1: the fireflies' night), how warm it is (0 cool, the season's edge … 1 a
 * summer night), how strongly the wind blows (0 … 1: a strong one silences them) */
export interface CricketsNow {
  out: number;
  warm: number;
  wind: number;
}

/** one cricket's song: its pitch (Hz), its pulses (s: length and gap), how many a chirp (0: a trill that runs on)
 * and how often it chirps (s) */
export interface Song {
  f: number;
  pulse: number;
  gap: number;
  pulses: number;
  period: number;
}

/** how loud a full field of them is (under the calm wind: their song sits where the ear hears best), near ones
 * louder, and what share goes to the reverb */
const LEVEL = 0.0209;
const ROOM = 0.35;
/** bouts: seconds a cricket sings, then pauses (each drawn between), and how quickly it starts and stops */
const BOUT = [5, 24] as const;
const PAUSE = [1.5, 9] as const;
const ONSET = 0.4;
/** how much slower and lower at the season's cool edge (warm 0) than on a summer night */
const COOL = 0.82;
/** a wind this strong (0 … 1, at the view's edges: mood.ts) starts to silence them, and this strong does */
const HUSH = [0.2, 0.5] as const;
/** the reverb: outdoors, open, the highs dying in the air */
const AIR = { length: 2.2, decay: 4, damp: 0.55, predelay: 0.03 };

/** the crickets in a field: field crickets and tree crickets, with their places (pan, distance 0 near … 1 far) */
const FIELD: { kind: 'chirp' | 'trill'; pan: number; far: number; seed: number }[] = [
  { kind: 'chirp', pan: -0.6, far: 0.2, seed: 11 },
  { kind: 'chirp', pan: 0.45, far: 0.35, seed: 12 },
  { kind: 'chirp', pan: 0.85, far: 0.7, seed: 13 },
  { kind: 'chirp', pan: -0.25, far: 0.6, seed: 14 },
  { kind: 'chirp', pan: -0.9, far: 0.9, seed: 15 },
  { kind: 'chirp', pan: 0.15, far: 1, seed: 16 },
  { kind: 'trill', pan: 0.6, far: 0.55, seed: 21 },
  { kind: 'trill', pan: -0.5, far: 0.85, seed: 22 },
];

/** a song drawn for a kind of cricket */
export function songOf(kind: 'chirp' | 'trill', seed: number): Song {
  const r = rng(seed * 7919 + 1);
  const span = (a: number, b: number) => a + r() * (b - a);
  return kind === 'chirp'
    ? { f: span(4000, 5200), pulse: span(0.011, 0.017), gap: span(0.012, 0.02), pulses: 3 + Math.floor(r() * 3), period: span(0.3, 0.48) }
    : { f: span(2600, 3200), pulse: span(0.012, 0.016), gap: span(0.006, 0.01), pulses: 0, period: 0 };
}

/**
 * A cricket's song as a loop of `sec` seconds (pure): its chirps on their beat a little unsteady (the loop's seam on
 * the beat), or its trill with a slow swell; each pulse a tone falling a few per cent, with a second harmonic (the
 * buzz), its edges rounded.
 */
export function song(s: Song, sec: number, seed: number, rate = RATE): Float32Array<ArrayBuffer> {
  const n = Math.floor(rate * sec);
  const d = new Float32Array(n);
  const r = rng(seed);
  const pulse = (start: number, amp: number) => {
    const len = Math.floor(s.pulse * (0.9 + 0.2 * r()) * rate);
    const edge = Math.max(1, Math.floor(0.0015 * rate));
    const f = s.f * (0.99 + 0.02 * r());
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      ph += (2 * Math.PI * f * (1 - 0.04 * k)) / rate;
      const env = Math.min(1, i / edge, (len - i) / edge);
      const e = env * env * (3 - 2 * env);
      // wrapped, so a pulse at the loop's end goes on at its start
      const j = (start + i) % n;
      d[j]! += amp * e * (Math.sin(ph) + 0.15 * Math.sin(2 * ph + 0.6));
    }
  };
  const step = s.pulse + s.gap;
  if (s.pulses > 0) {
    const chirps = Math.max(1, Math.round(sec / s.period));
    const period = sec / chirps;
    for (let c = 0; c < chirps; c++) {
      const at = c * period + (r() - 0.5) * 0.08 * period;
      const amp = 0.75 + 0.25 * r();
      for (let p = 0; p < s.pulses; p++) {
        // the first pulse a little softer, the chirp swelling in
        const a = amp * (p === 0 ? 0.7 : 1);
        pulse(Math.floor(((at + p * step + sec) % sec) * rate), a);
      }
    }
  } else {
    const pulses = Math.max(1, Math.round(sec / step));
    const each = sec / pulses;
    for (let p = 0; p < pulses; p++) {
      const swell = 0.75 + 0.25 * Math.sin((2 * Math.PI * p) / pulses + seed);
      pulse(Math.floor(p * each * rate), swell * (0.9 + 0.1 * r()));
    }
  }
  let peak = 0;
  for (const x of d) peak = Math.max(peak, Math.abs(x));
  for (let i = 0; i < n; i++) d[i]! /= peak || 1;
  return d;
}

let textures: AudioBuffer[] | null = null;
/** made once, like the wind's: a loop per cricket of the field, their lengths apart so they never line up again */
export function cricketTextures(): AudioBuffer[] {
  textures ??= FIELD.map((c, i) => {
    const d = song(songOf(c.kind, c.seed), 4.1 + 0.73 * i, c.seed);
    const b = new AudioBuffer({ length: d.length, sampleRate: RATE });
    b.copyToChannel(d, 0);
    return b;
  });
  return textures;
}

export class CricketVoice {
  private crickets: { src: AudioBufferSourceNode; g: GainNode; level: number; singing: boolean; until: number }[];
  private out: GainNode;
  /** every node it made, let go of when it stops (a new voice comes each RUN, its room made again) */
  private nodes: AudioNode[] = [];
  private r = rng(29);

  constructor(
    readonly ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    const tex = cricketTextures();
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    this.out = keep(ctx.createGain());
    this.out.gain.value = 0;
    this.out.connect(out);
    const room = keep(ctx.createConvolver());
    room.buffer = roomImpulse(ctx, AIR, 7);
    const wet = keep(ctx.createGain());
    wet.gain.value = ROOM;
    room.connect(wet).connect(this.out);
    const t = ctx.currentTime;
    this.crickets = FIELD.map((c, i) => {
      const src = keep(ctx.createBufferSource());
      src.buffer = tex[i]!;
      src.loop = true;
      const g = keep(ctx.createGain());
      g.gain.value = 0;
      const pan = keep(ctx.createStereoPanner());
      pan.pan.value = c.pan;
      src.connect(g).connect(pan);
      pan.connect(this.out);
      pan.connect(room);
      src.start(t, Math.random() * src.buffer.duration);
      // near ones louder (and the far ones a little more in the reverb's air than in front)
      const level = (1 - 0.7 * c.far) * (c.kind === 'trill' ? 0.5 : 1);
      // the first ones start within a moment or two, not a whole pause in
      return { src, g, level, singing: false, until: t + this.r() * 2 };
    });
  }

  set(w: CricketsNow, tau = 1.5): void {
    const t = this.ctx.currentTime;
    const span = (a: readonly [number, number]) => a[0] + this.r() * (a[1] - a[0]);
    const hush = Math.min(1, Math.max(0, (w.wind - HUSH[0]) / (HUSH[1] - HUSH[0])));
    const out = w.out * (1 - hush);
    this.out.gain.setTargetAtTime(LEVEL * out, t, tau);
    const rate = COOL + (1 - COOL) * w.warm;
    for (const c of this.crickets) {
      c.src.playbackRate.setTargetAtTime(rate, t, tau * 2);
      if (t < c.until) continue;
      // a bout ends, or a pause: fewer sing as they come out (a few at dusk, the whole field by full night)
      c.singing = !c.singing && this.r() < 0.25 + 0.75 * out;
      c.until = t + span(c.singing ? BOUT : PAUSE);
      c.g.gain.setTargetAtTime(c.singing ? c.level : 0, t, ONSET);
    }
  }

  /** stops at once, its graph let go of (sound.ts fades the bus out first) */
  stop(): void {
    for (const c of this.crickets) c.src.stop();
    for (const n of this.nodes) n.disconnect();
  }
}
