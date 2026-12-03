// The wind's sound, made from noise rather than recorded, so it can follow the one wind field (../wind.ts) that sways
// the crowns: a gust heard is a gust seen. Three layers:
//   air      a low roar, brown noise under a lowpass that opens as the wind grows
//   leaves   the rustle of a crown: noise in the leaves' band, fluttering (a slow noise moving its gain), one per
//            side, each fed the gust where it blows (left and right of the view), so a gust crosses the stereo field
//            the way it rolls through the forest
//   whistle  thin resonant tones the bare twigs of winter and a storm make, gliding with the wind's strength
// It plays into the node it is given and is set once a frame; every change is eased by the audio clock, so a jumpy
// frame rate never zips.

/** what the wind sounds like now: how strong it blows at the view's left and right edge (0 calm … 1 a full storm),
 * how leafy the crowns are (0 bare … 1 full summer leaves), how much the twigs whistle (0 … 1) */
export interface WindNow {
  left: number;
  right: number;
  leafy: number;
  whistle: number;
}

function noiseBuffer(ctx: BaseAudioContext, kind: 'white' | 'brown', sec: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else d[i] = last = (last + 0.02 * w) / 1.02;
  }
  if (kind === 'brown') for (let i = 0; i < d.length; i++) d[i]! *= 3.5;
  return b;
}

export class WindVoice {
  private air: { lp: BiquadFilterNode; g: GainNode };
  private sides: { bp: BiquadFilterNode; g: GainNode; flutter: GainNode }[];
  private whistles: { bp: BiquadFilterNode; g: GainNode; base: number }[];
  private srcs: AudioBufferSourceNode[] = [];

  constructor(
    readonly ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    const white = noiseBuffer(ctx, 'white', 4);
    const brown = noiseBuffer(ctx, 'brown', 4);
    const loop = (b: AudioBuffer, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * b.duration);
      this.srcs.push(s);
      return s;
    };
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, f: number, q: number) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };

    // the roar: centred, low
    const lp = filter('lowpass', 200, 0.6);
    const ag = gain(0);
    loop(brown).connect(lp).connect(ag).connect(out);
    this.air = { lp, g: ag };

    // the leaves, left and right: a band of white noise whose gain a slow brown noise moves (the flutter)
    this.sides = [-0.7, 0.7].map((p, i) => {
      const bp = filter('bandpass', 3000, 0.6);
      const hp = filter('highpass', 700, 0.5);
      const g = gain(0);
      const pan = ctx.createStereoPanner();
      pan.pan.value = p;
      loop(white, 0.97 + 0.06 * i)
        .connect(hp)
        .connect(bp)
        .connect(g)
        .connect(pan)
        .connect(out);
      // flutter: a lowpassed noise added onto the gain, so the rustle comes in irregular waves of leaves
      const flp = filter('lowpass', 7, 0.7);
      const flutter = gain(0);
      loop(brown, 1.3 + 0.2 * i)
        .connect(flp)
        .connect(flutter)
        .connect(g.gain);
      return { bp, g, flutter };
    });

    // whistles: two narrow bands, a little apart
    this.whistles = [520, 790].map((base, i) => {
      const bp = filter('bandpass', base, 18);
      const g = gain(0);
      const pan = ctx.createStereoPanner();
      pan.pan.value = i ? 0.4 : -0.4;
      loop(white, 1 + 0.1 * i)
        .connect(bp)
        .connect(g)
        .connect(pan)
        .connect(out);
      return { bp, g, base };
    });
  }

  /** once a frame: eases toward `w` (tau: seconds, how quickly it follows) */
  set(w: WindNow, tau = 0.25): void {
    const t = this.ctx.currentTime;
    const mid = (w.left + w.right) / 2;
    const ease = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, tau);
    ease(this.air.g.gain, 0.05 + 0.5 * Math.pow(mid, 1.4));
    ease(this.air.lp.frequency, 160 + 650 * mid);
    this.sides.forEach((s, i) => {
      const v = i ? w.right : w.left;
      // bare crowns rustle little (dry leaves and twigs), full ones a lot; a stronger wind brightens the band
      const level = (0.03 + 0.25 * w.leafy) * Math.pow(v, 1.3);
      ease(s.g.gain, level);
      ease(s.flutter.gain, level * 1.6);
      ease(s.bp.frequency, 2200 + 2600 * v);
    });
    this.whistles.forEach((h, i) => {
      ease(h.g.gain, w.whistle * 0.35 * Math.pow(Math.max(0, mid - 0.15), 1.5));
      ease(h.bp.frequency, h.base * (0.8 + 0.7 * mid) * (1 + 0.03 * Math.sin(t * (0.7 + i * 0.4))));
    });
  }

  stop(): void {
    for (const s of this.srcs) s.stop();
  }
}
