// Measurements of the library's pictures that layers match each other's colours by.
import type { RGB } from '../climate';

/** measured bands per picture: the hill, the trunks and the canopy match some of the same ones */
const measured = new WeakMap<ImageBitmap, Map<string, RGB>>();

/**
 * The colour of a band of rows (0 … 1 from the top) between its bright bits: a geometric mean, so a few light pebbles
 * or leaves don't pull it up. Straight colour, 0 … 1. Each band of a picture is measured once.
 */
export function meanColor(b: ImageBitmap, y0: number, y1: number): RGB {
  let bands = measured.get(b);
  if (!bands) measured.set(b, (bands = new Map()));
  const key = `${y0} ${y1}`;
  const known = bands.get(key);
  if (known) return known;
  const N = 64;
  const c = new OffscreenCanvas(N, N);
  const g = c.getContext('2d')!;
  g.drawImage(b, 0, b.height * y0, b.width, b.height * (y1 - y0), 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data;
  const sum: RGB = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += Math.log((px[i + k]! + 1) / 256);
  const rgb = sum.map((v) => Math.exp(v / (N * N))) as RGB;
  bands.set(key, rgb);
  return rgb;
}

/** `to` over the mean of `from` per channel, kept within lo … hi: what matches pictures `from` to colour `to` */
export function gain(to: RGB, from: RGB[], lo: number, hi: number): RGB {
  return to.map((v, k) => {
    const mean = from.reduce((s, c) => s + c[k]!, 0) / from.length;
    return Math.max(lo, Math.min(hi, v / Math.max(0.01, mean)));
  }) as RGB;
}
