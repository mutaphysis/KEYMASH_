// MYCELIUM_'s world, read from a text in stages: the terrain first, then the trees and their crowns, the climate,
// what lies in the soil, what stands on the floor, what moves. Each feature reads what the stages before it placed
// (through the soil and the surface registries, or another feature's data), so features build on each other instead
// of each being handed a few arrays and ignoring the rest. Pure and DOM-free.
//
// Contract (integration.md, section 5.1). Phase 0 implements it with the features main has (buried, trees, crown);
// every later feature is one more Feature in FEATURES.
import type { Climate } from './climate';
import type { Words } from './lexicon';
import type { SoilSpace, Surface } from './space';
import type { Terrain } from './ground';

/** the stages, in the order they run; features of one stage run in FEATURES order, `after` may only name earlier ones */
export const STAGES = ['terrain', 'flora', 'climate', 'soil', 'surface', 'fauna'] as const;
export type Stage = (typeof STAGES)[number];

/** one feature of the forest: a pure reader that claims the space it takes while it reads */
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
  readonly words: Words;
  /** a random stream of the text's own for `name`: the same sequence for the same text and name, whatever else the
   * world reads or in which order. A fresh stream each call */
  stream(name: string): () => number;
  readonly terrain: Terrain;
  /** the climate's targets: set once the climate stage has run (reading it earlier throws) */
  readonly climate: Climate;
  readonly soil: SoilSpace;
  readonly surface: Surface;
  /** what feature f read: f must have run already (an earlier stage or listed in `after`), else it throws */
  get<D>(f: Feature<D>): D;
}
