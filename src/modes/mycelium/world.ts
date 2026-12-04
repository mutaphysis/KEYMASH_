// MYCELIUM_'s world, read from a text in stages: the terrain first, then the trees and their crowns, the climate,
// what lies in the soil, what stands on the floor, what moves. Each feature reads what the stages before it placed
// (through the soil and the surface registries, or another feature's data), so features build on each other instead
// of each being handed a few arrays and ignoring the rest. Pure and DOM-free.
//
// Contract (integration.md, section 5.1). Phase 0 implemented it with the features main has (buried, trees, crown,
// climate); every later feature is one more Feature in FEATURES (the far woods were the first). A world is one slice
// of the text's forest: the session moves on to further slices, each another forest, while the climate goes on
// across them.
//
// Nothing here reads ground.ts's values at the top level: ground.ts reads the world through readWorld.
import { hash, mulberry32 } from '../../lang/rng';
import { readBuried } from './buried';
import type { Buried } from './buried';
import { CALM, readClimate } from './climate';
import type { Climate } from './climate';
import { readCrown, readFlecks, treeSeason } from './crown';
import type { Crown, Flecks } from './crown';
import { freshTrunks, readFar } from './far';
import type { FarWoods } from './far';
import { heightAt, readTerrain, TREE_SINK, WORLD } from './ground';
import type { Terrain } from './ground';
import { readHyphae } from './hyphae';
import type { Hyphae } from './hyphae';
import { readWords } from './lexicon';
import type { Words } from './lexicon';
import { readRoots } from './roots';
import type { Root } from './roots';
import { createSoil, createSurface } from './space';
import type { SoilSpace, Surface } from './space';
import { readTrees, TREE_SCALE, TRUNKS, trunkFrame } from './trees';
import type { Tree } from './trees';
import { readPlants, readShrooms } from './undergrowth';
import type { Plant, Shroom } from './undergrowth';

/** the stages, in the order they run; features of one stage run in FEATURES order, `after` may only name earlier ones */
export const STAGES = ['terrain', 'flora', 'climate', 'soil', 'surface', 'fauna'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * One feature of the forest: a pure reader that claims the space it takes while it reads.
 *
 * The climate it sees is where the forest starts: the climate runs on from there while the forest is shown (day and
 * night, weather, the season turning). So what looks different by climate (leaf colour, wetness, snow on top, light)
 * is not read into a feature's data when it can be worked out while drawing from the climate then; a feature reads
 * the climate only for what is placed once (where things stand, how many there are).
 */
export interface Feature<D = unknown> {
  /** unique; also names its random stream by default */
  readonly id: string;
  readonly stage: Stage;
  /** features (ids) that must have run first, within its stage or earlier; checked, a cycle or a later one throws */
  readonly after?: readonly string[];
  read(w: World): D;
}

/** what a feature sees while it reads */
export interface World {
  readonly src: string;
  /** which slice of the text's forest this is: 0 the first, today's; each further one a forest of its own */
  readonly slice: number;
  readonly words: Words;
  /** a random stream of the text's own for `name` in this slice: the same sequence for the same text, slice and
   * name, whatever else the world reads or in which order. A fresh stream each call */
  stream(name: string): () => number;
  readonly terrain: Terrain;
  /** the climate the forest starts in: set once the climate stage has run (reading it earlier throws) */
  readonly climate: Climate;
  /** the session's climate as it is now, when this slice comes after another (the climate goes on across slices),
   * else null: the first slice's climate comes from the text */
  readonly ongoing: Climate | null;
  /** what it stands on, given (see Stand), else null: its terrain and trees read from its own streams */
  readonly stand: Stand | null;
  /** the terrain of slice `slice` of this text: what the far woods' rows stand on, each a slice still to come */
  terrainOf(slice: number): Terrain;
  readonly soil: SoilSpace;
  readonly surface: Surface;
  /** what feature f read: f must have run already (an earlier stage or listed in `after`), else it throws */
  get<D>(f: Feature<D>): D;
}

/** a world read to its end: `get` takes any feature that ran; `parts` is what each read, by id */
export interface WorldRead extends World {
  readonly parts: ReadonlyMap<string, unknown>;
}

/** what a slice stands on, when the forest flies on to it: the far woods' front row (far.ts), the trees standing there
 * on the terrain they stand on. The text gives the rest (the soil, the roots, the mycelium, the leaves' colours) */
export interface Stand {
  trees: readonly Tree[];
  terrain: Terrain;
}

/** what else a world is read from than its text: which slice, the climate going on (see World), what it stands on,
 * its features */
export interface WorldOptions {
  slice?: number;
  ongoing?: Climate | null;
  stand?: Stand | null;
  features?: readonly Feature[];
}

/** the salts main's readers had before streams had names: kept, so the first slice of every forest stays what it
 * was. The terrain draws from the text's main stream. A Map, not an object: any name may be asked for, 'constructor'
 * too. Never changed */
const LEGACY: ReadonlyMap<string, number> = new Map([
  ['terrain', 0],
  ['buried', 0x9e3779b9],
  ['trees', 0x27d4eb2f],
  ['crown', 0x85ebca6b],
]);

/** the salt of stream `name` in a slice: in the first a legacy one, else a hash of the name (FNV-1a, like the text's
 * own); in a later one a hash of the slice and the name, legacy ones too, so it is another forest. Two names share a
 * stream only if their hashes collide, which the tests rule out for FEATURES */
export function saltOf(name: string, slice = 0): number {
  return slice === 0 ? (LEGACY.get(name) ?? hash(name)) : hash(`${slice}\u0000${name}`);
}

/** what a part of the forest is, from its feature */
export function partOf<D>(g: { parts: ReadonlyMap<string, unknown> }, f: Feature<D>): D {
  if (!g.parts.has(f.id)) throw new Error(`world: ${f.id} wasn't read`);
  return g.parts.get(f.id) as D;
}

/** one V per entry of a tuple: tsc checks a table has an entry for each */
type Each<T extends readonly unknown[], V> = { readonly [K in keyof T]: V };
/** a trunk's foot where it meets the floor, left and right of its anchor in library units (unmirrored): the
 * pictures' opaque columns TREE_SINK over the anchor at TREE_SCALE, measured once off the atlases, in TRUNKS order */
const FEET: Each<typeof TRUNKS, readonly [number, number]> = [
  [-150, 169],
  [-114, 124],
  [-119, 130],
  [-64, 85],
  [-94, 91],
  [-106, 109],
  [-120, 122],
  [-105, 105],
  [-107, 95],
  [-120, 117],
  [-112, 114],
  [-109, 109],
  [-127, 126],
  [-119, 116],
];
/** a tree stands in front (its bark a walk) when it is less than this far back (Tree.depth): those further back are
 * hazy and small, a walker on them would stand out */
const FRONT = 0.5;
/** the bark's walk ends this far under the lowest leaves over its trunk (view units): the crown's wobble and the
 * fringe hanging from its outline */
const BARK_GAP = 60;

export const TREES: Feature<Tree[]> = {
  id: 'trees',
  stage: 'flora',
  read(w) {
    const trees = w.stand ? (structuredClone(w.stand.trees) as Tree[]) : readTrees(w.stream('trees'), WORLD.x0, WORLD.x1);
    for (const t of trees) {
      const k = TREE_SCALE * t.scale;
      const [l, r] = FEET[t.trunk]!;
      w.surface.claim('trunk', 'trees', t.x + (t.flip ? -r : l) * k, t.x + (t.flip ? -l : r) * k);
    }
    return trees;
  },
};

export const CROWN: Feature<Crown> = {
  id: 'crown',
  stage: 'flora',
  after: ['trees'],
  // the crown lays the bark's walks: it alone knows how low its leaves hang over each trunk
  read(w) {
    const trees = w.get(TREES);
    const crown = readCrown(w.stream('crown'), trees, WORLD.x0, WORLD.x1);
    const feet = w.surface.claims.filter((c) => c.kind === 'trunk' && c.owner === 'trees');
    trees.forEach((t, i) => {
      if (t.depth >= FRONT || !feet[i]) return;
      // the trunk's top as render.ts places it (treeAt): its foot TREE_SINK under the floor, leaning by a shear
      const floor = heightAt(w.terrain, t.x);
      const f = trunkFrame(t);
      const h = f.ay * f.s * TREE_SCALE * t.scale * t.stretch;
      const top = floor - TREE_SINK + h * Math.cos(t.tilt);
      // the lowest underside of its pieces over the trunk (each a superellipse under its centre, crown.ts)
      let low = top;
      for (const p of crown.pieces) {
        // the trunk, from the piece's centre, in its half widths
        const u = Math.abs(p.dx / (p.dx > 0 ? p.left : p.right));
        if (p.tree !== i || u >= 1) continue;
        const ry = p.ry * TREE_SCALE;
        low = Math.min(low, top + p.bottom * TREE_SCALE + ry - ry * (1 - u ** p.round) ** (1 / p.round));
      }
      const up = Math.max(0, (low - BARK_GAP - floor) / Math.cos(t.tilt));
      w.surface.walk(feet[i].id, new Float32Array([t.x, floor, t.x + up * Math.sin(t.tilt), floor + up * Math.cos(t.tilt)]));
    });
    return crown;
  },
};

/** the far woods behind the forest (far.ts): the forest's own trunks, so after the trees; each row the forest of a
 * slice still to come, on its terrain */
/** the sun through the canopy's gaps (crown.ts readFlecks): from a stream of its own, so nothing else moves */
export const FLECKS: Feature<Flecks> = {
  id: 'flecks',
  stage: 'flora',
  read: (w) => readFlecks(w.stream('flecks')),
};

export const FAR: Feature<FarWoods> = {
  id: 'far',
  stage: 'flora',
  after: ['trees'],
  // the back row's fresh trunks from a stream of their own, so every row in front reads as it did without them
  read: (w) => {
    const trees = w.get(TREES);
    const fresh = freshTrunks(w.stream('far.fresh'), trees);
    return readFar(w.stream('far'), trees, WORLD.x0, WORLD.x1, (k) => w.terrainOf(w.slice + k), fresh);
  },
};

/** the trunks ground g stands (TRUNKS indices), its far woods' too (their back row brings a few the forest doesn't:
 * far.ts freshTrunks): what has to be fetched before it shows */
export const trunksOf = (g: { trees: readonly Tree[]; parts: ReadonlyMap<string, unknown> }): number[] =>
  [...g.trees, ...partOf(g, FAR).rows.flatMap((r) => r.trees)].map((t) => t.trunk);

/** a climate of its own, so the world's isn't the one the session keeps changing (whole: the climate's state grows) */
const copyClimate = (c: Climate): Climate => structuredClone(c);

/** the forest's climate at its start: the first slice's from the text, a later one's the session's as it is now (it
 * goes on across slices). The one place weather and words may move the season the crown drew: the crown turns to it
 * (render.ts reads its season from the crown) */
export const CLIMATE: Feature<Climate> = {
  id: 'climate',
  stage: 'climate',
  read(w) {
    const crown = w.get(CROWN);
    const climate = w.ongoing ? copyClimate(w.ongoing) : readClimate(w, crown.season);
    if (climate.season !== crown.season) {
      crown.season = climate.season;
      crown.seasons = w.get(TREES).map((t) => treeSeason(climate.season, t));
    }
    return climate;
  },
};

export const BURIED: Feature<Buried[]> = {
  id: 'buried',
  stage: 'soil',
  read: (w) => readBuried(w.stream('buried'), w.terrain.bands, WORLD.x0, WORLD.x1, w.soil),
};

/** the trees' roots, around what lies buried (it claimed its room first) */
export const ROOTS: Feature<Root[]> = {
  id: 'roots',
  stage: 'soil',
  after: ['buried'],
  read: (w) => readRoots(w.stream('roots'), w.get(TREES), w.soil),
};

/** the mycelium on the roots' fine tips, threading between them and what lies buried */
export const HYPHAE: Feature<Hyphae> = {
  id: 'hyphae',
  stage: 'soil',
  after: ['roots'],
  read: (w) => readHyphae(w.stream('hyphae'), w.get(TREES), w.get(ROOTS), w.soil, WORLD.x0, WORLD.x1),
};

/** what grows out of the moss (undergrowth.ts): the plants, clear of the trunks, on the floor and the hill behind */
export const PLANTS: Feature<Plant[]> = {
  id: 'plants',
  stage: 'flora',
  after: ['trees'],
  read: (w) => readPlants(w.stream('plants'), w.get(TREES), w.terrain, w.surface, WORLD.x0, WORLD.x1),
};

/** the mushrooms, where the net comes up under the moss, as the season the forest starts in has them */
export const MUSHROOMS: Feature<Shroom[]> = {
  id: 'mushrooms',
  stage: 'surface',
  read: (w) => readShrooms(w.stream('mushrooms'), w.get(HYPHAE).rises, w.climate.season, w.surface, WORLD.x0, WORLD.x1),
};

/** how the camera's story ends this forest (story.ts FINALES): a pick 0 … 1 on its own stream, so a forest's is the
 * same every time and the next slice's likely another */
export const FINALE: Feature<number> = {
  id: 'finale',
  stage: 'fauna',
  read: (w) => w.stream('finale')(),
};

/** every feature of the forest, in the order they run within their stage */
export const FEATURES: readonly Feature[] = [TREES, CROWN, FLECKS, FAR, PLANTS, CLIMATE, BURIED, ROOTS, HYPHAE, MUSHROOMS, FINALE];

/** features in the order they run, checked: ids unique, every `after` known and run earlier */
function plan(features: readonly Feature[]): Feature[] {
  const ids = new Set<string>();
  for (const f of features) {
    if (ids.has(f.id)) throw new Error(`world: two features are called ${f.id}`);
    ids.add(f.id);
  }
  const stage = (f: Feature) => STAGES.indexOf(f.stage);
  const order = features.map((f, i) => [f, i] as const).sort(([a, i], [b, j]) => stage(a) - stage(b) || i - j);
  const ran = new Set<string>();
  for (const [f] of order) {
    for (const a of f.after ?? []) {
      if (!ids.has(a)) throw new Error(`world: ${f.id} runs after ${a}, which isn't a feature`);
      if (!ran.has(a)) throw new Error(`world: ${f.id} runs after ${a}, which runs later (a later stage, later in its stage, or a cycle)`);
    }
    ran.add(f.id);
  }
  return order.map(([f]) => f);
}

/** one slice of a text's forest: its terrain, then every feature by stage. Slice 0 (the default) is the forest the
 * text always had; a later slice is another, as fixed by the text and its number, in the climate going on. Each
 * world holds everything it read itself (nothing here is shared between worlds), so two slices can stand at once */
export function readWorld(src: string, { slice = 0, ongoing = null, stand = null, features = FEATURES }: WorldOptions = {}): WorldRead {
  const order = plan(features);
  const seed = hash(src);
  const terrainOf = (k: number) => readTerrain(mulberry32(seed ^ saltOf('terrain', k)));
  const terrain = stand ? structuredClone(stand.terrain) : terrainOf(slice);
  const parts = new Map<string, unknown>();
  const stageOf = new Map<string, number>();
  let climate: Climate | null = null;
  const base = {
    src,
    slice,
    words: readWords(src),
    stream: (name: string) => mulberry32(seed ^ saltOf(name, slice)),
    terrain,
    ongoing,
    stand,
    terrainOf,
    soil: createSoil(terrain),
    surface: createSurface(terrain),
  };
  const climateOf = () => {
    if (!climate) throw new Error('world: the climate is read in the climate stage, after this');
    return climate;
  };
  // once the climate stage is over the world has its climate (if no feature read one: the one going on, or calm)
  const settle = () => (climate ??= (parts.get(CLIMATE.id) as Climate | undefined) ?? copyClimate(ongoing ?? CALM));
  // what `reader` may get: anything that ran, for the finished world; else an earlier stage, or listed in its after
  const getter =
    (reader: Feature | null) =>
    <D>(f: Feature<D>): D => {
      if (!parts.has(f.id)) throw new Error(`world: ${f.id} hasn't run${reader ? ` before ${reader.id}` : ''}`);
      if (reader && !(stageOf.get(f.id)! < STAGES.indexOf(reader.stage) || reader.after?.includes(f.id)))
        throw new Error(`world: ${reader.id} reads ${f.id}, which is in its stage but not in its after`);
      return parts.get(f.id) as D;
    };
  const done = STAGES.indexOf('climate');
  for (const f of order) {
    const s = STAGES.indexOf(f.stage);
    if (s > done) settle();
    const view: World = {
      ...base,
      get climate() {
        return climateOf();
      },
      get: getter(f),
    };
    parts.set(f.id, f.read(view));
    stageOf.set(f.id, s);
  }
  settle();
  return {
    ...base,
    get climate() {
      return climateOf();
    },
    get: getter(null),
    parts,
  };
}
