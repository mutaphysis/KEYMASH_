// The wind's sound, made rather than recorded, so it can follow the one wind field (../wind.ts) that sways the
// crowns: a gust heard is a gust seen. Four layers:
//   air      a low roar, brown noise under a lowpass that opens as the wind grows
//   leaves   the crowns rustling: textures made of thousands of tiny leaf ticks (a few ms of filtered noise each, at
//            uneven density), a sparse and a dense one crossfaded by the wind's strength, green (soft, lower) and dry
//            (crisp, higher) crossfaded by the season; one pair per side, each fed the gust where it blows (the view's
//            left and right edge), so a gust crosses the stereo field the way it rolls through the forest
//   whistle  bare twigs singing in a strong wind: two thin tones gliding with its strength, unsteady
//   creaks   a trunk or bough creaking now and then in a gust: a stick-slip buzz through wooden resonances
// It plays into the node it is given and is set once a frame; every change is eased by the audio clock, so a jumpy
// frame rate never zips.

/** what the wind sounds like now: how strong it blows at the view's left and right edge (0 calm … 1 a full storm),
 * how leafy the crowns are (0 bare … 1 full), how dry their leaves (0 green … 1 autumn's and winter's), how much the
 * twigs whistle and the trees creak (0 … 1 each) */
export interface WindNow {
  left: number;
  right: number;
  leafy: number;
  dry: number;
  whistle: number;
  creak: number;
}

/** a tiny seeded random, so the textures are the same every time (and tests can render them) */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function whiteBuffer(sec: number, seed: number): AudioBuffer {
  const b = new AudioBuffer({ length: Math.floor(RATE * sec), sampleRate: RATE });
  const d = b.getChannelData(0);
  const r = rng(seed);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  return b;
}

/** how strong the wind has to blow before the crowns are heard: the calm breeze and its gusts barely move them (at a
 * calm gust's peak the wind is about 0.46, the crowns lean 0.14), so they stay near silent (user, 3 Dec); creaks and
 * whistles only come with a strong wind */
const STIR = 0.12;
const STRONG = 0.5;

/** the textures' rate: noise and leaf ticks, played at any context's rate (resampled) */
export const RATE = 44100;

function noiseBuffer(sec: number, seed: number): AudioBuffer {
  const b = new AudioBuffer({ length: Math.floor(RATE * sec), sampleRate: RATE });
  const d = b.getChannelData(0);
  const r = rng(seed);
  let last = 0;
  // brown: each sample a little walk from the last
  for (let i = 0; i < d.length; i++) d[i] = last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
  for (let i = 0; i < d.length; i++) d[i]! *= 3.5;
  return b;
}

/** a leaf tick of each kind: how long its burst lasts (s), the band it rings in (Hz), how sharply (Q), how loud, and
 * how uneven the ticks' loudness is (its power: higher, a few loud ones over many faint) */
export interface Tick {
  len: [number, number];
  f: [number, number];
  q: [number, number];
  amp: number;
  skew: number;
}
export const TICKS: Record<'green' | 'dry', Tick> = {
  // short and high: longer, lower ticks ringing plopped like drops (user, 3 Dec: "sounds like water")
  green: { len: [0.002, 0.007], f: [2000, 6500], q: [1, 2.5], amp: 0.6, skew: 1.5 },
  dry: { len: [0.0015, 0.0055], f: [2500, 8500], q: [3, 8], amp: 0.9, skew: 1.6 },
};

/**
 * A rustle: `sec` seconds of leaf ticks, each a burst of noise ringing in a band of its own and dying within a few
 * milliseconds, at `density` ticks a second on average, that density itself wandering (clusters of leaves catching
 * the air, then a lull). Loops seamlessly: ticks wrap round its end. Pure (tests and the lab measure it).
 */
export function rustle(sec: number, density: number, tick: Tick, seed: number, rate = RATE): Float32Array<ArrayBuffer> {
  const n = Math.floor(rate * sec);
  const d = new Float32Array(n);
  const r = rng(seed);
  // the density's slow wander: a few smooth swells over the loop
  const swells = Array.from({ length: 5 }, () => ({ f: (1 + Math.floor(r() * 4)) / sec, p: r() * Math.PI * 2, a: 0.3 + r() * 0.5 }));
  const at = (t: number) => Math.max(0.05, 1 + swells.reduce((s, w) => s + w.a * Math.sin(2 * Math.PI * w.f * t + w.p), 0));
  let t = 0;
  while (t < sec) {
    t += -Math.log(1 - r()) / (density * at(t));
    addTick(d, Math.floor(t * rate), tick, r, rate);
  }
  return d;
}

/** one tick into `d` from sample `start` (wrapping round its end): decaying noise through a two-pole resonator at a
 * frequency of its own, its length, band, sharpness and loudness drawn from `tick` with `r` */
export function addTick(d: Float32Array, start: number, tick: Tick, r: () => number, rate = RATE): void {
  const span = (a: [number, number]) => a[0] + r() * (a[1] - a[0]);
  const n = d.length;
  const len = Math.floor(rate * span(tick.len));
  const f = span(tick.f);
  const q = span(tick.q);
  const w = (2 * Math.PI * f) / rate;
  const rad = Math.exp(-w / (2 * q));
  const c1 = 2 * rad * Math.cos(w),
    c2 = -rad * rad;
  const amp = Math.pow(r(), tick.skew) * tick.amp;
  let y1 = 0,
    y2 = 0;
  for (let i = 0; i < len * 3; i++) {
    const env = i < len ? Math.exp((-4 * i) / len) : 0;
    const x = (r() * 2 - 1) * env * amp;
    const y = x + c1 * y1 + c2 * y2;
    y2 = y1;
    y1 = y;
    d[(start + i) % n]! += y * (1 - rad);
  }
}

function rustleBuffer(sec: number, density: number, tick: Tick, seed: number): AudioBuffer {
  const d = rustle(sec, density, tick, seed);
  const b = new AudioBuffer({ length: d.length, sampleRate: RATE });
  b.copyToChannel(d, 0);
  return b;
}

/** the wind's textures: the roar's noise, per side the rustles (sparse and dense, green and dry), the whistles' wobble */
export interface WindTextures {
  air: AudioBuffer;
  sides: { green: [AudioBuffer, AudioBuffer]; dry: [AudioBuffer, AudioBuffer] }[];
  wobble: [AudioBuffer, AudioBuffer];
  /** white noise: a creak's friction */
  grain: AudioBuffer;
}

let textures: WindTextures | null = null;
/** made once (about 200 ms of work: the mode makes them while it waits, not when the forest starts); the rustles are
 * 7 s and 5 s loops, never in step, each side its own seeds */
export function windTextures(): WindTextures {
  textures ??= {
    air: noiseBuffer(4, 3),
    sides: [0, 1].map((i) => ({
      green: [rustleBuffer(7, 120, TICKS.green, 11 + i), rustleBuffer(5, 700, TICKS.green, 21 + i)],
      dry: [rustleBuffer(7, 90, TICKS.dry, 31 + i), rustleBuffer(5, 500, TICKS.dry, 41 + i)],
    })),
    wobble: [noiseBuffer(3, 51), noiseBuffer(3, 52)],
    grain: whiteBuffer(2, 61),
  };
  return textures;
}

export class WindVoice {
  private air: { lp: BiquadFilterNode; g: GainNode };
  /** per side: sparse and dense, green and dry */
  private sides: { green: [GainNode, GainNode]; dry: [GainNode, GainNode] }[];
  private whistles: { o: OscillatorNode; g: GainNode; base: number }[];
  private srcs: AudioScheduledSourceNode[] = [];
  /** every node it made, let go of when it stops (a new voice comes each RUN) */
  private nodes: AudioNode[] = [];
  private lastT = 0;
  private r = rng(7);
  private creakAt = 0;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: AudioNode,
  ) {
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    const loop = (b: AudioBuffer, rate = 1) => {
      const s = keep(ctx.createBufferSource());
      s.buffer = b;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * b.duration);
      this.srcs.push(s);
      return s;
    };
    const gain = (v: number) => {
      const g = keep(ctx.createGain());
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, f: number, q: number) => {
      const b = keep(ctx.createBiquadFilter());
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };

    // the roar: centred, low
    const tex = windTextures();
    const lp = filter('lowpass', 200, 0.6);
    const ag = gain(0);
    loop(tex.air).connect(lp).connect(ag).connect(out);
    this.air = { lp, g: ag };

    // the rustles, one pair per side
    this.sides = [-0.75, 0.75].map((p, i) => {
      const pan = keep(ctx.createStereoPanner());
      pan.pan.value = p;
      pan.connect(out);
      const layer = (b: AudioBuffer) => {
        const g = gain(0);
        loop(b).connect(g).connect(pan);
        return g;
      };
      const t = tex.sides[i]!;
      return {
        green: [layer(t.green[0]), layer(t.green[1])],
        dry: [layer(t.dry[0]), layer(t.dry[1])],
      };
    });

    // whistles: two thin tones, each wobbling on its own slow noise
    this.whistles = [880, 1320].map((base, i) => {
      const o = keep(ctx.createOscillator());
      o.type = 'sine';
      o.frequency.value = base;
      const wob = gain(base * 0.02);
      loop(tex.wobble[i]!, 0.02)
        .connect(filter('lowpass', 3, 0.5))
        .connect(wob)
        .connect(o.frequency);
      const g = gain(0);
      const pan = keep(ctx.createStereoPanner());
      pan.pan.value = i ? 0.5 : -0.4;
      o.connect(g).connect(pan).connect(out);
      o.start();
      this.srcs.push(o);
      return { o, g, base };
    });
  }

  /** once a frame: eases toward `w` (tau: seconds, how quickly it follows) */
  set(w: WindNow, tau = 0.25): void {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.5, Math.max(0, t - this.lastT));
    this.lastT = t;
    const mid = (w.left + w.right) / 2;
    const ease = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, tau);
    // a calm breeze is a whisper; the roar comes with real wind
    ease(this.air.g.gain, 0.015 + 0.55 * mid * mid);
    ease(this.air.lp.frequency, 140 + 700 * mid);
    this.sides.forEach((s, i) => {
      const v = i ? w.right : w.left;
      // steep: a calm gust a faint stir, a storm all of it
      const level = (0.02 + 0.9 * w.leafy) * Math.pow(Math.max(0, v - STIR) / (1 - STIR), 2.6);
      // the dense texture takes over as the wind grows
      const dense = Math.min(1, v * 1.6);
      ease(s.green[0].gain, level * (1 - w.dry) * (1 - dense) * 1.4);
      ease(s.green[1].gain, level * (1 - w.dry) * dense);
      ease(s.dry[0].gain, level * w.dry * (1 - dense) * 1.4);
      ease(s.dry[1].gain, level * w.dry * dense);
    });
    this.whistles.forEach((h, i) => {
      const above = Math.max(0, mid - STRONG) / (1 - STRONG);
      ease(h.g.gain, w.whistle * 0.012 * above * (i ? 0.6 : 1));
      ease(h.o.frequency, h.base * (0.75 + 0.6 * mid));
    });
    // creaks: only in a strong wind, now and then, likelier the harder it blows; never faint (a faint one, its pulses
    // ringing apart, bubbled like water)
    this.creakAt -= dt;
    if (w.creak > 0 && mid > STRONG && this.creakAt <= 0) {
      this.creakAt = 2 + this.r() * 6;
      if (this.r() < w.creak * (mid - STRONG) * 3) this.creak(t + 0.05, 0.7 + 0.3 * mid);
    }
  }

  /** a creak: a stick-slip pulse (its rate wandering as the wood gives) and the friction's noise pulsing with it,
   * through two broad wooden resonances, swelling in and dying away over a second or so. Fast enough that the pulses
   * blur into a rasp: slow ones through narrow resonances rang apart, like bubbles */
  private creak(t: number, vel: number): void {
    const ctx = this.ctx;
    const r = this.r;
    const dur = 0.5 + r() * 1.3;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    // the slip rate: a slow glide with a wobble, 30 … 90 pulses a second
    const steps = 16;
    const curve = new Float32Array(steps);
    let f = 35 + r() * 25;
    for (let i = 0; i < steps; i++) curve[i] = f = Math.min(90, Math.max(30, f * (0.92 + r() * 0.2)));
    o.frequency.setValueCurveAtTime(curve, t, dur);
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05 * vel, t + dur * 0.3);
    g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.15);
    const pan = ctx.createStereoPanner();
    pan.pan.value = r() * 1.6 - 0.8;
    o.connect(g);
    // the friction: noise whose loudness follows the pulse (the saw drives its gain)
    const grain = ctx.createBufferSource();
    grain.buffer = windTextures().grain;
    const rasp = ctx.createGain();
    rasp.gain.value = 0;
    o.connect(rasp.gain);
    const raspLevel = ctx.createGain();
    raspLevel.gain.value = 0.6;
    grain.connect(rasp).connect(raspLevel).connect(g);
    grain.start(t, r() * 1.5);
    grain.stop(t + dur + 0.5);
    for (const [fc, q, a] of [
      [350 + r() * 250, 4, 1],
      [900 + r() * 600, 3, 0.5],
    ] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fc;
      bp.Q.value = q;
      const ga = ctx.createGain();
      ga.gain.value = a;
      g.connect(bp).connect(ga).connect(pan);
    }
    pan.connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.5);
    o.onended = () => pan.disconnect();
  }

  /** stops at once, its graph let go of (sound.ts fades the bus out first) */
  stop(): void {
    for (const s of this.srcs) s.stop();
    for (const n of this.nodes) n.disconnect();
  }
}
