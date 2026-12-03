// MYCELIUM_'s far woods (after mycelium/09-farwoods-v2): rows of trees standing further back than the forest, each one
// of the forest's own trunks (their pictures are on the GPU anyway, so a far tree costs no download; the back row
// also FAR_FRESH others, fetched with the forest: readFar), each row on a
// floor of its own that its trees stand in. Pure and DOM-free: what each row is, is read once per slice from the
// world's own 'far' stream; how far it has faded into the air is drawn from the climate as it is then (layers/far.ts,
// shaders/far.glsl).
//
// The camera has no perspective, so depth is a row's own units: a row at depth d sees d times the world around the
// camera's centre. A point at x, y in its row shows at cam + (x - cam) / d, cam + (y - cam) / d: 1/d the size, panning
// 1/d as fast, its floor sinking toward the camera's height the further back it stands. The parallax of real depth.
//
// Every row is a forest still to come: the rows stand FAR_STEP apart, the front one FAR_STEP behind the forest, and
// the row at depth 1 + k FAR_STEP is the forest k slices on, on that slice's own terrain, its trees read by the
// forest's own rules (trees.ts readTrees, only denser in view, as a forest further off is). The forest moving on
// (director.ts) flies one step forward: every row comes one closer, the front one arrives where the forest stood, and
// the next slice stands on it (world.ts Stand: its trees and terrain, the text giving the rest) and takes the woods
// over as they are then (onward). Nothing in the far woods is ever swapped while it shows, but for an edit's forest,
// which takes the front row in the mist (ahead).
import { heightAt } from './ground';
import type { Terrain } from './ground';
import { frames } from './assets/manifest.json';
import { ALL_TRUNKS, TREE_SCALE, TRUNKS, readTrees } from './trees';
import type { Tree, TrunkFrame } from './trees';

/** how far apart the rows stand, and the forest from the front one: what a journey flies */
export const FAR_STEP = 1;
/** the rows' depths, back to front, FAR_STEP apart: how blurred and fogged a row is follows its depth
 * (shaders/fardepth.glsl), so a row coming closer clears */
export const FAR_ROWS: readonly number[] = [6, 5, 4, 3, 2];
/** the depth of the front row (the next slice's forest) and of the back one */
export const FAR_FRONT = FAR_ROWS[FAR_ROWS.length - 1]!;
export const FAR_BACK = FAR_ROWS[0]!;
/** the widest half view the rows must fill (the least zoom on a wide screen); at most FAR_MAX far trees */
export const FAR_REACH = 1900;
export const FAR_MAX = 320;
/** how far the moss of a row's floor dips below its line, and how soft its edge is above it (row units) */
export const FAR_RAG = 30;
export const FAR_SOFT = 24;
/** how far a row's floor stands over its terrain's floor while the row stands back (row units: 13 cm). A far tree is
 * a flat picture that doesn't bend with the floor under it, so on a slope the cut corners of its foot stood out of
 * the floor; a row coming to depth 1 sinks to its terrain's floor, where the forest it becomes stands
 * (shaders/fardepth.glsl farLift) */
export const FAR_LIFT = 50;
/** how many trunks the back row stands that its forest doesn't. Every row is read from its forest's trunks and the
 * next forest stands on the front row: without new ones each forest's trunks were some of the last one's, and after a
 * few journeys the woods were the same handful of trees for good */
export const FAR_FRESH = 2;

/** a row: how deep it stands now, the terrain it stands on (its floor's line is that terrain's floor), its trees in x
 * order: those over the world's width the forest it will be, the rest the same forest on either side */
export interface FarRow {
  depth: number;
  terrain: Terrain;
  trees: Tree[];
}

/** the far woods: their rows, back to front */
export interface FarWoods {
  rows: FarRow[];
}

/** the height of row r's floor's line at x, in its row's units */
export function farFloorAt(r: FarRow, x: number): number {
  return heightAt(r.terrain, x);
}

/** where a far tree's picture spans in its row's units: its left and right edges, its height (to the top of the
 * picture over its foot, stretched) and the picture's frame */
export function farBox(t: Tree): { left: number; right: number; height: number; frame: (typeof frames)[TrunkFrame] } {
  const f = frames[TRUNKS[t.trunk]!];
  const k = TREE_SCALE * t.scale;
  const w = f.w * f.s * k;
  // the anchor's share of the width, from the left as drawn
  const ax = t.flip ? 1 - f.ax / f.w : f.ax / f.w;
  return { left: t.x - ax * w, right: t.x + (1 - ax) * w, height: f.h * f.s * k * t.stretch, frame: f };
}

/** how far either side of the world a row at depth d reaches: all it shows, even a step closer */
export const farReach = (d: number) => FAR_REACH * (d + FAR_STEP);

/** FAR_FRESH trunks (TRUNKS indices) that the forest of `trees` doesn't stand, picked by `r` */
export function freshTrunks(r: () => number, trees: readonly Tree[]): number[] {
  const free = ALL_TRUNKS.filter((k) => !trees.some((t) => t.trunk === k));
  const out: number[] = [];
  while (out.length < FAR_FRESH && free.length) out.push(free.splice(Math.floor(r() * free.length), 1)[0]!);
  return out;
}

/**
 * The far woods behind a forest of `trees` over x0 … x1, `r` its stream, `terrainOf(k)` the terrain of the slice k
 * on: row by row from the back, the forest it will be, its trees read as a forest's are, world-wide stretch by
 * stretch across all the row can show. The trunks the forest stands, their pictures here already; the back row also
 * the `fresh` ones (freshTrunks): it is the one row of a slice's own woods a journey keeps (onward), so new trunks
 * come into the forests to come. Whoever shows the woods fetches those too (player.ts trunksOf).
 */
export function readFar(
  r: () => number,
  trees: readonly Tree[],
  x0: number,
  x1: number,
  terrainOf: (k: number) => Terrain,
  fresh: readonly number[] = [],
): FarWoods {
  const own = [...new Set(trees.map((t) => t.trunk))].sort((a, b) => a - b);
  const back = [...new Set([...own, ...fresh])].sort((a, b) => a - b);
  const w = x1 - x0;
  return {
    rows: FAR_ROWS.map((depth) => {
      const terrain = terrainOf(Math.round((depth - 1) / FAR_STEP));
      const trunks = depth === FAR_BACK ? back : own;
      if (!trunks.length) return { depth, terrain, trees: [] };
      const reach = farReach(depth);
      const n = Math.ceil(reach / w);
      // the world's own stretch first: the forest it will be is read the same whatever the row's width
      const row = readTrees(r, x0, x1, trunks);
      for (let k = 1; k <= n; k++) {
        for (const side of [-1, 1])
          row.push(...readTrees(r, x0 + side * k * w, x1 + side * k * w, trunks).filter((t) => t.x > x0 - reach && t.x < x1 + reach));
      }
      return { depth, terrain, trees: row.sort((a, b) => a.x - b.x) };
    }),
  };
}

/** the forest the front row of woods `w` is, over x0 … x1: what the next slice stands on */
export function frontOf(w: FarWoods, x0: number, x1: number): { trees: Tree[]; terrain: Terrain } | null {
  const row = w.rows.find((r) => r.depth === FAR_FRONT);
  return row ? { trees: row.trees.filter((t) => t.x >= x0 && t.x < x1), terrain: row.terrain } : null;
}

/** woods `w` with its front row `row` (an edit's forest, at FAR_FRONT) */
export function ahead(w: FarWoods, row: FarRow): FarWoods {
  const rows = [...w.rows.filter((r) => r.depth !== FAR_FRONT), { ...row, depth: FAR_FRONT }];
  return { rows: rows.sort((a, b) => b.depth - a.depth) };
}

/** the woods a slice takes over from the one before, once the journey has flown FAR_STEP: every row of `from` one
 * step closer (its front row, the slice's own forest now, where that stands until the journey ends: settled), behind
 * them the back row of its own woods `own` */
export function onward(from: FarWoods, own: FarWoods): FarWoods {
  const back = own.rows.find((r) => r.depth === FAR_BACK);
  return { rows: [...(back ? [back] : []), ...from.rows.map((r) => ({ ...r, depth: r.depth - FAR_STEP }))] };
}

/** woods `w` without the rows nearer than FAR_FRONT: the one that came to stand where its forest stands */
export function settled(w: FarWoods): FarWoods {
  return { rows: w.rows.filter((r) => r.depth >= FAR_FRONT) };
}
