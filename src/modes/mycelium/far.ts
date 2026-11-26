// MYCELIUM_'s far woods (after mycelium/09-farwoods-v2): rows of trees standing further back than the forest, each one
// of the forest's own trunks (their pictures are on the GPU anyway, so a far tree costs no download), at uneven gaps
// that stay open, each row on a floor of its own that its trees stand in. Pure and DOM-free: where each stands is read
// once per slice from the world's own 'far' stream; how far it has faded into the air is drawn from the climate as it
// is then (layers/far.ts, shaders/far.glsl).
//
// The camera has no perspective, so depth is a row's own units: a row at depth d sees d times the world around the
// camera's centre. A point at x, y in its row shows at cam + (x - cam) / d, cam + (y - cam) / d: 1/d the size, panning
// 1/d as fast, its floor sinking toward the camera's height the further back it stands. The parallax of real depth.
import { frames } from './assets/manifest.json';
import { TREE_SCALE, TRUNKS } from './trees';
import type { Tree, TrunkFrame } from './trees';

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

/**
 * A row's floor, in its row's units: a line about 0 (the eye's height far off) rising and falling in a few long
 * swells, each amplitude, wavelength and a phase of its own. Its top is ragged with moss, at most FAR_RAG below the
 * line (shaders/far.glsl, farRag), and soft for FAR_SOFT above it. Everything under it is the floor, so a tree's foot
 * set below the ragged top is hidden whatever the camera does.
 */
export interface FarFloor {
  waves: readonly (readonly [amplitude: number, wavelength: number, phase: number])[];
}
/** the floor's swells: amplitude and wavelength, row units (a tree is about 1100 tall); each row stretches its
 * wavelengths by 0.8 … 1.25 and takes its own phases */
const FLOOR_WAVES = [
  [55, 5200],
  [26, 2100],
  [8, 760],
] as const;
/** the floor's top never strays further than this from 0 */
export const FAR_SWING = FLOOR_WAVES.reduce((s, [a]) => s + a, 0);
/** how far the moss of the floor's top dips below its line, and how soft its edge is above it (row units) */
export const FAR_RAG = 30;
export const FAR_SOFT = 24;
/** a tree's foot lies at least FOOT_COVER under the lowest ragged top across its picture's width, and up to
 * FOOT_SINK more (each tree its own: some stand deeper in their floor) */
const FOOT_COVER = 16;
const FOOT_SINK = 40;

/** a far tree */
export interface FarTree {
  /** its row (FAR_ROWS) */
  row: number;
  /** where it stands, in its row's units: across, and its foot, under its floor's top all across its picture */
  x: number;
  foot: number;
  /** which trunk (trees.ts, TRUNKS), mirrored or not, its size against the forest's (TREE_SCALE), stretched taller
   * so its top is far out of sight */
  trunk: number;
  flip: boolean;
  scale: number;
  stretch: number;
}

/** the far woods: a floor per row, and the trees standing in them, row by row from the back */
export interface FarWoods {
  floors: FarFloor[];
  trees: FarTree[];
}

/** the height of floor f's line at x, in its row's units */
export function farFloorAt(f: FarFloor, x: number): number {
  let y = 0;
  for (const [a, l, p] of f.waves) y += a * Math.sin((x / l) * 2 * Math.PI + p);
  return y;
}

/** where a far tree's picture spans in its row's units: its left and right edges, its height (to the top of the
 * picture over its foot, stretched) and the picture's frame */
export function farBox(t: FarTree): { left: number; right: number; height: number; frame: (typeof frames)[TrunkFrame] } {
  const f = frames[TRUNKS[t.trunk]!];
  const k = TREE_SCALE * t.scale;
  const w = f.w * f.s * k;
  // the anchor's share of the width, from the left as drawn
  const ax = t.flip ? 1 - f.ax / f.w : f.ax / f.w;
  return { left: t.x - ax * w, right: t.x + (1 - ax) * w, height: f.h * f.s * k * t.stretch, frame: f };
}

/** the lowest the floor's ragged top comes over x0 … x1 */
function floorLow(f: FarFloor, x0: number, x1: number): number {
  let low = Infinity;
  const n = Math.max(2, Math.ceil((x1 - x0) / 12));
  for (let i = 0; i <= n; i++) low = Math.min(low, farFloorAt(f, x0 + ((x1 - x0) * i) / n));
  return low - FAR_RAG;
}

/** the far woods behind a forest of `trees` spanning x0 … x1, `r` its stream: row by row from the back its trees,
 * across all the row can show, in x order; then each row's floor, and each tree's foot under its floor's top all
 * across its picture (so its roots never float). The trees are read first, so they stand where they stood before the
 * floors came. Only trunks the forest stands: their pictures are here already */
export function readFar(r: () => number, trees: readonly Tree[], x0: number, x1: number): FarWoods {
  const trunks = [...new Set(trees.map((t) => t.trunk))];
  const far: FarTree[] = [];
  const sink: number[] = [];
  if (trunks.length) {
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
          foot: 0,
        });
        sink.push(FOOT_COVER + FOOT_SINK * r());
        x += d * (g0 + r() * (g1 - g0));
      }
    });
  }
  const floors: FarFloor[] = FAR_ROWS.map(() => ({
    waves: FLOOR_WAVES.map(([a, l]) => [a, l * (0.8 + 0.45 * r()), r() * 2 * Math.PI] as const),
  }));
  far.forEach((t, i) => {
    const box = farBox(t);
    t.foot = floorLow(floors[t.row]!, box.left, box.right) - sink[i]!;
  });
  return { floors, trees: far };
}
