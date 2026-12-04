// The mushroom rig: a mushroom as two pieces cut from the library's frames instead of a flipbook of whole frames. A
// stem cut from the mature frame grows taller by geometry (stretched, pushed up out of the moss, or a fixed foot and
// top with the middle stretched or repeated) and lifts a cap; the cap is one of a few of the life's frames cut above
// their stems (a button early, the open cap late), scaled as it grows and crossfaded from one to the next. All of it
// one life parameter t (0 → grown). Pure and DOM-free, so growth.ts could take it over: `resolve` turns a species'
// parameters and its frames' silhouettes into pieces (atlas rects, anchors, sizes), `pose` lays them out at t.
import { atlases, frames } from '../../../src/modes/mycelium/assets/manifest.json';
import { SHROOMS } from '../../../src/modes/mycelium/undergrowth';
import type { GrowthFrame, Life } from '../../../src/modes/mycelium/undergrowth';
import { autoCut, columnsOf, middleOf, stemWidthOf } from './cut';
import type { Cell, Cut, Profile } from './cut';

export type Ease = 'linear' | 'smooth' | 'in' | 'out';
export type Fill = 'stretch' | 'emerge' | 'slice' | 'tile';

/** a cap picture: a frame of the life, the row it is cut at above its stem (null: found from its silhouette), and
 * the moment of the life (0 … 1 of its growth) at which the cap is that frame's, at that frame's size */
export interface CapKey {
  frame: GrowthFrame;
  at: number;
  cut: number | null;
}

/** what the lab tunes per species (and saves to rig.json) */
export interface Params {
  /** 'rig' grows it from pieces; 'flipbook' keeps today's frames (a kind the cut doesn't fit) */
  mode: 'rig' | 'flipbook';
  /** the growth's clock: t from the seconds of its growth, eased */
  pace: Ease;
  /** where a cut left automatic (null) goes: under the cap's rim, or down at its neck (cut.ts autoCut) */
  cutBy: Cut;
  caps: CapKey[];
  stem: {
    frame: GrowthFrame;
    cut: number | null;
    /** how the stem's picture covers its height: stretched whole; its top pushed up out of the moss (`emerge`);
     * a fixed foot and top and the middle stretched (`slice`) or repeated (`tile`) */
    fill: Fill;
    /** for slice and tile: the share of the stem's length kept at its foot and under its cap */
    base: number;
    crown: number;
  };
  /** how tall and how wide the stem is over t: through each cap key's own stem ('keys': the frames' own lengths and
   * widths at their moments) or an eased curve from `from` to `to` (share of the stem's length); its width starts
   * at `width0` of the grown one either way */
  height: { by: 'keys' | 'curve'; from: number; to: number; ease: Ease; width0: number };
  cap: {
    /** its size at t = 0, a share of the first key's */
    from: number;
    /** the crossfade from one cap picture to the next: its width (a share of the time between the two keys, 0 a
     * hard switch) and where in that time it is centred (0 at the first key … 1 at the second) */
    fade: number;
    bias: number;
    /** how far it squashes (flattens and widens) in the middle of a crossfade: a cap popping open */
    squash: number;
    /** texels of the frame's own stem left under the cap's cut, over the rig's stem (hides the seam) */
    overlap: number;
    /** how far the cap turns with the stem's top (1 along it, 0 upright) */
    tilt: number;
    /** between two keys its picture keeps its own shape, scaled by its width (`keep`), or takes the height of the
     * curve through the keys' heights too (`follow`: a dome flattens as it widens, so the switch to the open cap
     * changes the picture, not the shape) */
    shape: 'keep' | 'follow';
  };
  /** a lean (share of its height the top stands aside) and a sway (its amplitude, same share; period SWAY_PERIOD) */
  lean: number;
  sway: number;
  /** its decay: today's frames, or the grown rig drooping (`droop` how far) and sinking into the moss */
  decay: { by: 'flipbook' | 'droop'; droop: number };
}

/** seconds a sway takes */
export const SWAY_PERIOD = 3.4;

/** the share of the decay over which it rots before the remains sink (undergrowth.ts ROT), and how long a frame of
 * the flipbook crosses over into the next (undergrowth.ts CROSS): copied, they are not exported */
export const ROT = 0.75;

export const KINDS = SHROOMS.map((k) => k.name);
export type Kind = string;

/** why the cut doesn't fit the kinds that keep the flipbook */
export const MISFITS: Record<string, string> = {
  bonnets: 'a cluster: several stems and caps in one frame, no one cap to cut',
  ghost: 'a cluster: several stems and caps in one frame, no one cap to cut',
  corkscrew: 'no cap: a coil that uncurls, the whole frame is the stem',
  jellyfish: 'tentacles hang from the cap down beside the stem: a cut through them',
  pagoda: 'tiers stacked along the stem: it grows by adding caps, not by lifting one',
};

/** what to watch for in the kinds the rig takes */
export const CAVEATS: Record<string, string> = {
  chanterelle: 'a funnel: the cap flows into the stem, so the cut is a guess, but it grows well',
  skull: 'cut at the neck, so the jaw goes with the cap and no teeth ride under the early plain caps',
  eye: 'the eye opening is a crossfade between few pictures: a hard switch or more keys read better',
  unicorn: 'its horn fades in with the cap pictures',
};

/** the hand-picked cap keys per kind (frame numbers of its life); the rest picks early, middle and grown */
const KEYS: Record<string, number[]> = {
  amanita: [1, 3, 5, 7],
  porcini: [1, 3, 5, 7],
  parasol: [1, 3, 5, 7],
  inkcap: [1, 3, 5, 7],
  amethyst: [1, 3, 7],
  chanterelle: [2, 4, 7],
  eye: [1, 3, 4, 5, 7],
  skull: [1, 3, 5, 7],
  unicorn: [1, 4, 7],
};

/** a few kinds look better with another fill or width (porcini's stem swells as it grows; the parasol's ring sits
 * under its cap) */
const FILLS: Record<string, Partial<Params['stem']>> = {
  porcini: { fill: 'stretch' },
  parasol: { fill: 'slice', base: 0.15, crown: 0.25 },
};

const frameName = (kind: Kind, n: number) => `life-${kind}/${String(n).padStart(2, '0')}` as GrowthFrame;

export function growOf(kind: Kind): GrowthFrame[] {
  return SHROOMS.find((k) => k.name === kind)!.grow;
}

export function lifeOf(kind: Kind): GrowthFrame[] {
  const k = SHROOMS.find((s) => s.name === kind)!;
  return [...k.grow, ...k.decay.slice(1)];
}

/** where a frame stands in the growth as the flipbook plays it (lifeAt: the grow frames evenly over GROW) */
export function atOf(kind: Kind, f: GrowthFrame): number {
  const g = growOf(kind);
  const i = g.indexOf(f);
  return i < 0 ? 1 : i / (g.length - 1);
}

export function defaults(kind: Kind): Params {
  const grow = growOf(kind);
  const picked = (KEYS[kind] ?? [1, 3, 7]).map((n) => frameName(kind, n)).filter((f) => grow.includes(f));
  const grown = grow[grow.length - 1]!;
  return {
    mode: MISFITS[kind] ? 'flipbook' : 'rig',
    pace: 'linear',
    cutBy: kind === 'skull' ? 'neck' : 'rim',
    caps: picked.map((frame) => ({ frame, at: atOf(kind, frame), cut: null })),
    stem: { frame: grown, cut: null, fill: 'emerge', base: 0.2, crown: 0.2, ...FILLS[kind] },
    height: { by: 'keys', from: 0.1, to: 0.9, ease: 'smooth', width0: 0.5 },
    cap: { from: 0.25, fade: kind === 'eye' ? 0.2 : 0.5, bias: 0.5, squash: 0.08, overlap: 4, tilt: 1, shape: 'follow' },
    lean: 0,
    sway: 0,
    decay: { by: 'flipbook', droop: 0.6 },
  };
}

export function ease(k: number, e: Ease): number {
  const t = Math.min(1, Math.max(0, k));
  if (e === 'linear') return t;
  if (e === 'in') return t * t;
  if (e === 'out') return 1 - (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);
}

/** a monotone cubic through points (Fritsch–Carlson): smooth through every key, never overshooting between them,
 * held flat outside them. xs strictly rising */
export function monotone(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  if (n === 1) return () => ys[0]!;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!));
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  return (x) => {
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[n - 1]!) return ys[n - 1]!;
    let i = 0;
    while (x > xs[i + 1]!) i++;
    const h = xs[i + 1]! - xs[i]!;
    const t = (x - xs[i]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i]! + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * ys[i + 1]! + (t3 - t2) * h * m[i + 1]!;
  };
}

/** a cap piece: its rect in the atlas (texels), where it sits on the stem's top within that rect, its size at scale 1
 * (view units), and the frame's own stem under it (length and width, view units; 0 for a button) */
export interface CapPiece {
  frame: GrowthFrame;
  at: number;
  cut: number;
  auto: boolean;
  button: boolean;
  rect: [number, number, number, number];
  anchor: [number, number];
  size: [number, number];
  stem: [number, number];
}

/** the stem piece: its rect in the atlas, its top's and foot's middle within it, its length and width (view units) */
export interface StemPiece {
  frame: GrowthFrame;
  cut: number;
  auto: boolean;
  rect: [number, number, number, number];
  top: [number, number];
  foot: [number, number];
  length: number;
  width: number;
}

/** a species ready to pose: its parameters, its pieces and the curves through them */
export interface Rig {
  kind: Kind;
  p: Params;
  caps: CapPiece[];
  stem: StemPiece;
  /** cap width (view units), stem height (view units), stem width (share of the grown one) at t */
  capW: (t: number) => number;
  capH: (t: number) => number;
  stemH: (t: number) => number;
  stemW: (t: number) => number;
}

/** the mushroom pages, stacked into one picture for the lab (mushrooms-0 on top), and where each starts in it */
export const PAGES = ['mushrooms-0', 'mushrooms-1'] as const;
type Page = (typeof PAGES)[number];
const TOP: Record<Page, number> = { 'mushrooms-0': 0, 'mushrooms-1': atlases['mushrooms-0'].h };
const pageOf = (f: GrowthFrame) => frames[f].atlas as Page;

/** a frame's cell in the stacked picture */
const cells = new Map<GrowthFrame, Cell>();
export const cellOf = (f: GrowthFrame): Cell => {
  let c = cells.get(f);
  if (!c) cells.set(f, (c = { ...(frames[f] as Cell), y: frames[f].y + TOP[pageOf(f)] }));
  return c;
};

/** the parameters and the frames' silhouettes → the pieces and their curves */
export function resolve(kind: Kind, p: Params, profiles: (f: GrowthFrame) => Profile): Rig {
  const stemProf = profiles(p.stem.frame);
  const sc = stemProf.cell;
  const sCut = p.stem.cut ?? autoCut(stemProf, p.cutBy).cut;
  const foot = sc.ay;
  const [sx0, sx1] = columnsOf(stemProf, sCut, foot);
  const top: [number, number] = [middleOf(stemProf, sCut, sCut + 3) - sx0, sCut];
  const footMid: [number, number] = [middleOf(stemProf, foot - 4, foot), foot];
  const sWidth = stemWidthOf(stemProf, sCut) || sx1 - sx0;
  const stem: StemPiece = {
    frame: p.stem.frame,
    cut: sCut,
    auto: p.stem.cut === null,
    rect: [sc.x + sx0, sc.y + sCut, sx1 - sx0, foot - sCut],
    top: [top[0], 0],
    foot: [footMid[0] - sx0, foot - sCut],
    length: (foot - sCut) * sc.s,
    width: sWidth * sc.s,
  };
  const keys = [...p.caps].sort((a, b) => a.at - b.at);
  const caps = keys.map((k): CapPiece => {
    const pr = profiles(k.frame);
    const c = pr.cell;
    const auto = autoCut(pr, p.cutBy);
    const cut = k.cut ?? auto.cut;
    const button = cut >= pr.bottom - 1;
    const bottom = Math.min(c.h, cut + p.cap.overlap);
    const [x0, x1] = columnsOf(pr, pr.top, bottom);
    const ax = button ? middleOf(pr, cut - 3, cut) : middleOf(pr, cut, Math.min(pr.bottom, cut + 3));
    return {
      frame: k.frame,
      at: k.at,
      cut,
      auto: k.cut === null,
      button,
      rect: [c.x + x0, c.y + pr.top, x1 - x0, bottom - pr.top],
      anchor: [ax - x0, cut - pr.top],
      size: [(x1 - x0) * c.s, (bottom - pr.top) * c.s],
      stem: button ? [0, 0] : [(c.ay - cut) * c.s, (stemWidthOf(pr, cut) || 1) * c.s],
    };
  });
  // the curves through the keys: strictly rising times, the start at t = 0, the grown stem at t = 1
  const xs: number[] = [];
  const w: number[] = [];
  const ch: number[] = [];
  const h: number[] = [];
  const sw: number[] = [];
  const push = (x: number, cw: number, chh: number, sh: number, sww: number) => {
    const last = xs[xs.length - 1];
    if (last !== undefined && x <= last) x = last + 1e-3;
    xs.push(x);
    w.push(cw);
    ch.push(chh);
    h.push(sh);
    sw.push(sww);
  };
  const first = caps[0];
  if (first && first.at > 0) push(0, first.size[0] * p.cap.from, first.size[1] * p.cap.from, 0, p.height.width0);
  let lastW = p.height.width0;
  for (const c of caps) {
    if (!c.button) lastW = c.stem[1] / stem.width;
    push(c.at, c.size[0], c.size[1], c.stem[0], c.button ? Math.max(p.height.width0, Math.min(lastW, 1)) : lastW);
  }
  if (!caps.length || caps[caps.length - 1]!.at < 1) push(1, w[w.length - 1] ?? 10, ch[ch.length - 1] ?? 10, stem.length, 1);
  const capW = monotone(xs, w);
  const curve = p.height;
  const keyH = monotone(xs, h);
  const keyW = monotone(xs, sw);
  const curveK = (t: number) => ease((t - curve.from) / Math.max(1e-3, curve.to - curve.from), curve.ease);
  return {
    kind,
    p,
    caps,
    stem,
    capW,
    capH: monotone(xs, ch),
    stemH: curve.by === 'keys' ? keyH : (t) => stem.length * curveK(t),
    stemW: curve.by === 'keys' ? keyW : (t) => curve.width0 + (1 - curve.width0) * curveK(t),
  };
}

/** a strip of quads: rows of two vertices (left, right), each x, y (view units, the foot at 0, 0), u, v (atlas
 * texels), u2, v2 (the picture crossfaded to); the strip's crossfade and alpha */
export interface Strip {
  verts: number[];
  rows: number;
  mix: number;
  alpha: number;
  /** for the overlay: 'stem' or 'cap' (magenta) or 'frame' (the flipbook's quad) */
  part: 'stem' | 'cap' | 'frame';
}

export const VERT = 6;

/** where a pose is: its scale, mirrored or not, the lab's clock for the sway (seconds), and how far it droops
 * (0 … 1, a decay of the rig) */
export interface At {
  scale: number;
  flip: boolean;
  time: number;
  phase: number;
  droop: number;
}

const smooth = (a: number, b: number, x: number) => ease((x - a) / (b - a), 'smooth');

/** the cap pictures at t: the one shown (i), the next (j) and how far it has crossed over (k) */
export function capAt(r: Rig, t: number): { i: number; j: number; k: number } {
  const c = r.caps;
  if (c.length < 2 || t <= c[0]!.at) return { i: 0, j: 0, k: 0 };
  let i = 0;
  while (i < c.length - 2 && t >= c[i + 1]!.at) i++;
  if (t >= c[c.length - 1]!.at) return { i: c.length - 1, j: c.length - 1, k: 0 };
  const a = c[i]!.at;
  const b = c[i + 1]!.at;
  const mid = a + r.p.cap.bias * (b - a);
  const half = (r.p.cap.fade * (b - a)) / 2;
  const k = half <= 1e-4 ? (t >= mid ? 1 : 0) : smooth(Math.max(a, mid - half), Math.min(b, mid + half), t);
  return { i, j: i + 1, k };
}

/**
 * The rig at life t (0 → grown): the stem's strips from its foot up, then the cap's quad on its top. Lean, sway and a
 * droop bend the stem (its middle line a parabola, its top aside by that share of its height); the cap turns with
 * the top. View units, the foot at (0, 0).
 */
export function pose(r: Rig, t: number, at: At): Strip[] {
  const p = r.p;
  const s = at.scale;
  const out: Strip[] = [];
  const H = Math.max(0, r.stemH(t)) * (1 - 0.12 * at.droop) * s;
  const bendShare = p.lean + p.sway * Math.sin((2 * Math.PI * at.time) / SWAY_PERIOD + at.phase) + 0.35 * p.decay.droop * at.droop;
  const bend = (y: number) => (H > 0 ? bendShare * H * (y / H) ** 2 : 0);
  const st = r.stem;
  const cell = cellOf(st.frame);
  const htex = Math.max(st.foot[0], st.rect[2] - st.foot[0], st.top[0], st.rect[2] - st.top[0]);
  const half = htex * cell.s * s * r.stemW(t);
  const texL = st.rect[3];
  // segments of the stem: [y0, y1] in view units from the foot, showing the texel rows (from its top) r0 at y0, r1 at y1
  const segs: [number, number, number, number][] = [];
  const L = st.length * s;
  if (H > 0.01) {
    const f = p.stem;
    if (f.fill === 'stretch' || (f.fill === 'emerge' && H > L)) segs.push([0, H, texL, 0]);
    else if (f.fill === 'emerge') segs.push([0, H, (H / L) * texL, 0]);
    else {
      const B = f.base * L;
      const C = f.crown * L;
      const Bt = f.base * texL;
      const Ct = f.crown * texL;
      if (H <= B + C) {
        const k = H / (B + C);
        segs.push([0, B * k, texL, texL - Bt], [B * k, H, Ct, 0]);
      } else if (f.fill === 'slice') segs.push([0, B, texL, texL - Bt], [B, H - C, texL - Bt, Ct], [H - C, H, Ct, 0]);
      else {
        segs.push([0, B, texL, texL - Bt]);
        const M = L - B - C;
        const Mt = texL - Bt - Ct;
        let y = B;
        while (M > 0.5 && y < H - C - 1e-3) {
          const h = Math.min(M, H - C - y);
          segs.push([y, y + h, texL - Bt, texL - Bt - (h / M) * Mt]);
          y += h;
        }
        segs.push([H - C, H, Ct, 0]);
      }
    }
  }
  const [rx, ry] = st.rect;
  for (const [y0, y1, r0, r1] of segs) {
    const rows = Math.max(2, Math.ceil(((y1 - y0) / Math.max(H, 1)) * 10) + 1);
    const verts: number[] = [];
    for (let q = 0; q < rows; q++) {
      const y = y0 + ((y1 - y0) * q) / (rows - 1);
      const row = r0 + ((r1 - r0) * q) / (rows - 1);
      const cx = bend(y);
      // the picture's own middle line runs from its foot's middle to its top's
      const mid = st.foot[0] + ((st.top[0] - st.foot[0]) * (texL - row)) / Math.max(texL, 1);
      // the texture's columns: centred on the picture's middle line at this row, as wide as its widest side
      const v = ry + row;
      verts.push(cx - half, y, rx + mid - htex, v, rx + mid - htex, v);
      verts.push(cx + half, y, rx + mid + htex, v, rx + mid + htex, v);
    }
    out.push({ verts, rows, mix: 0, alpha: 1, part: 'stem' });
  }
  // the cap on the stem's top, turned with it
  if (r.caps.length) {
    const { i, j, k } = capAt(r, t);
    const W = r.capW(t) * s;
    const Hc = r.capH(t) * s;
    const a = r.caps[i]!;
    const b = r.caps[j]!;
    const ext = (c: CapPiece) => {
      const u = (W / c.size[0]) * cellOf(c.frame).s;
      const v = p.cap.shape === 'follow' ? (Hc / c.size[1]) * cellOf(c.frame).s : u;
      return [-c.anchor[0] * u, (c.rect[2] - c.anchor[0]) * u, -(c.rect[3] - c.anchor[1]) * v, c.anchor[1] * v];
    };
    const ea = ext(a);
    const eb = ext(b);
    const pop = p.cap.squash * Math.sin(Math.PI * k);
    const [x0, x1, y0, y1] = ea.map((v, n) => (v + (eb[n]! - v) * k) * (n < 2 ? 1 + 0.5 * pop : 1 - pop));
    const slope = H > 0 ? 2 * bendShare : 0;
    const phi = Math.atan(slope) * p.cap.tilt + 0.25 * p.decay.droop * at.droop * Math.sign(bendShare || 1);
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const tx = bend(H);
    const corner = (x: number, y: number, ua: number, va: number, ub: number, vb: number) => {
      out[out.length - 1]!.verts.push(tx + x * cos + y * sin, H - x * sin + y * cos, ua, va, ub, vb);
    };
    out.push({ verts: [], rows: 2, mix: k, alpha: 1, part: 'cap' });
    const [ax, ay, aw, ah] = a.rect;
    const [bx, by, bw, bh] = b.rect;
    corner(x0!, y0!, ax, ay + ah, bx, by + bh);
    corner(x1!, y0!, ax + aw, ay + ah, bx + bw, by + bh);
    corner(x0!, y1!, ax, ay, bx, by);
    corner(x1!, y1!, ax + aw, ay, bx + bw, by);
  }
  if (at.flip) for (const st of out) for (let o = 0; o < st.verts.length; o += VERT) st.verts[o] = -st.verts[o]!;
  return out;
}

/** today's flipbook at a moment of its life (lifeAt): the whole frame, crossfaded to the next, sinking at the end */
export function flipbook(life: Life, at: At): Strip {
  const fa = cellOf(life.a);
  const fb = cellOf(life.b);
  const u = fa.s * at.scale;
  const sink = life.sink * fa.h * u;
  const x0 = -fa.ax * u;
  const x1 = (fa.w - fa.ax) * u;
  const y0 = -(fa.h - fa.ay) * u - sink;
  const y1 = fa.ay * u - sink;
  const f = at.flip ? -1 : 1;
  const verts = [
    [x0, y0, fa.x, fa.y + fa.h, fb.x, fb.y + fb.h],
    [x1, y0, fa.x + fa.w, fa.y + fa.h, fb.x + fb.w, fb.y + fb.h],
    [x0, y1, fa.x, fa.y, fb.x, fb.y],
    [x1, y1, fa.x + fa.w, fa.y, fb.x + fb.w, fb.y],
  ].flatMap(([x, ...rest]) => [x! * f, ...rest]);
  return { verts, rows: 2, mix: life.k, alpha: 1 - life.sink * life.sink, part: 'frame' };
}

/** the stacked picture's size in texels */
export const ATLAS = {
  w: Math.max(...PAGES.map((p) => atlases[p].w)),
  h: PAGES.reduce((h, p) => h + atlases[p].h, 0),
};

/** a rect in the stacked picture as a rect in its frame's own page */
const onPage = (f: GrowthFrame, [x, y, w, h]: [number, number, number, number]) => [x, y - TOP[pageOf(f)], w, h];

/** the rig of a species as rig.json keeps it: its parameters and the pieces resolved from them (what the game reads) */
export function exported(r: Rig): object {
  return {
    ...r.p,
    pieces: {
      // the page its frames are on (pack.py keeps a life on one), the rects in it
      atlas: pageOf(r.stem.frame),
      caps: r.caps.map(({ frame, at, cut, auto, button, rect, anchor, size, stem }) => ({
        frame,
        at,
        cut,
        auto,
        button,
        rect: onPage(frame, rect),
        anchor,
        size,
        stem,
      })),
      stem: { ...r.stem, rect: onPage(r.stem.frame, r.stem.rect) },
    },
  };
}
