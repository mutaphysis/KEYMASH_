// Reading a frame's silhouette: per row of a frame of the mushrooms atlas, where its drawing is (leftmost and
// rightmost solid texel, how many are solid), and from that where its cap ends and its stem begins. Pure: it is
// handed the atlas's alpha.

/** a frame's cell in the atlas (manifest.json frames: x, y, w, h, the foot at ax, ay; s view units per texel) */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
  s: number;
}

/** a frame's silhouette, row by row (rows and columns within the cell); l and r are -1 on an empty row */
export interface Profile {
  cell: Cell;
  l: Int16Array;
  r: Int16Array;
  n: Int16Array;
  /** the first and last rows with anything drawn (the last no lower than the foot) */
  top: number;
  bottom: number;
}

/** what counts as drawn: half opaque, so the soft wash at an edge and a stray speck don't widen a row */
const SOLID = 128;

/** the silhouette of one cell; `alpha` is the atlas's alpha, row-major, `width` texels a row */
export function profile(alpha: Uint8ClampedArray | Uint8Array, width: number, cell: Cell): Profile {
  const l = new Int16Array(cell.h).fill(-1);
  const r = new Int16Array(cell.h).fill(-1);
  const n = new Int16Array(cell.h);
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < cell.h; y++) {
    const row = (cell.y + y) * width + cell.x;
    for (let x = 0; x < cell.w; x++) {
      if (alpha[row + x]! < SOLID) continue;
      if (l[y] === -1) l[y] = x;
      r[y] = x;
      n[y]!++;
    }
    if (n[y]! > 0) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  if (top < 0) top = bottom = Math.floor(cell.ay);
  return { cell, l, r, n, top, bottom: Math.min(bottom, Math.ceil(cell.ay)) };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1]!;
}

/** how wide the stem is: the middle of the solid counts over the lower part of the drawing (but its very foot) */
export function stemWidthOf(p: Profile, from = p.top + 0.55 * (p.bottom - p.top)): number {
  const rows: number[] = [];
  const to = p.bottom - 0.08 * (p.bottom - p.top);
  for (let y = Math.ceil(from); y <= to; y++) if (p.n[y]! > 0) rows.push(p.n[y]!);
  return median(rows);
}

/** where the automatic cut goes: just under the cap's rim, or down at its neck */
export type Cut = 'rim' | 'neck';

/**
 * Where the cap ends: from the top, find the widest row in the upper part (the cap's rim), then go down until the
 * rows are about as narrow as the stem (a fifth of the way back up from the stem's width to the cap's). A drawing
 * whose widest row is hardly wider than its lower part (a button, an egg, a funnel) has no cap of its own: the whole
 * of it is the cap (`button`), cut at its foot. `neck` cuts lower: where the rows are as narrow as the stem itself
 * (within a tenth), so what hangs under the rim (a ring, a skirt, a jaw) goes with the cap.
 */
export function autoCut(p: Profile, by: Cut = 'rim'): { cut: number; button: boolean } {
  const span = p.bottom - p.top;
  if (span < 6) return { cut: p.bottom, button: true };
  const stem = stemWidthOf(p);
  let rim = p.top;
  for (let y = p.top; y <= p.top + 0.7 * span; y++) if (p.n[y]! > p.n[rim]!) rim = y;
  const cap = p.n[rim]!;
  if (cap < stem * 1.35 || cap - stem < 4) return { cut: p.bottom, button: true };
  const narrow = by === 'neck' ? stem * 1.1 + 1 : stem + 0.2 * (cap - stem);
  for (let y = rim; y < p.bottom; y++) if (p.n[y]! <= narrow) return { cut: y, button: false };
  return { cut: p.bottom, button: true };
}

/** the middle of the drawing on rows a … b (their mean), or the foot's x when they are empty */
export function middleOf(p: Profile, a: number, b: number): number {
  let sum = 0;
  let k = 0;
  for (let y = Math.max(0, Math.round(a)); y <= Math.min(p.cell.h - 1, Math.round(b)); y++) {
    if (p.l[y]! < 0) continue;
    sum += (p.l[y]! + p.r[y]!) / 2 + 0.5;
    k++;
  }
  return k ? sum / k : p.cell.ax;
}

/** the columns the drawing takes on rows a … b: [left, right) */
export function columnsOf(p: Profile, a: number, b: number): [number, number] {
  let lo = p.cell.w;
  let hi = 0;
  for (let y = Math.max(0, Math.round(a)); y <= Math.min(p.cell.h - 1, Math.round(b)); y++) {
    if (p.l[y]! < 0) continue;
    lo = Math.min(lo, p.l[y]!);
    hi = Math.max(hi, p.r[y]! + 1);
  }
  return lo < hi ? [lo, hi] : [0, p.cell.w];
}
