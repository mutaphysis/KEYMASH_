// MYCELIUM_'s far woods (after mycelium/09-farwoods-v2): rows of trees standing further back than the forest, each one
// of the forest's own trunks (their pictures are on the GPU anyway, so a far tree costs no download), at uneven gaps
// that stay open. Pure and DOM-free: where each stands is read once per slice from the world's own 'far' stream; how
// far it has faded into the air is drawn from the climate as it is then (layers/far.ts, shaders/far.frag).
//
// The camera has no perspective, so depth is a row's own units: a row at depth d sees d times the world around the
// camera's centre. A tree at x in its row shows at cam + (x - cam) / d: 1/d the size, panning 1/d as fast, its floor
// sinking toward the camera's height the further back it stands. The parallax of real depth.
import type { Tree } from './trees';

export interface FarRow {
  /** how deep it stands: its trees 1/depth the size, panning 1/depth as fast */
  depth: number;
  /** the gap between its trees on screen, view units, a range */
  gap: readonly [number, number];
  /** its blur, a mip bias */
  blur: number;
  /** how far it has faded into the sky, 0 … 1 */
  fog: number;
}

/** the rows, back to front. Gaps stay open, or the rows merge into a wall */
export const FAR_ROWS: readonly FarRow[] = [
  { depth: 6.5, gap: [150, 330], blur: 3.4, fog: 0.86 },
  { depth: 4, gap: [170, 380], blur: 2.7, fog: 0.74 },
  { depth: 2.6, gap: [220, 460], blur: 2, fog: 0.57 },
  { depth: 1.7, gap: [300, 620], blur: 1.3, fog: 0.4 },
];
/** the widest half view the rows must fill (the least zoom on a wide screen); at most FAR_MAX far trees */
export const FAR_REACH = 1900;
export const FAR_MAX = 200;

/** a far tree */
export interface FarTree {
  /** its row (FAR_ROWS) */
  row: number;
  /** where it stands, in its row's units: across, and its foot about the row's floor (0, at the eye's height) */
  x: number;
  foot: number;
  /** which trunk (trees.ts, TRUNKS), mirrored or not, its size against the forest's (TREE_SCALE), stretched taller
   * so its top is far out of sight */
  trunk: number;
  flip: boolean;
  scale: number;
  stretch: number;
}

/** the far woods behind a forest of `trees` spanning x0 … x1, `r` its stream: row by row from the back, each across
 * all the row can show, in x order. Only trunks the forest stands: their pictures are here already */
export function readFar(r: () => number, trees: readonly Tree[], x0: number, x1: number): FarTree[] {
  const trunks = [...new Set(trees.map((t) => t.trunk))];
  const far: FarTree[] = [];
  if (!trunks.length) return far;
  FAR_ROWS.forEach((row, i) => {
    const d = row.depth;
    const [g0, g1] = row.gap;
    for (let x = x0 - FAR_REACH * d + r() * g1 * d; x < x1 + FAR_REACH * d && far.length < FAR_MAX;) {
      far.push({
        row: i,
        x,
        trunk: trunks[Math.floor(r() * trunks.length)]!,
        flip: r() < 0.5,
        scale: 0.8 + 0.4 * r(),
        stretch: 1.2 + 0.4 * r(),
        foot: (r() - 0.5) * 50 * d,
      });
      x += d * (g0 + r() * (g1 - g0));
    }
  });
  return far;
}
