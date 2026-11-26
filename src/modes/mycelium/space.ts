// MYCELIUM_'s space: who takes which place, in the soil and on the floor, so features avoid, follow or react to each
// other with one set of rules instead of each its own. Readers claim what they occupy while they read (world.ts);
// later readers ask. Everything in the soil is floor-relative: x in the world, depth below the floor at that x (so it
// rides along when the floor eases). Pure and DOM-free.
//
// Contract (integration.md, section 5.2). Phase 0: stones and treasure (buried.ts) are the soil's first claims, the
// trunks' feet the floor's; pools, roots, tunnels, burrows, hyphae, logs, plants, molehills… come with their features.

/** what can take room in the soil */
export type SoilKind = 'stone' | 'treasure' | 'pool' | 'air' | 'root' | 'tunnel' | 'burrow' | 'hypha';

/** a claim's shape: a disc; a chain of capsules (x, depth, radius per point, consecutive points joined); a pool's
 * hollow (its water and the air over it, as water.glsl will draw it) */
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
   * should take at the point to slide along what is in its way instead of into it */
  steer(x: number, depth: number, heading: number, r: number, kinds?: readonly SoilKind[]): number;
  /** how wet the soil is at a point, 0 … 1 (pools' halos and water table; rain's soak comes from the climate) */
  wetAt(x: number, depth: number): number;
  /** every claim, for tests, the debug overlay and the soil map's bake */
  readonly claims: readonly { id: number; kind: SoilKind; owner: string; shape: Shape }[];
}

/** what stands on the floor */
export type SurfaceKind = 'trunk' | 'log' | 'stump' | 'plant' | 'mushroom' | 'molehill' | 'cast' | 'web' | 'snow';

/** a stretch of something walkable: a polyline in world coordinates (x, y pairs), its kind, and where it meets others
 * (a walker at `at` (0 … 1 along this one) may go on along `to` from `toAt`) */
export interface WalkPath {
  kind: 'floor' | 'bark' | 'log';
  owner: string;
  pts: Float32Array;
  joins: { at: number; to: number; toAt: number }[];
}

export interface Surface {
  /** takes the floor from x0 to x1; `height` (if given) raises the top there (a molehill, a log): topAt includes it */
  claim(kind: SurfaceKind, owner: string, x0: number, x1: number, height?: (x: number) => number): number;
  /** whether x0 … x1 is clear of every claim of `kinds` (all if omitted) */
  free(x0: number, x1: number, kinds?: readonly SurfaceKind[]): boolean;
  /** the claims over x, front first */
  at(x: number): readonly { id: number; kind: SurfaceKind; owner: string }[];
  /** the top of what lies on the floor at x: the floor's own height, or higher where a claim raises it */
  topAt(x: number): number;
  /** what walkers walk on: the floor between obstacles, the trunks' bark, the logs' tops, joined */
  walks(): readonly WalkPath[];
  readonly claims: readonly { id: number; kind: SurfaceKind; owner: string; x0: number; x1: number }[];
}
