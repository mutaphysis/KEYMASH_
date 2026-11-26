// MYCELIUM_'s picture is made of layers: each a part of the forest (the sky, the hill, the floor, the trunks, what lies
// buried, …) that builds its meshes when a forest is set, may work on the CPU each frame and draws at the places in
// painter's order it declares. render.ts (ForestRenderer) keeps what they share: the camera, the target, the programs,
// the canopy and its shade map, the frame loop over the anchors, post and the wireframe. A new feature is a new layer
// file in layers/ and one line in the renderer's list, instead of fields, a build step and draws spliced into one class.
import type { GL, Value } from '../../engine/gl';
import type { Assets } from './assets';
import type { ClimateNow, RGB } from './climate';
import type { Ground } from './ground';
import type { Programs } from './shaders';

export type RGBA = [number, number, number, number];

/**
 * The places in painter's order a layer can draw at, back to front. Each is also a depth: the canopy, drawn first,
 * writes its pieces' depths; every layer is tested against them, so leaves in front hide it and leaves behind don't.
 * An anchor nobody draws at takes no depth, so the depths stay the same whatever anchors are added.
 *
 *   sky          the air behind everything, full screen
 *   far          far off, in front of the sky: distant woods
 *   ridge        the mossy hill behind the floor
 *   floor.back   rooted in the floor, behind its moss: the strip's tufts drawn next cover their feet (undergrowth,
 *                the back veil of a ground fog)
 *   ground       the forest floor: its strip along the curve and the soil horizons below
 *   soil.voids   holes and water in the soil, over the soil: tunnels, burrows, pools
 *   soil.roots   roots, over the soil and its holes
 *   soil.fungi   hyphae, over the roots they sheath
 *   air.back     in the air and on the floor behind every tree, behind every canopy piece: god rays, rain and snow
 *                (their pass behind the leaves), leaves falling behind, sheet webs, fog's middle veil
 *   tree.*       the forest, tree by tree from the back (crown.ts sorts them, forestOrder steps through them): each
 *                tree's canopy pieces behind its trunk, then `tree.behind`, `tree.trunk` (the trunks), `tree.front`,
 *                then its other pieces. The three share the trunk's depth: drawn in that order, all hidden by the
 *                pieces in front of the trunk (a snail on the bark, a beetle at its foot). Called once per tree
 *   floor.front  on the floor in front of every tree: logs, molehills, cast heaps, walkers out in the open
 *   soil.front   in the soil in front of everything rooted in it: what lies buried, worms, the mole. It comes after
 *                the trunks because their feet are sunk into the floor and painted as the floor below it
 *                (shaders/tree.frag): a stone lying in the soil there must cover the foot, not hide behind it. Its
 *                depth, nearer than any canopy piece, is moot: no piece reaches into the soil
 *   air.front    nearer than every canopy piece (every anchor after the forest is), so nothing hides it: rain, snow
 *                and sun shafts in front of the lowest leaves (their second pass, masked to the air in front),
 *                fireflies, leaves falling in front
 */
export const ANCHORS = [
  'sky',
  'far',
  'ridge',
  'floor.back',
  'ground',
  'soil.voids',
  'soil.roots',
  'soil.fungi',
  'air.back',
  'tree.behind',
  'tree.trunk',
  'tree.front',
  'floor.front',
  'soil.front',
  'air.front',
] as const;
export type Anchor = (typeof ANCHORS)[number];
/** the anchors repeated once per tree, in the forest's order */
export type TreeAnchor = 'tree.behind' | 'tree.trunk' | 'tree.front';
export const TREE_ANCHORS: readonly TreeAnchor[] = ['tree.behind', 'tree.trunk', 'tree.front'];
export const isTreeAnchor = (a: Anchor): a is TreeAnchor => a.startsWith('tree.');

/** the one clock every layer and the renderer take time from */
export interface Clock {
  /** seconds drawn so far, and this frame's step */
  time: number;
  dt: number;
  /** seconds since the forest drawn was set (setGround): growth starts here */
  age: number;
  /** prefers-reduced-motion, read once: nothing moves on its own (a layer reads this, never matchMedia) */
  readonly gentle: boolean;
}

/**
 * What a frame's programs share: each takes the ones it declares (Program.use). One owner per group, so no two
 * layers write the same value:
 *   camera                 uCam (camera.glsl): the renderer, each frame
 *   climate                uSkyHigh, uSkyLow, uLight, uTint, uDeep (env.glsl): the renderer, from airOf each frame
 *   the ground drawn       uDrift, uBands (noise, soil.glsl): the renderer, each frame
 *   the shade map          uShadeMap, uShadeRect, uShadeGrid (shademap.glsl): the renderer
 *   the floor              uStrip, uCellSeed (strip.glsl: the floor's strip unless a program sets its own, as the hill
 *                          and the crowns do), uGroundAt, uGroundCols, uLift, uMossV (groundat.glsl), uSoil, uSoilTile,
 *                          uSoilGain (soil.glsl), uEarth (the soil's colour), uMossFill, uMossTile (mossfill.glsl):
 *                          the ground layer (layers/ground.ts)
 */
export type Shared = {
  uCam: Float32Array;
  uSkyHigh: RGB;
  uSkyLow: RGB;
  uLight: RGB;
  uTint: RGB;
  uDeep: RGB;
  uDrift: Value;
  uBands: Value;
  uShadeMap: WebGLTexture | null;
  uShadeRect: number[];
  uShadeGrid: number[];
  uStrip: WebGLTexture | null;
  uCellSeed: number;
  uGroundAt: WebGLTexture | null;
  uGroundCols: number[];
  uLift: number;
  uMossV: number;
  uSoil: WebGLTexture | null;
  uSoilTile: number;
  uSoilGain: RGB;
  uEarth: RGB;
  uMossFill: WebGLTexture | null;
  uMossTile: number;
};

/** what the camera shows this frame: its centre and half its size in view units, the screen's width / height */
export interface View {
  x: number;
  y: number;
  hw: number;
  hh: number;
  aspect: number;
}

/** what a layer draws with. One object, refreshed each frame; valid during draw() and wire() only */
export interface DrawCtx {
  gl: GL;
  p: Programs;
  common: Shared;
  clock: Clock;
  /** the climate as it is now. The season, the time of day and the weather go on while a forest stands (climate.ts
   * steps them), so a layer reads them here, never from the ground (its `climate` and `crown.season` are where the
   * text started them) */
  climate: ClimateNow;
  /** the ground drawn: during an edit, on its way to the new one (mixGround) */
  ground: Ground;
  view: View;
  /** a vertex array with nothing in it, for the full-screen triangle (screen.vert) */
  empty: WebGLVertexArrayObject;
  /** at a tree anchor, the tree (its index in ground.trees); else -1 */
  tree: number;
  /** whether the draw before this one was this layer's, nothing in between: its program, textures and vertex array
   * are still bound (the trunks draw one after the other, so each needn't set everything again) */
  follows: boolean;
  /** draws from here on lie at this anchor's depth (a tree anchor's: that tree's). The frame sets it before each
   * draw() already; a layer that also draws at another of its anchors in the same call says so */
  at(anchor: Anchor, tree?: number): void;
}

/** debug wireframe: one colour per shader or material (straight RGBA); `tris` per draw, as drawn */
export interface WireMaterial {
  name: string;
  color: RGBA;
  tris: number;
}

/**
 * A part of the picture. The renderer calls, in this order: setup() (again after a lost context came back: every GL
 * object went with the old one, so it makes them anew; the renderer lives as long as the page, so there is no other
 * teardown), upload() once the pictures are here (again after setup), build() on every ground (a new forest, and each
 * frame while an edit eases it in), then per frame frame() and draw() at each of its anchors. A layer draws
 * premultiplied over what lies behind (the frame turns that blend on), tested against the canopy's depth, writing none.
 * Its programs are entries of PROGRAMS (shaders/index.ts).
 */
export interface Layer {
  readonly id: string;
  /** where it draws (ANCHORS); a tree anchor is called once per tree, back to front */
  readonly anchors: readonly Anchor[];
  setup(gl: GL): void;
  /** the mode's pictures as textures (gl null while the context is lost: setup and upload come again) */
  upload?(gl: GL | null, a: Assets): void;
  /** a ground: its meshes (gl null without a context: the CPU side only, the upload comes with the next build) */
  build(g: Ground, gl: GL | null): void;
  /** the frame's work on the CPU, before anything is drawn */
  frame?(clock: Clock, climate: ClimateNow, g: Ground): void;
  draw(at: Anchor, ctx: DrawCtx): void;
  /** its materials in the wireframe's legend, and their edges (the wire program, over the finished picture) */
  legend(clock: Clock): WireMaterial[];
  wire(ctx: DrawCtx): void;
}

/** a mesh's edges in one colour, for wire(): the wire program over `vao`'s line indices from `first`, `count` of them */
export function edges(ctx: DrawCtx, vao: WebGLVertexArrayObject | null, color: RGBA, first: number, count: number): void {
  const gl = ctx.gl;
  ctx.p.wire.use(ctx.common, { uColor: color });
  gl.bindVertexArray(vao);
  gl.drawElements(gl.LINES, count, gl.UNSIGNED_SHORT, first * 2);
}
