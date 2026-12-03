// A room to put an instrument in: a convolution reverb whose impulse is made, not recorded. Noise dying away like a
// room's tail, each channel its own (wide), and darker as it dies (walls and air swallow the highs first), with a
// short pre-delay so the dry note stays in front. The engine's shared reverb is bright and short, made for blips.

export interface RoomShape {
  /** seconds until the tail is gone */
  length: number;
  /** how fast it dies: higher is a shorter, drier tail within `length` */
  decay: number;
  /** how much darker the tail turns: 0 stays bright, 1 ends as a murmur */
  damp: number;
  /** seconds of silence ahead of the tail */
  predelay: number;
}
export const WARM_ROOM: RoomShape = { length: 4.5, decay: 3.2, damp: 0.85, predelay: 0.018 };

export function roomImpulse(ctx: BaseAudioContext, shape: RoomShape = WARM_ROOM, seed = 1): AudioBuffer {
  const rate = ctx.sampleRate;
  const pre = Math.floor(shape.predelay * rate);
  const n = pre + Math.floor(shape.length * rate);
  const b = ctx.createBuffer(2, n, rate);
  let s = seed >>> 0 || 1;
  const rnd = () => {
    // xorshift: the same room every time
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const k = (i - pre) / (n - pre);
      // a one-pole lowpass closing over the tail: its coefficient falls from open toward a murmur
      const a = 1 - shape.damp * Math.min(1, k * 2.2) * 0.97;
      lp += a * (rnd() * 2 - 1 - lp);
      // early reflections a little denser and louder, then the exponential tail
      d[i] = lp * Math.exp(-shape.decay * k * 2.3) * (k < 0.02 ? 1.3 : 1);
    }
  }
  return b;
}
