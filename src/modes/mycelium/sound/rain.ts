// The rain's sound, made rather than recorded (the recordings found were rain on roofs, tents and city yards), so it
// follows the forest's rain from a drizzle to a downpour without a seam, and what it falls on. Four layers:
//   hiss     the wash of countless far drops: noise, its top opening as the rain grows
//   patter   drops on the leaves near by: textures of short ringing taps (wind.ts addTick), sparse and dense ones
//            crossfaded by the rain's strength, one pair per side; less of it under bare crowns
//   thuds    fat drops on the litter: duller, lower taps; more of them where the crowns are bare
//   drips    after the rain, while everything is wet: single fat drops falling from the crowns now and then, more in
//            a gust (one shakes them loose, in the rain too)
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

/** a raindrop on a leaf: a short bright tap; on the litter: duller and lower; a drip from the crown onto a leaf: a
 * fuller tap, ringing a little longer */
export const DROPS: Record<'tap' | 'thud' | 'drip', Tick> = {
  tap: { len: [0.0005, 0.002], f: [1800, 7000], q: [3, 9], amp: 0.9, skew: 2 },
  thud: { len: [0.002, 0.006], f: [400, 1600], q: [1, 2.5], amp: 0.8, skew: 1.8 },
  drip: { len: [0.002, 0.004], f: [1400, 3600], q: [6, 12], amp: 1, skew: 0.5 },
};
/** the layers' levels at full rain (the patter's on full crowns: its sparse texture's few taps louder, a drizzle has to
 * be heard), and the drips' (each drip at its own peak 1) */
const HISS = 0.15;
const PATTER = 0.4;
const SPARSE = 2.5;
const THUD = 0.25;
const DRIP = 0.12;
/** drips a second at their most (everything soaked, no rain, full crowns), and how much more a full gust shakes loose */
const DRIPS = 2.5;
const SHAKE = 3;

export interface RainTextures {
  /** per side: the patter sparse and dense, and the thuds */
  sides: { patter: [AudioBuffer, AudioBuffer]; thuds: AudioBuffer }[];
  /** single drips, to pick from */
  drips: AudioBuffer[];
}

const buffer = (d: Float32Array<ArrayBuffer>): AudioBuffer => {
  const b = new AudioBuffer({ length: d.length, sampleRate: RATE });
  b.copyToChannel(d, 0);
  return b;
};

let textures: RainTextures | null = null;
/** made once, like the wind's (the mode makes them while the user types) */
export function rainTextures(): RainTextures {
  textures ??= {
    sides: [0, 1].map((i) => ({
      patter: [buffer(rustle(5, 90, DROPS.tap, 71 + i)), buffer(rustle(4, 1100, DROPS.tap, 81 + i))],
      thuds: buffer(rustle(6, 70, DROPS.thud, 91 + i)),
    })),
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
  private hiss: { lp: BiquadFilterNode; g: GainNode };
  /** per side: sparse patter, dense patter, thuds */
  private sides: [GainNode, GainNode, GainNode][];
  private srcs: AudioScheduledSourceNode[] = [];
  private r = rng(13);
  private lastT = 0;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: AudioNode,
  ) {
    const tex = rainTextures();
    const loop = (b: AudioBuffer) => {
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.loop = true;
      s.start(0, Math.random() * b.duration);
      this.srcs.push(s);
      return s;
    };
    const gain = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      return g;
    };
    const filter = (type: BiquadFilterType, f: number) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      return b;
    };
    // the hiss: white noise from two places in its loop, one a side, so it is wide
    const lp = filter('lowpass', 2000);
    const hg = gain();
    const hp = filter('highpass', 400);
    hp.connect(lp).connect(hg).connect(out);
    for (const p of [-0.5, 0.5]) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = p;
      loop(windTextures().grain).connect(pan).connect(hp);
    }
    this.hiss = { lp, g: hg };
    this.sides = [-0.7, 0.7].map((p, i) => {
      const pan = ctx.createStereoPanner();
      pan.pan.value = p;
      pan.connect(out);
      const t = tex.sides[i]!;
      const layer = (b: AudioBuffer) => {
        const g = gain();
        loop(b).connect(g).connect(pan);
        return g;
      };
      return [layer(t.patter[0]), layer(t.patter[1]), layer(t.thuds)];
    });
  }

  /** once a frame: eases toward `w` (tau: seconds, how quickly it follows) */
  set(w: RainNow, tau = 0.6): void {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.5, Math.max(0, t - this.lastT));
    this.lastT = t;
    const ease = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, tau);
    const r = w.rain;
    ease(this.hiss.g.gain, HISS * Math.pow(r, 1.3));
    ease(this.hiss.lp.frequency, 1500 + 6000 * r);
    // the dense patter takes over as it pours
    const dense = Math.min(1, Math.max(0, (r - 0.15) / 0.55));
    const leaves = 0.35 + 0.65 * w.leafy;
    for (const [sparse, full, thuds] of this.sides) {
      ease(sparse.gain, PATTER * SPARSE * leaves * Math.sqrt(r) * (1 - dense));
      ease(full.gain, PATTER * leaves * r * dense);
      ease(thuds.gain, THUD * Math.pow(r, 1.2) * (1.2 - 0.6 * w.leafy));
    }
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
    s.connect(g).connect(pan).connect(this.out);
    s.start(t);
    s.onended = () => pan.disconnect();
  }

  stop(): void {
    for (const s of this.srcs) s.stop();
  }
}
