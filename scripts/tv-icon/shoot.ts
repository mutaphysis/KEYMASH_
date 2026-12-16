// Runs in the browser (scripts/tv-icon/index.html, driven by scripts/tv-icon.ts): the cheat sheet's sunny glade (its
// card's text, time and seed: scripts/sheet/shoot.ts) drawn large by the real renderer, read from the scene target
// before post (no vignette, no grain: an icon is no frame of the film; post's contrast curve is kept), as the layers
// of a tvOS icon: the glade without its plants and mushrooms behind, them in front. The front is the whole picture
// taken apart from the back by the plants' and mushrooms' own coverage (drawn alone): what the moss covers of a stem
// comes along as moss, so the front sits on the back without a seam.
import { RATES } from '../../src/modes/mycelium/climate';
import { fetchAssets, fetchTrunks } from '../../src/modes/mycelium/assets';
import { readGround } from '../../src/modes/mycelium/ground';
import { ForestRenderer } from '../../src/modes/mycelium/render';
import { SHROOMS, lifeAt } from '../../src/modes/mycelium/undergrowth';
import { MUSHROOMS, partOf, trunksOf } from '../../src/modes/mycelium/world';
import { PixelBudget } from '../../src/ui/budget';
import { hash, mulberry32 } from '../../src/lang/rng';

/** the card: scripts/sheet/shoot.ts's mycelium(), src/modes/mycelium/sheet.ts's 'sun' */
const CODE = 'Sun';
const AT = 300;
const SEED = 'mycelium:sun';
const FPS = 60;
/** the icon centres on the mushrooms of this kind standing then (the card's: two penny buns) */
const KIND = 'porcini';
/** the layers drawn alone in front */
const FRONT = 'growth';

/** what a view returns: per size asked, the picture whole, or its back and front, as data URLs (PNG, JPEG) */
export interface Glade {
  w: number;
  h: number;
  full?: string;
  back?: string;
  front?: string;
}

/** the scene target's pixels, premultiplied, the top row first */
function readScene(r: ForestRenderer): { px: Float32Array; w: number; h: number } {
  const gl = (r as unknown as { gl: WebGL2RenderingContext }).gl;
  const t = (r as unknown as { scene: { fbo: WebGLFramebuffer; w: number; h: number } }).scene;
  const raw = new Uint8Array(t.w * t.h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const px = new Float32Array(raw.length);
  const row = t.w * 4;
  for (let y = 0; y < t.h; y++) for (let i = 0; i < row; i++) px[y * row + i] = raw[(t.h - 1 - y) * row + i]! / 255;
  return { px, w: t.w, h: t.h };
}

/** post's contrast curve (shaders/post.frag) on a straight colour */
const curve = (c: number) => c + (c * c * (3 - 2 * c) - c) * 0.2;

/** premultiplied pixels as a canvas of straight RGBA, the curve applied */
function canvasOf(px: Float32Array, w: number, h: number): HTMLCanvasElement {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]!;
    for (let k = 0; k < 3; k++) out[i + k] = a > 0 ? curve(Math.min(1, px[i + k]! / a)) * 255 + 0.5 : 0;
    out[i + 3] = a * 255 + 0.5;
  }
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  cv.getContext('2d')!.putImageData(new ImageData(out, w, h), 0, 0);
  return cv;
}

/** the canvas scaled to w × h (cropped to its aspect about the middle): a PNG with its alpha, else a JPEG (the opaque
 * pictures: as PNGs the top shelf's alone came to 24 MB) */
function encode(src: HTMLCanvasElement, w: number, h: number, alpha: boolean): string {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const k = Math.max(w / src.width, h / src.height);
  const sw = w / k;
  const sh = h / k;
  g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
  return alpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.9);
}

/** the glade drawn at W × H pixels, its camera at `zoom` with the floor `lift` of the view lower than RUN's, for each
 * size in `sizes`: its back and front when `layered`, else the whole picture */
async function glade(W: number, H: number, zoom: number, lift: number, sizes: [number, number][], layered: boolean): Promise<Glade[]> {
  Math.random = mulberry32(hash(SEED));
  const cv = document.createElement('canvas');
  const r = new ForestRenderer(cv);
  await r.ready;
  r.upload(await fetchAssets());
  r.debug.rates = RATES;
  (r as unknown as { budget: PixelBudget }).budget = new PixelBudget([W * H]);
  r.resize(W, H);
  const g = readGround(CODE);
  r.addTrunks(await fetchTrunks(trunksOf(g)));
  r.setGround(g);
  r.zoom = zoom;
  const standing = partOf(g, MUSHROOMS).flatMap((m) => {
    const now = lifeAt(m, AT, false);
    const then = lifeAt(m, AT + 1, false);
    return SHROOMS[m.kind]!.name === KIND && now && then && now.sink === 0 && then.sink === 0 ? [now.x] : [];
  });
  r.home(standing.reduce((s, x) => s + x, 0) / Math.max(1, standing.length));
  r.cam.y += r.viewH * lift;
  // the pair stands left of where the reader puts them (their x is the first life's foot): towards the middle
  r.cam.x -= r.viewW * 0.08;
  r.frame(AT);
  for (let i = 0; i < FPS; i++) r.frame(1 / FPS);
  r.frame(0);
  const full = readScene(r);
  if (!layered) {
    const c = canvasOf(full.px, full.w, full.h);
    return sizes.map(([w, h]) => ({ w, h, full: encode(c, w, h, false) }));
  }
  r.debug.hidden.add(FRONT);
  r.frame(0);
  const back = readScene(r);
  r.debug.hidden.clear();
  for (const id of ['canopy', ...r.layerIds()]) if (id !== FRONT) r.debug.hidden.add(id);
  r.frame(0);
  const alone = readScene(r);
  r.debug.hidden.clear();
  // the front: what the whole picture has over the back where the plants and mushrooms cover it (full = front + (1 -
  // a) back, premultiplied, a their coverage)
  const front = new Float32Array(full.px.length);
  for (let i = 0; i < front.length; i += 4) {
    const a = alone.px[i + 3]!;
    for (let k = 0; k < 3; k++) front[i + k] = Math.min(a, Math.max(0, full.px[i + k]! - (1 - a) * back.px[i + k]!));
    front[i + 3] = a;
  }
  const b = canvasOf(back.px, back.w, back.h);
  const f = canvasOf(front, full.w, full.h);
  return sizes.map(([w, h]) => ({ w, h, back: encode(b, w, h, false), front: encode(f, w, h, true) }));
}

declare global {
  interface Window {
    glade: typeof glade;
  }
}
window.glade = glade;
