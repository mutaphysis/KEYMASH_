// A strip laid along a curve, the way the floor (layers/ground.ts) and the hill behind it (layers/ridge.ts) are: the
// mesh's columns, the strip's scale, the normal its bottom hangs along.
import { WORLD } from '../ground';

/**
 * One strip width covers this much of the curve: 0.243 units per texel, so the strip's 589 rows are about 38 cm
 * (3.75 units per cm). Measured off the picture: its clover leaves (2–3 cm, 35–49 px) and oak and beech leaves
 * (7–12 and 5–10 cm, 120 and 78 px) give about 0.65 mm per pixel. The soils take the same scale.
 */
export const STRIP_TILE = 335;
/** columns of the mesh, this far apart */
export const COL = 8;
/** the mesh reaches this far past the world's sides: the strip's bottom leans with the slope, so where the columns end
 * the soil below them would stop short of the view's edge */
export const MARGIN = 320;
/** how many columns, from x = WORLD.x0 - MARGIN */
export const COLS = Math.floor((WORLD.x1 - WORLD.x0 + 2 * MARGIN) / COL) + 1;
/** the strip's top edge sits this share of its height above the curve: its clear rows above the moss */
export const LIFT = 0.1;

/** the normal into the ground under curve `f` at x, blended with straight down so steep bits don't fold over */
export function inward(f: (x: number) => number, x: number): [number, number] {
  const ty = f(x + COL) - f(x - COL);
  const tl = Math.hypot(2 * COL, ty);
  const nx = (ty / tl) * 0.6;
  const ny = ((-2 * COL) / tl) * 0.6 - 0.4;
  const nl = Math.hypot(nx, ny);
  return [nx / nl, ny / nl];
}

/** line indices over a mesh of three rows per column (top, middle, bottom: each column's vertices one after the
 * other): the upper rows' edges, then the lower rows'. The middle row's horizontals count as upper */
export function rowEdges(): { upper: number[]; lower: number[] } {
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < COLS; i++) {
    const a = i * 3;
    const b = a + 3;
    upper.push(a, a + 1);
    lower.push(a + 1, a + 2);
    if (i + 1 < COLS) {
      upper.push(a, b, a + 1, b + 1, a + 1, b);
      lower.push(a + 2, b + 2, a + 2, b + 1);
    }
  }
  return { upper, lower };
}

/** triangle indices over the same mesh: two quads per column pair, upper and lower */
export function rowTriangles(): Uint16Array {
  const idx = new Uint16Array((COLS - 1) * 12);
  for (let i = 0; i + 1 < COLS; i++) {
    const a = i * 3;
    const b = a + 3;
    for (const r of [0, 1]) idx.set([a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1], i * 12 + r * 6);
  }
  return idx;
}
