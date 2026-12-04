// MYCELIUM_'s space: who takes which place, in the soil and on the floor, so features avoid, follow or react to each
// other with one set of rules instead of each its own. Readers claim what they occupy while they read (world.ts);
// later readers ask. Everything in the soil is floor-relative: x in the world, depth below the floor at that x (so it
// rides along when the floor eases). Pure and DOM-free.
//
// Contract (integration.md, section 5.2). Phase 0: stones and treasure (buried.ts) are the soil's first claims, the
// trunks' feet the floor's, the front trunks' bark its first walks; pools, roots, tunnels, burrows, hyphae, logs,
// plants, molehills… come with their features.
//
// Nothing here reads ground.ts's values at the top level: ground.ts reads the world (world.ts), which makes this.
import { heightAt, mossAt, SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS, WORLD } from './ground';
import type { Terrain } from './ground';

/** what can take room in the soil */
export type SoilKind = 'stone' | 'treasure' | 'pool' | 'air' | 'root' | 'tunnel' | 'burrow' | 'hypha';

/** a claim's shape: a disc; a chain of capsules (x, depth, radius per point, consecutive points joined); a pool's
 * hollow (its water and the air over it, as water.glsl will draw it: `up` over its centre, `down` under it) */
export type Shape =
  | { kind: 'disc'; x: number; depth: number; r: number }
  | { kind: 'capsules'; pts: Float32Array }
  | { kind: 'hollow'; x: number; depth: number; halfWidth: number; up: number; down: number; seed: number };

/** the nearest claim to a point: how far outside it (negative: inside), the way out (unit, x and depth), whose */
export interface Hit {
  dist: number;
  nx: number;
  nd: number;
  kind: SoilKind;
  owner: string;
  id: number;
}

export interface SoilSpace {
  /** the horizon at a point, 0 leafy humus … 3 stony, bent like soil.glsl bends them (so a feature placed in the
   * stony horizon is drawn in it) */
  horizonAt(x: number, depth: number): 0 | 1 | 2 | 3;
  /** how deep the moss reaches at x (below it the soil shows): what every feature keeps under */
  mossDepth(x: number): number;
  /** takes room; returns its id. `owner` is the feature's id */
  claim(kind: SoilKind, owner: string, shape: Shape): number;
  /** the nearest claim of `kinds` (all if omitted) within `reach` of the point, or null */
  nearest(x: number, depth: number, reach: number, kinds?: readonly SoilKind[]): Hit | null;
  /** whether a disc of radius r at the point keeps clear of every claim of `kinds` */
  free(x: number, depth: number, r: number, kinds?: readonly SoilKind[]): boolean;
  /** the one way around obstacles: the heading (radians, 0 along +x, π/2 down) a thing of radius r going `heading`
   * should take at the point to slide along what is in its way instead of into it. A step along it no longer than
   * the larger of r and STEER_AHEAD never enters a claim it was clear of (where there is a way at all) */
  steer(x: number, depth: number, heading: number, r: number, kinds?: readonly SoilKind[]): number;
  /** how wet the soil is at a point, 0 … 1 (pools' halos and water table; rain's soak comes from the climate) */
  wetAt(x: number, depth: number): number;
  /** every claim, for tests, the debug overlay and the soil map's bake */
  readonly claims: readonly { id: number; kind: SoilKind; owner: string; shape: Shape }[];
}

/** what stands on the floor */
export type SurfaceKind = 'trunk' | 'log' | 'stump' | 'plant' | 'mushroom' | 'molehill' | 'cast' | 'web' | 'snow';

/** a stretch of something walkable: a polyline in world coordinates (x, y pairs), its kind, the surface claim it runs
 * on (-1: the floor itself), and where it meets others (a walker at `at` (0 … 1 along this one) may go on along `to`
 * from `toAt`) */
export interface WalkPath {
  kind: 'floor' | 'bark' | 'log';
  owner: string;
  on: number;
  pts: Float32Array;
  joins: { at: number; to: number; toAt: number }[];
}

export interface Surface {
  /** takes the floor from x0 to x1; `height` (if given) raises the top there by that much over the floor (a molehill,
   * a log): topAt includes it. Over the floor rather than a height in the world, like the soil's depths: it rides
   * along when the floor eases */
  claim(kind: SurfaceKind, owner: string, x0: number, x1: number, height?: (x: number) => number): number;
  /** a way up from claim `on` (a trunk's bark, a log's top): world x, y pairs, starting where it meets the floor.
   * walks() joins it to the floor there */
  walk(on: number, pts: Float32Array): void;
  /** whether x0 … x1 is clear of every claim of `kinds` (all if omitted) */
  free(x0: number, x1: number, kinds?: readonly SurfaceKind[]): boolean;
  /** the claims over x, front first: the one claimed last lies on the others */
  at(x: number): readonly { id: number; kind: SurfaceKind; owner: string }[];
  /** the top of what lies on the floor at x: the floor's own height, or higher where a claim raises it */
  topAt(x: number): number;
  /** what walkers walk on: the floor (along topAt, so over whatever raises it), split where a way up starts, and
   * the ways up (the trunks' bark, the logs' tops), joined where they meet. Built once per change */
  walks(): readonly WalkPath[];
  readonly claims: readonly { id: number; kind: SurfaceKind; owner: string; x0: number; x1: number }[];
}

/** the soil's hash grid: square cells this many view units across, over x and depth */
const CELL = 16;
/** cells this far from the world's middle at most (8000 units either way): a claim reaching further is cut there */
const CELL_LIM = 500;
/** steer looks at least this far ahead of a thing's edge, whatever its size (view units) */
export const STEER_AHEAD = 8;
/** the floor's walk is a vertex this often (view units), like the ground mesh's columns */
const WALK_STEP = 8;

type SoilClaim = { id: number; kind: SoilKind; owner: string; shape: Shape };

/** cells across the grid's whole reach, either way of the middle and the middle one */
const CELLS = 2 * CELL_LIM + 1;
/** a cell's key in a grid: its column and row */
const keyOf = (i: number, j: number) => (i + 0x8000) * 0x10000 + j + 0x8000;
/** a cell's bit in a grid's occupancy */
const bitOf = (i: number, j: number) => (i + CELL_LIM) * CELLS + j + CELL_LIM;
/** a piece in a grid: its claim's id + the piece × 2²⁰ */
const PIECE = 0x100000;

/**
 * The claims of some kinds in a hash grid: per cell (keyOf), the pieces reaching into it, in the order they were
 * claimed, and a bit per cell whether any does. Made the first time a query asks for those kinds, brought up to date
 * when the next one does (`upto`: the claims looked at so far): the roots and the mycelium claim tens of thousands of
 * pieces, and nothing asks for them yet (what moves through the soil steers around stones and treasure), so they
 * are never put in a grid. The occupancy because a query looks at about five cells and finds something in one of
 * fifty: the bit is all most cells cost
 */
interface Index {
  kinds: readonly SoilKind[] | null;
  grid: Map<number, number[]>;
  occupied: Uint32Array;
  upto: number;
}

/** how many pieces a shape has in the grid: a capsule chain one per link, anything else one */
function pieces(s: Shape): number {
  return s.kind === 'capsules' ? Math.max(1, s.pts.length / 3 - 1) : 1;
}

/** the box (x0, depth0, x1, depth1) around piece `seg` of a shape */
function box(s: Shape, seg: number): [number, number, number, number] {
  if (s.kind === 'disc') return [s.x - s.r, s.depth - s.r, s.x + s.r, s.depth + s.r];
  if (s.kind === 'hollow') return [s.x - s.halfWidth, s.depth - s.up, s.x + s.halfWidth, s.depth + s.down];
  const p = s.pts;
  const a = seg * 3;
  const b = Math.min(seg + 1, p.length / 3 - 1) * 3;
  const r = Math.max(p[a + 2]!, p[b + 2]!);
  return [Math.min(p[a]!, p[b]!) - r, Math.min(p[a + 1]!, p[b + 1]!) - r, Math.max(p[a]!, p[b]!) + r, Math.max(p[a + 1]!, p[b + 1]!) + r];
}

/**
 * How far the point (x, d) lies outside piece `seg` of a shape (negative: inside), and the way out (unit: x, depth)
 * into `n`.
 * A disc exactly. A capsule link: from the nearest point on its axis, less the radius there (interpolated, so a
 * tapering link is a little off; exact where both ends are as thick). A hollow: as an ellipse until pools bring their
 * own hollow (poolCeil, poolBottom), half ellipses up and down; its distance scaled by its smallest half axis, which
 * never says more than the true distance, so it is kept clear of rather than grazed, and convex like the true one,
 * which steer relies on.
 */
function distance(s: Shape, seg: number, x: number, d: number, n: number[]): number {
  let dx: number;
  let dd: number;
  let r: number;
  if (s.kind === 'hollow') {
    const ry = d < s.depth ? s.up : s.down;
    const ex = (x - s.x) / s.halfWidth;
    const ey = (d - s.depth) / ry;
    const k = Math.hypot(ex, ey);
    // the gradient of k: the way out
    const gx = ex / s.halfWidth;
    const gy = ey / ry;
    const g = Math.hypot(gx, gy);
    n[0] = g > 0 ? gx / g : 0;
    n[1] = g > 0 ? gy / g : -1;
    return (k - 1) * Math.min(s.halfWidth, s.up, s.down);
  }
  if (s.kind === 'disc') {
    dx = x - s.x;
    dd = d - s.depth;
    r = s.r;
  } else {
    const p = s.pts;
    const a = seg * 3;
    const b = Math.min(seg + 1, p.length / 3 - 1) * 3;
    const ax = p[a]!;
    const ad = p[a + 1]!;
    const bx = p[b]! - ax;
    const bd = p[b + 1]! - ad;
    const l2 = bx * bx + bd * bd;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * bx + (d - ad) * bd) / l2)) : 0;
    dx = x - ax - bx * t;
    dd = d - ad - bd * t;
    r = p[a + 2]! + (p[b + 2]! - p[a + 2]!) * t;
  }
  const l = Math.hypot(dx, dd);
  // on the axis itself: out upward, toward the floor
  n[0] = l > 0 ? dx / l : 0;
  n[1] = l > 0 ? dd / l : -1;
  return l - r;
}

const cellOf = (v: number) => Math.max(-CELL_LIM, Math.min(CELL_LIM, Math.floor(v / CELL)));

/** whether the direction (ux, ud) heads into none of the first `end` floats of steer's walls */
function clear(walls: Float64Array, end: number, ux: number, ud: number): boolean {
  for (let i = 0; i < end; i += 3) if (walls[i]! * ux + walls[i + 1]! * ud < -1e-9) return false;
  return true;
}

class Soil implements SoilSpace {
  readonly claims: SoilClaim[] = [];
  /** the way out of the piece measured last: distance() writes it, its callers copy it right away */
  readonly #n = [0, 0];
  /** per claim, where its pieces start in #seen; how many pieces there are */
  readonly #first: number[] = [];
  #pieces = 0;
  /** per piece, the last around() that found it (#stamp) */
  #seen = new Uint32Array(0);
  #stamp = 0;
  /** what around() found: claim id, piece, … */
  #found = new Int32Array(64);
  /** steer's walls: way out x, depth, the room left, … */
  #walls = new Float64Array(48);
  /** a grid per set of kinds asked for (Index): by the query's own array (weakly: one made anew for each query
   * mustn't pile up), or every kind's; by the set's name, so two arrays of the same kinds share one */
  private readonly byArray = new WeakMap<readonly SoilKind[], Index>();
  private every: Index | null = null;
  private readonly byName = new Map<string, Index>();

  constructor(private readonly terrain: Terrain) {}

  horizonAt(x: number, depth: number): 0 | 1 | 2 | 3 {
    const t = this.terrain;
    return soilHorizon(x, heightAt(t, x) - depth, depth, t.bands, t.drift);
  }

  /** where the strip's moss ends below the floor: its picture's top STRIP_MOSS stretched by mossAt (render.ts
   * build), less the clear rows over the curve. Measured straight down rather than along the curve's normal: the
   * floor is never steep enough for that to matter (a few units on the steepest mounds) */
  mossDepth(x: number): number {
    return STRIP_H * (STRIP_MOSS * mossAt(this.terrain, x) - STRIP_LIFT);
  }

  claim(kind: SoilKind, owner: string, shape: Shape): number {
    const id = this.claims.length;
    this.claims.push({ id, kind, owner, shape });
    this.#first.push(this.#pieces);
    this.#pieces += pieces(shape);
    return id;
  }

  /** the grid of claims of `kinds` (every kind if omitted), up to date */
  private index(kinds: readonly SoilKind[] | undefined): Index {
    let ix = kinds ? this.byArray.get(kinds) : this.every;
    if (!ix) {
      // its own copy of the kinds: the caller's array may change after
      const set = kinds ? [...new Set(kinds)].sort() : null;
      const name = set ? set.join() : '*';
      ix = this.byName.get(name);
      if (!ix)
        this.byName.set(name, (ix = { kinds: set, grid: new Map(), occupied: new Uint32Array(Math.ceil((CELLS * CELLS) / 32)), upto: 0 }));
      if (kinds) this.byArray.set(kinds, ix);
      else this.every = ix;
    }
    for (; ix.upto < this.claims.length; ix.upto++) {
      const c = this.claims[ix.upto]!;
      if (ix.kinds && !ix.kinds.includes(c.kind)) continue;
      for (let seg = 0, n = pieces(c.shape); seg < n; seg++) {
        const [x0, d0, x1, d1] = box(c.shape, seg);
        const ref = c.id + seg * PIECE;
        for (let i = cellOf(x0), i1 = cellOf(x1); i <= i1; i++)
          for (let j = cellOf(d0), j1 = cellOf(d1); j <= j1; j++) {
            const key = keyOf(i, j);
            const cell = ix.grid.get(key);
            if (cell) cell.push(ref);
            else ix.grid.set(key, [ref]);
            const bit = bitOf(i, j);
            ix.occupied[bit >>> 5]! |= 1 << (bit & 31);
          }
      }
    }
    return ix;
  }

  /** every piece of a claim of `kinds` that may reach into the box, each once, in the order the cells hold them, into
   * #found (claim id, piece, …); returns how many. A box of more cells than there are pieces looks at every piece
   * instead. The roots and the mycelium ask this every step: nothing allocated here */
  private around(x0: number, d0: number, x1: number, d1: number, kinds: readonly SoilKind[] | undefined): number {
    const i0 = cellOf(x0);
    const i1 = cellOf(x1);
    const j0 = cellOf(d0);
    const j1 = cellOf(d1);
    let n = 0;
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.claims.length * 4) {
      for (const c of this.claims) {
        if (kinds && !kinds.includes(c.kind)) continue;
        for (let seg = 0, m = pieces(c.shape); seg < m; seg++) n = this.found(n, c.id, seg);
      }
      return n;
    }
    const { grid, occupied } = this.index(kinds);
    // a piece reaching into several of the box's cells is in each: the stamp hands it over once
    if (this.#seen.length < this.#pieces) {
      const seen = new Uint32Array(Math.max(this.#pieces, this.#seen.length * 2));
      seen.set(this.#seen);
      this.#seen = seen;
    }
    const stamp = ++this.#stamp;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const bit = bitOf(i, j);
        if (!(occupied[bit >>> 5]! & (1 << (bit & 31)))) continue;
        for (const ref of grid.get(keyOf(i, j))!) {
          const id = ref % PIECE;
          const seg = Math.floor(ref / PIECE);
          const at = this.#first[id]! + seg;
          if (this.#seen[at] === stamp) continue;
          this.#seen[at] = stamp;
          n = this.found(n, id, seg);
        }
      }
    return n;
  }

  /** found piece n is claim id's piece seg; returns n + 1 */
  private found(n: number, id: number, seg: number): number {
    if (2 * n + 2 > this.#found.length) {
      const more = new Int32Array(this.#found.length * 2);
      more.set(this.#found);
      this.#found = more;
    }
    this.#found[2 * n] = id;
    this.#found[2 * n + 1] = seg;
    return n + 1;
  }

  nearest(x: number, depth: number, reach: number, kinds?: readonly SoilKind[]): Hit | null {
    const n = this.around(x - reach, depth - reach, x + reach, depth + reach, kinds);
    const f = this.#found;
    let hit = -1;
    let best = reach;
    let nx = 0;
    let nd = 0;
    for (let k = 0; k < n; k++) {
      const dist = distance(this.claims[f[2 * k]!]!.shape, f[2 * k + 1]!, x, depth, this.#n);
      if (dist > best || (hit >= 0 && dist === best)) continue;
      best = dist;
      hit = f[2 * k]!;
      nx = this.#n[0]!;
      nd = this.#n[1]!;
    }
    if (hit < 0) return null;
    const c = this.claims[hit]!;
    return { dist: best, nx, nd, kind: c.kind, owner: c.owner, id: c.id };
  }

  free(x: number, depth: number, r: number, kinds?: readonly SoilKind[]): boolean {
    const n = this.around(x - r, depth - r, x + r, depth + r, kinds);
    const f = this.#found;
    for (let k = 0; k < n; k++) if (distance(this.claims[f[2 * k]!]!.shape, f[2 * k + 1]!, x, depth, this.#n) <= r) return false;
    return true;
  }

  /**
   * One rule for everything that moves through the soil: every piece whose edge lies within `ahead` of the thing's
   * edge is a wall it may not head into (its way out · heading ≥ 0). The heading is kept if no wall is in its way;
   * else it turns along a wall, to the side nearer where it was heading (the feasible direction closest to it lies
   * on a wall's tangent). The pieces are convex, so going along a wall never brings the thing closer to it. Where no
   * direction keeps off every wall (a pocket), it takes the one that keeps the most room after a step of `ahead`.
   * Already inside something, it is turned out of the deepest, the deeper the more.
   */
  steer(x: number, depth: number, heading: number, r: number, kinds?: readonly SoilKind[]): number {
    const ahead = Math.max(r, STEER_AHEAD);
    const reach = r + ahead;
    const n = this.around(x - reach, depth - reach, x + reach, depth + reach, kinds);
    const f = this.#found;
    // the walls: per wall its way out (x, depth) and the room left to it, in a buffer kept from call to call
    let walls = this.#walls;
    let end = 0;
    for (let k = 0; k < n; k++) {
      const dist = distance(this.claims[f[2 * k]!]!.shape, f[2 * k + 1]!, x, depth, this.#n);
      if (dist >= reach) continue;
      if (end + 3 > walls.length) {
        walls = new Float64Array(walls.length * 2);
        walls.set(this.#walls);
        this.#walls = walls;
      }
      walls[end++] = this.#n[0]!;
      walls[end++] = this.#n[1]!;
      walls[end++] = dist - r;
    }
    if (!end) return heading;
    const hx = Math.cos(heading);
    const hd = Math.sin(heading);
    let ux = hx;
    let ud = hd;
    let deepest = 0;
    let out = -1;
    for (let i = 0; i < end; i += 3)
      if (walls[i + 2]! < deepest) {
        deepest = walls[i + 2]!;
        out = i;
      }
    if (!clear(walls, end, hx, hd)) {
      let best = -Infinity;
      for (let i = 0; i < end; i += 3)
        for (let s = 1; s >= -1; s -= 2) {
          const tx = -walls[i + 1]! * s;
          const td = walls[i]! * s;
          const dot = tx * hx + td * hd;
          if (dot > best && clear(walls, end, tx, td)) {
            best = dot;
            ux = tx;
            ud = td;
          }
        }
      if (best === -Infinity) {
        // a pocket: the direction that leaves the most room after a step of `ahead`, among the walls' ways out and
        // a ring of others
        // (rare: a closure here costs nothing on the common way)
        let room = -Infinity;
        const tryDir = (tx: number, td: number) => {
          let worst = Infinity;
          for (let i = 0; i < end; i += 3) worst = Math.min(worst, walls[i + 2]! + ahead * (walls[i]! * tx + walls[i + 1]! * td));
          if (worst > room) {
            room = worst;
            ux = tx;
            ud = td;
          }
        };
        for (let i = 0; i < end; i += 3) tryDir(walls[i]!, walls[i + 1]!);
        for (let k = 0; k < 32; k++) tryDir(Math.cos((k * Math.PI) / 16), Math.sin((k * Math.PI) / 16));
      }
    }
    if (out >= 0) {
      const w = Math.min(1, -deepest / Math.max(r, 1));
      ux = ux * (1 - w) + walls[out]! * w;
      ud = ud * (1 - w) + walls[out + 1]! * w;
    }
    return ux === hx && ud === hd ? heading : Math.atan2(ud, ux);
  }

  /** Phase 0: dry everywhere; pools bring their halos */
  wetAt(x: number, depth: number): number {
    void x;
    void depth;
    return 0;
  }
}

/** the soil of a terrain, nothing claimed yet */
export function createSoil(terrain: Terrain): SoilSpace {
  return new Soil(terrain);
}

/** soil.glsl's constants, as there: how far borders swell and tongue, the jitter per hex vertex, the pockets */
export const HORIZON = {
  patch: 1,
  hexK: 3.4641016,
  swell: 240,
  swellScale: [620, 380],
  tongue: 110,
  tongueScale: [150, 110],
  jitter: 40,
  pockets: 0.74,
  lens: 190,
  pocketScale: 170,
} as const;

const f32 = Math.fround;
const fract = (v: number) => v - Math.floor(v);

/** noise.glsl's hash12, vnoise and fbm. The hash in the GPU's 32-bit floats, rounded step by step like it: it
 * multiplies its rounding up into values ~10⁴ before it takes their fraction, where doubles would come out
 * elsewhere. The rest in doubles, which round differently by far less than a view unit */
function hash12(px: number, py: number): number {
  const k = f32(0.1031);
  let x = fract(f32(f32(px) * k));
  let y = fract(f32(f32(py) * k));
  let z = x;
  const c = f32(33.33);
  const dot = f32(f32(f32(x * f32(y + c)) + f32(y * f32(z + c))) + f32(z * f32(x + c)));
  x = f32(x + dot);
  y = f32(y + dot);
  z = f32(z + dot);
  return fract(f32(f32(x + y) * z));
}

function vnoise(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let fx = px - ix;
  let fy = py - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  // GLSL's mix, as written there
  const mix = (p: number, q: number, k: number) => p * (1 - k) + q * k;
  return mix(mix(hash12(ix, iy), hash12(ix + 1, iy), fx), mix(hash12(ix, iy + 1), hash12(ix + 1, iy + 1), fx), fy);
}

function fbm(px: number, py: number): number {
  return 0.55 * vnoise(px, py) + 0.3 * vnoise(px * 2.03 + 7.1, py * 2.03 + 7.1) + 0.15 * vnoise(px * 4.1 + 3.3, py * 4.1 + 3.3);
}

/**
 * The horizon soil.glsl shows at world point (x, y), `depth` under the floor there: 0 leafy humus, 1 dark, 2 plain,
 * 3 stony. The shader blends the three hex vertices around a pixel, each with the horizon its own bent depth picks;
 * this takes the vertex nearest the point (the one weighted most, whose horizon the pixel mostly shows), so it agrees
 * with the picture but for a few units along a patch border, where the shader blends two.
 */
export function soilHorizon(
  x: number,
  y: number,
  depth: number,
  bands: readonly [number, number, number],
  drift: readonly [number, number],
): 0 | 1 | 2 | 3 {
  const H = HORIZON;
  // hexGrid(uv * HEX_K / PATCH): the triangle around the point, and its vertex weighted most
  const sx = ((x / SOIL_TILE) * H.hexK) / H.patch;
  const sy = ((-y / SOIL_TILE) * H.hexK) / H.patch;
  const kx = sx - 0.57735027 * sy;
  const ky = 1.15470054 * sy;
  const bx = Math.floor(kx);
  const by = Math.floor(ky);
  const fx = kx - bx;
  const fy = ky - by;
  const z = 1 - fx - fy;
  let vx: number;
  let vy: number;
  if (z > 0) {
    // weights (z, fy, fx) on b, b + (0, 1), b + (1, 0)
    [vx, vy] = z >= fy && z >= fx ? [bx, by] : fy >= fx ? [bx, by + 1] : [bx + 1, by];
  } else {
    // weights (-z, 1 - fy, 1 - fx) on b + (1, 1), b + (1, 0), b + (0, 1)
    [vx, vy] = -z >= 1 - fy && -z >= 1 - fx ? [bx + 1, by + 1] : 1 - fy >= 1 - fx ? [bx + 1, by] : [bx, by + 1];
  }
  // the vertex back in the world (hexVertex, then st → uv → world: uv runs down as y runs up)
  const wx = ((vx + 0.5 * vy) * H.patch * SOIL_TILE) / H.hexK;
  const wy = -((0.8660254 * vy * H.patch * SOIL_TILE) / H.hexK);
  let d = depth + y - wy;
  d += (fbm(wx / H.swellScale[0] + drift[0], wy / H.swellScale[1] + drift[1]) - 0.5) * H.swell;
  d += (fbm(wx / H.tongueScale[0] + drift[0] + 17, wy / H.tongueScale[1] + drift[1] + 17) - 0.5) * H.tongue;
  d += (hash12(vx + 91, vy + 91) - 0.5) * H.jitter;
  const px = wx / H.pocketScale + drift[0] * 1.3 + 40;
  const py = wy / H.pocketScale + drift[1] * 1.3 + 40;
  if (vnoise(px, py) > H.pockets) d += vnoise(px * 0.37 + 9, py * 0.37 + 9) < 0.5 ? -H.lens : H.lens;
  return d < bands[0] ? 0 : d < bands[1] ? 1 : d < bands[2] ? 2 : 3;
}

type SurfaceClaim = { id: number; kind: SurfaceKind; owner: string; x0: number; x1: number };

class Floor implements Surface {
  readonly claims: SurfaceClaim[] = [];
  /** the claims that raise the top, by id */
  private readonly raised = new Map<number, (x: number) => number>();
  /** the ways up, in the order they came */
  private readonly ways: { on: number; pts: Float32Array }[] = [];
  /** walks(), until the next claim or way */
  #walks: WalkPath[] | null = null;

  constructor(private readonly terrain: Terrain) {}

  claim(kind: SurfaceKind, owner: string, x0: number, x1: number, height?: (x: number) => number): number {
    const id = this.claims.length;
    this.claims.push({ id, kind, owner, x0: Math.min(x0, x1), x1: Math.max(x0, x1) });
    if (height) this.raised.set(id, height);
    this.#walks = null;
    return id;
  }

  walk(on: number, pts: Float32Array): void {
    this.ways.push({ on, pts });
    this.#walks = null;
  }

  free(x0: number, x1: number, kinds?: readonly SurfaceKind[]): boolean {
    const a = Math.min(x0, x1);
    const b = Math.max(x0, x1);
    return !this.claims.some((c) => (!kinds || kinds.includes(c.kind)) && c.x0 < b && a < c.x1);
  }

  at(x: number): readonly SurfaceClaim[] {
    return this.claims.filter((c) => c.x0 <= x && x <= c.x1).reverse();
  }

  topAt(x: number): number {
    let up = 0;
    for (const [id, height] of this.raised) {
      const c = this.claims[id]!;
      if (c.x0 <= x && x <= c.x1) up = Math.max(up, height(x));
    }
    return heightAt(this.terrain, x) + up;
  }

  /** the floor from WORLD.x0 to x1 cut where ways up start (each cut a node: the segment ending there, the one
   * starting there, every way up starting there), segments first, then the ways up in the order they came */
  walks(): readonly WalkPath[] {
    if (this.#walks) return this.#walks;
    const foot = (w: { pts: Float32Array }) => Math.max(WORLD.x0, Math.min(WORLD.x1, w.pts[0] ?? 0));
    const cuts = [...new Set(this.ways.map(foot))].filter((x) => x > WORLD.x0 && x < WORLD.x1).sort((a, b) => a - b);
    const ends = [WORLD.x0, ...cuts, WORLD.x1];
    const out: WalkPath[] = [];
    for (let s = 0; s + 1 < ends.length; s++) {
      const a = ends[s]!;
      const b = ends[s + 1]!;
      const n = Math.max(1, Math.ceil((b - a) / WALK_STEP));
      const pts = new Float32Array((n + 1) * 2);
      for (let i = 0; i <= n; i++) {
        const x = i === n ? b : a + ((b - a) * i) / n;
        pts[i * 2] = x;
        pts[i * 2 + 1] = this.topAt(x);
      }
      out.push({ kind: 'floor', owner: 'terrain', on: -1, pts, joins: [] });
    }
    const segs = out.length;
    // per node (an x on the floor), the paths meeting there and where along each
    const nodes = new Map<number, { path: number; at: number }[]>();
    const meet = (x: number, path: number, at: number) => {
      const node = nodes.get(x);
      if (node) node.push({ path, at });
      else nodes.set(x, [{ path, at }]);
    };
    for (let s = 0; s < segs; s++) {
      if (s > 0) meet(ends[s]!, s, 0);
      if (s + 1 < segs) meet(ends[s + 1]!, s, 1);
    }
    for (const w of this.ways) {
      const c = this.claims[w.on];
      meet(foot(w), out.length, 0);
      out.push({ kind: c?.kind === 'log' ? 'log' : 'bark', owner: c?.owner ?? '', on: w.on, pts: w.pts, joins: [] });
    }
    // a way up starting at the world's edge meets the floor's end there
    for (const [x, node] of nodes)
      if (x <= WORLD.x0 || x >= WORLD.x1) node.push(x <= WORLD.x0 ? { path: 0, at: 0 } : { path: segs - 1, at: 1 });
    for (const node of nodes.values())
      for (const a of node) for (const b of node) if (a !== b) out[a.path]!.joins.push({ at: a.at, to: b.path, toAt: b.at });
    this.#walks = out;
    return out;
  }
}

/** the floor of a terrain, nothing claimed yet */
export function createSurface(terrain: Terrain): Surface {
  return new Floor(terrain);
}
