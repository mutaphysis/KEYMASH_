// The rain's sound, made rather than recorded (the recordings found were rain on roofs, tents and city yards), so it
// follows the forest's rain from a drizzle to a downpour without a seam, and what it falls on. Its layers:
//   hiss     the wash of countless far drops: noise in four bands, each wandering in loudness on its own (a random
//            walk), so the curtain of rain breathes and shifts in colour; brighter as the rain grows
//   patter   drops on the leaves near by, loud and wide: textures of short taps (wind.ts addTick) with clusters (a
//            leaf letting go of what it gathered: a burst of drops), sparse and dense crossfaded by the rain's strength,
//            one pair per side; less of it under bare crowns
//   far      the same further off: dense, quieter, narrower, duller
//   thuds    fat drops on the litter: duller, lower taps; more of them where the crowns are bare
//   drips    after the rain, while everything is wet: single fat drops falling from the crowns now and then, more in
//            a gust (one shakes them loose, in the rain too)
// The drops pass a lowpass (soft, not tinny: SleepSounds' ceiling) and a few short early reflections (the trunks around:
// space without a reverb's wash); the whole of it swells slowly, a long swell and a quicker breath.
// After procedural rain elsewhere (user, 3 Dec: "needs a bit of variation"): SleepSounds' rain worklet (banded bed with
// random walks, slow LFOs, clustered drops, near and far lanes, early reflections), Farnell's Designing Sound (layers
// of pulses), and the Raindrop-Generator's layers (high and mid drops over noise).
// It plays into the node it is given and is set once a frame; every change is eased by the audio clock.
import { RATE, addTick, rng, rustle, windTextures } from './wind';
import type { Tick } from './wind';

/** what the rain sounds like now: how hard it falls (0 … 1), how wet the forest is (0 … 1: drips), how leafy the
 * crowns are (0 bare … 1 full), how strongly the wind blows (0 … 1: a gust shakes drops loose) */
export interface RainNow {
  rain: number;
  wet: number;
  leafy: number;
  gust: number;
}

/** a raindrop on a leaf: a short tap, mid-high (SleepSounds' leaves ring at 0.65 … 1.65 kHz, the Raindrop-Generator's
 * at 1 … 2 kHz; higher ones ticked); on the litter: duller and lower; a drip from the crown onto a leaf: a fuller tap,
 * ringing a little longer */
export const DROPS: Record<'tap' | 'thud' | 'drip', Tick> = {
  tap: { len: [0.001, 0.003], f: [900, 3500], q: [3, 8], amp: 0.9, skew: 2 },
  thud: { len: [0.002, 0.006], f: [400, 1600], q: [1, 2.5], amp: 0.8, skew: 1.8 },
  drip: { len: [0.002, 0.004], f: [1400, 3600], q: [6, 12], amp: 1, skew: 0.5 },
};
/** the layers' levels at full rain (the patter's on full crowns: its sparse texture's few taps louder, a drizzle has to
 * be heard), and the drips' (each drip at its own peak 1): about as loud as the wind, under the piano even in a downpour
 * (user, 3 Dec) */
const HISS = 0.038;
const PATTER = 0.11;
const SPARSE = 2.5;
const FAR = 0.075;
const THUD = 0.063;
const DRIP = 0.1;
/** the rain's strength up to which the noisy layers grow (past it, a downpour is more drops) */
const STEADY = 0.5;
/** drips a second at their most (everything soaked, no rain, full crowns), and how much more a full gust shakes loose */
const DRIPS = 2.5;
const SHAKE = 3;
/** the hiss's bands (SleepSounds): centre (Hz), Q, level, and how far its random walk takes it either way */
const BANDS = [
  { f: 430, q: 0.45, level: 1, depth: 0.22 },
  { f: 1400, q: 0.5, level: 0.95, depth: 0.34 },
  { f: 4200, q: 0.55, level: 0.55, depth: 0.42 },
  { f: 8200, q: 0.6, level: 0.2, depth: 0.45 },
];
/** a band's walk: how far it steps (per square root of a second), and how quickly its level follows (s) */
const WALK = 0.5;
const WALK_EASE = 0.4;
/** the whole rain's slow breathing: a long swell (period s, depth), a slower and a quicker wave */
const SWELL = [
  { period: 90, depth: 0.25 },
  { period: 16.7, depth: 0.18 },
  { period: 2, depth: 0.05 },
];
/** clusters of drops in the patter: a second at the rain's fullest, drops each (2 … 16), apart (s, mostly short) */
const CLUSTERS = 3;
const CLUSTER = [2, 16] as const;
const CLUSTER_GAP = [0.006, 0.04] as const;
/** the early reflections per side (ms, level): the trunks around (SleepSounds' taps), and how much of the drops they get */
const ECHOES: [number, number][][] = [
  [
    [11, 0.55],
    [19, 0.42],
    [31, 0.32],
    [47, 0.24],
    [66, 0.17],
    [89, 0.11],
  ],
  [
    [13.1, 0.55],
    [17.3, 0.42],
    [29.1, 0.32],
    [51.2, 0.24],
    [63.1, 0.17],
    [93, 0.11],
  ],
];
const ECHO = 0.35;

export interface RainTextures {
  /** per side: the patter sparse and dense, the thuds; and the far patter */
  sides: { patter: [AudioBuffer, AudioBuffer]; thuds: AudioBuffer }[];
  far: AudioBuffer;
  /** single drips, to pick from */
  drips: AudioBuffer[];
}

const buffer = (d: Float32Array<ArrayBuffer>): AudioBuffer => {
  const b = new AudioBuffer({ length: d.length, sampleRate: RATE });
  b.copyToChannel(d, 0);
  return b;
};

/** patter: `rustle`'s taps, and clusters of them on top (`clusters` a second: a burst of drops close together, the
 * gaps mostly short, a few longer) */
export function patter(sec: number, density: number, clusters: number, tick: Tick, seed: number): Float32Array<ArrayBuffer> {
  const d = rustle(sec, density, tick, seed);
  const r = rng(seed ^ 0x5bd1);
  let t = 0;
  for (;;) {
    t += -Math.log(1 - r()) / clusters;
    if (t >= sec) break;
    const n = CLUSTER[0] + Math.floor(r() * (CLUSTER[1] - CLUSTER[0] + 1));
    let at = t;
    for (let k = 0; k < n; k++) {
      addTick(d, Math.floor(at * RATE), tick, r);
      const u = r();
      at += CLUSTER_GAP[0] + (CLUSTER_GAP[1] - CLUSTER_GAP[0]) * u * u * (1 + u) * 0.5;
    }
  }
  return d;
}

let textures: RainTextures | null = null;
/** made once, like the wind's (the mode makes them while the user types) */
export function rainTextures(): RainTextures {
  textures ??= {
    sides: [0, 1].map((i) => ({
      patter: [buffer(patter(7, 90, CLUSTERS * 0.4, DROPS.tap, 71 + i)), buffer(patter(5, 700, CLUSTERS, DROPS.tap, 81 + i))],
      thuds: buffer(rustle(6, 70, DROPS.thud, 91 + i)),
    })),
    far: buffer(rustle(6.3, 1600, DROPS.tap, 97)),
    drips: Array.from({ length: 12 }, (_, k) => {
      const d = new Float32Array(Math.floor(RATE * 0.12));
      addTick(d, 0, DROPS.drip, rng(101 + k));
      // its own loudness is the gain's (a sharply ringing tap comes out of the resonator faint)
      let peak = 0;
      for (const x of d) peak = Math.max(peak, Math.abs(x));
      for (let i = 0; i < d.length; i++) d[i]! /= peak || 1;
      return buffer(d);
    }),
  };
  return textures;
}

export class RainVoice {
  /** the hiss: per side, per band, its gain and where its walk is */
  private bands: { g: GainNode; walk: number }[][];
  private hiss: GainNode;
  /** per side: sparse patter, dense patter, thuds */
  private sides: [GainNode, GainNode, GainNode][];
  private far: GainNode;
  /** the drops' ceiling, and where drips go (through it, and its reflections) */
  private ceiling: BiquadFilterNode;
  private drops: GainNode;
  private srcs: AudioScheduledSourceNode[] = [];
  /** every node it made, let go of when it stops (a new voice comes each RUN) */
  private nodes: AudioNode[] = [];
  private r = rng(13);
  private lastT = 0;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: AudioNode,
  ) {
    const tex = rainTextures();
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    const loop = (b: AudioBuffer) => {
      const s = keep(ctx.createBufferSource());
      s.buffer = b;
      s.loop = true;
      s.start(0, Math.random() * b.duration);
      this.srcs.push(s);
      return s;
    };
    const gain = (v = 0) => {
      const g = keep(ctx.createGain());
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
      const b = keep(ctx.createBiquadFilter());
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const panner = (p: number) => {
      const s = keep(ctx.createStereoPanner());
      s.pan.value = p;
      return s;
    };

    // the hiss: white noise from two places in its loop, one a side, each in four bands of its own
    this.hiss = gain();
    this.hiss.connect(out);
    this.bands = [-0.6, 0.6].map((p) => {
      const pan = panner(p);
      pan.connect(this.hiss);
      const src = loop(windTextures().grain);
      return BANDS.map((b) => {
        const g = gain();
        src
          .connect(filter('bandpass', b.f, b.q))
          .connect(g)
          .connect(pan);
        return { g, walk: 0 };
      });
    });

    // the drops: under a ceiling, dry and through the reflections
    this.drops = gain(1);
    this.ceiling = filter('lowpass', 2600, 0.5);
    this.drops.connect(this.ceiling).connect(out);
    const echoIn = gain(ECHO);
    this.ceiling.connect(echoIn);
    ECHOES.forEach((taps, side) => {
      const pan = panner(side ? 1 : -1);
      pan.connect(out);
      for (const [ms, level] of taps) {
        const d = keep(ctx.createDelay(0.2));
        d.delayTime.value = ms / 1000;
        echoIn.connect(d).connect(gain(level)).connect(pan);
      }
    });
    this.sides = [-0.75, 0.75].map((p, i) => {
      const pan = panner(p);
      pan.connect(this.drops);
      const t = tex.sides[i]!;
      const layer = (b: AudioBuffer) => {
        const g = gain();
        loop(b).connect(g).connect(pan);
        return g;
      };
      return [layer(t.patter[0]), layer(t.patter[1]), layer(t.thuds)];
    });
    // the far patter: narrow, duller
    this.far = gain();
    loop(tex.far).connect(filter('lowpass', 1800)).connect(this.far).connect(panner(0.15)).connect(this.drops);
  }

  /** once a frame: eases toward `w` (tau: seconds, how quickly it follows) */
  set(w: RainNow, tau = 0.6): void {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.5, Math.max(0, t - this.lastT));
    this.lastT = t;
    const ease = (p: AudioParam, v: number, k = tau) => p.setTargetAtTime(v, t, k);
    const r = w.rain;
    // the slow breathing of it all
    const breath = SWELL.reduce((s, { period, depth }) => s * (1 + depth * Math.sin((2 * Math.PI * t) / period)), 1);
    // the noisy layers (the hiss, the far patter) grow up to a steady rain and hardly past it: a downpour is more drops,
    // not more noise (user, 3 Dec: very hard rain sounded overly noisy)
    const wash = Math.min(r, STEADY) + 0.25 * Math.max(0, r - STEADY);
    ease(this.hiss.gain, HISS * Math.pow(wash / STEADY, 1.3) * STEADY * breath);
    // each band wanders on its own; the high ones come in as it pours
    const step = WALK * Math.sqrt(dt);
    for (const side of this.bands)
      side.forEach((b, k) => {
        const band = BANDS[k]!;
        b.walk = Math.max(-band.depth, Math.min(band.depth, b.walk + (this.r() * 2 - 1) * step));
        const bright = k < 2 ? 1 : k === 2 ? 0.5 + 0.5 * wash : 0.3 + 0.3 * wash;
        ease(b.g.gain, band.level * bright * (1 + b.walk), WALK_EASE);
      });
    // the dense patter takes over as it pours; the drops' ceiling opens a little with it
    const dense = Math.min(1, Math.max(0, (r - 0.15) / 0.55));
    const leaves = 0.35 + 0.65 * w.leafy;
    for (const [sparse, full, thuds] of this.sides) {
      ease(sparse.gain, PATTER * SPARSE * leaves * Math.sqrt(r) * (1 - dense) * breath);
      ease(full.gain, PATTER * leaves * r * dense * breath);
      ease(thuds.gain, THUD * Math.pow(r, 1.2) * (1.2 - 0.6 * w.leafy));
    }
    ease(this.far.gain, FAR * leaves * wash * breath);
    ease(this.ceiling.frequency, 2600 + 2400 * r);
    // drips: from wet crowns, more in a gust; masked by the rain while it falls hard
    const rate = DRIPS * w.wet * (0.3 + 0.7 * w.leafy) * (1 + SHAKE * w.gust * w.gust) * (1 - 0.8 * Math.min(1, r * 2));
    if (this.r() < rate * dt) this.drip(t + this.r() * 0.05);
  }

  /** one drip: a picked drop, somewhere left or right, a little higher or lower, louder or softer */
  private drip(t: number): void {
    const ctx = this.ctx;
    const tex = rainTextures();
    const s = ctx.createBufferSource();
    s.buffer = tex.drips[Math.floor(this.r() * tex.drips.length)]!;
    s.playbackRate.value = 0.85 + this.r() * 0.35;
    const g = ctx.createGain();
    g.gain.value = DRIP * (0.3 + 0.7 * this.r());
    const pan = ctx.createStereoPanner();
    pan.pan.value = this.r() * 1.8 - 0.9;
    s.connect(g).connect(pan).connect(this.drops);
    s.start(t);
    s.onended = () => pan.disconnect();
  }

  /** stops at once, its graph let go of (sound.ts fades the bus out first) */
  stop(): void {
    for (const s of this.srcs) s.stop();
    for (const n of this.nodes) n.disconnect();
  }
}
