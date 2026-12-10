// MYCELIUM_'s picture is made of layers: each a part of the forest (the sky, the hill, the floor, the trunks, what lies
// buried, …) that builds its meshes for a forest, may work on the CPU each frame and draws at the places in painter's
// order it declares. A forest drawn is a slice (slice.ts): one per Ground, with a layer of every kind, the canopy, its
// shade map and its own clock; two can exist at once (one zooming away into the fog, the next coming out of it).
// What every slice shares lives once per renderer: each kind's pictures as textures (LayerKind), the programs, the
// climate, the target. render.ts (ForestRenderer) keeps those, the camera, the frame loop over the slices, post and
// the wireframe. A new feature is a new file in layers/ and one line in the renderer's list of kinds.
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
 *                (all of their air, which every leaf hides), leaves falling behind, sheet webs
 *   tree.*       the forest, tree by tree from the back (crown.ts sorts them, forestOrder steps through them): each
 *                tree's canopy pieces behind its trunk, then `tree.behind`, `tree.trunk` (the trunks), `tree.front`,
 *                then its other pieces. The three share the trunk's depth: drawn in that order, all hidden by the
 *                pieces in front of the trunk (a snail on the bark, a beetle at its foot; at the first tree in front,
 *                fog's middle veil, between the trees further back and those in front). Called once per tree
 *   floor.front  on the floor in front of every tree: logs, molehills, cast heaps, walkers out in the open, fog's
 *                near veil
 *   soil.front   in the soil in front of everything rooted in it: what lies buried, worms, the mole. It comes after
 *                the trunks because their feet are sunk into the floor and painted as the floor below it
 *                (shaders/tree.frag): a stone lying in the soil there must cover the foot, not hide behind it. Its
 *                depth, nearer than any canopy piece, is moot: no piece reaches into the soil
 *   air.front    nearer than every canopy piece (every anchor after the forest is), so nothing hides it: fireflies,
 *                leaves falling in front, what is near the eye (rain's near streaks: in front of everything, once);
 *                and, with ctx.leaves(true), only where a leaf stands: what lay at air.back but also in front of the
 *                leaves, drawn again there, so it shows in front of the lowest leaves without doubling
 *                in the open (where no leaf stands, its air.back pass shows already). air.back lies behind the trunks
 *                too: what passes in front of them goes at an anchor after the forest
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

/** a slice's clock: every layer and the renderer take time from one (each slice its own, ticking together) */
export interface Clock {
  /** seconds drawn so far, and this frame's step: the same in every slice */
  time: number;
  dt: number;
  /** seconds since the slice was made: growth starts here, and grows only with it */
  age: number;
  /** prefers-reduced-motion, read once: nothing moves on its own (a layer reads this, never matchMedia) */
  readonly gentle: boolean;
}

/**
 * What a frame's programs share: each takes the ones it declares (Program.use), again only after touched(): the
 * renderer's frame() touches them before its draws, a slice's look() after its layers' bind(). So they change
 * between frames or there, never in a layer's draw (a texture may: textures are bound at every use). One owner per
 * group, so no two layers write the same value:
 *   camera                 uCam (camera.glsl): the slice drawn, its view of the camera (slice.ts, SliceView); uForward,
 *                          uReach: the renderer, how far a journey has flown and whether it moves a forest
 *   climate                uSkyHigh, uSkyLow, uLight, uTint, uDeep (env.glsl): the renderer, from airOf each frame;
 *                          uNight, uWet, uSoak, uPack, uSunStrength (env.glsl, what lit() takes), uSunDir, uSunWarmth
 *                          (the sky's glow, the flecks), uFog (the sky's mist): the renderer, from the climate as it
 *                          is now (litOf); uMoon, the moon's light (MOON)
 *   the wind               uWindTime, uWindDir, uWindBreeze, uWindGust, uWindDrift (wind.glsl): the renderer, from
 *                          the climate as it is now (wind.ts windOf)
 *   the ground drawn       uDrift, uBands (noise, soil.glsl): the slice drawn
 *   the shade map          uShadeMap (the slice drawn), uShadeRect, uShadeGrid, uFloorShade (shademap.glsl); uRays
 *                          (rays.frag): the slice drawn, its floor's and its sun shafts' two tiles each and the blend
 *                          between them (slice.ts LeanPair); uFlecks (fleck.glsl):
 *                          the slice drawn, its forest's flecks (FLECKS) in the climate's season, and their light
 *                          (none in rain: crown.ts fleckLight)
 *   the sky                uSky: the sky as the slice drawn sees it this frame (layers/sky.ts, prepare), what stands
 *                          in it fades into
 *   the floor              uStrip, uCellSeed (strip.glsl: the floor's strip unless a program sets its own, as the hill
 *                          and the crowns do), uGroundCols, uLift, uMossV (groundat.glsl), uSoil, uSoilTile,
 *                          uSoilGain (soil.glsl), uEarth (the soil's colour), uMossFill, uMossTile (mossfill.glsl):
 *                          the ground's kind (layers/ground.ts); uGroundAt, the slice's floor: its ground layer
 */
export type Shared = {
  uCam: Float32Array;
  uForward: number;
  uReach: number;
  uSkyHigh: RGB;
  uSkyLow: RGB;
  uLight: RGB;
  uTint: RGB;
  uDeep: RGB;
  uMoon: RGB;
  uNight: number;
  uWet: number;
  uSoak: number;
  uPack: number;
  uSunStrength: number;
  uSunDir: [number, number];
  uSunWarmth: number;
  uFog: number;
  uWindTime: number;
  uWindDir: number;
  uWindBreeze: number;
  uWindGust: number;
  uWindDrift: number;
  uDrift: Value;
  uBands: Value;
  uShadeMap: WebGLTexture | null;
  uRays: [number, number, number];
  uFloorShade: [number, number, number];
  uFlecks: [number, number, number];
  uSky: WebGLTexture | null;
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

/** what a layer draws with: its slice's, refreshed each frame; valid during draw() and wire() only */
/** how far the mycelium's growth may run ahead of its slice's clock or behind it (s), how much a note pushes it, and
 * how strongly it is pulled back toward the clock (its growth's speed: 1 + GROW_PUSH × (beat − mean beat) −
 * GROW_PULL × ahead: the notes push it around the clock, never against the bound); the mean beat to start from */
export const GROW_AHEAD = 1.5;
export const GROW_PUSH = 1;
export const GROW_PULL = 0.4;
export const MEAN_BEAT = 0.3;

/** the mycelium's beads: periods a second they run at while no music plays (the links'
 * sap runs twice as many) */
export const BEAD_RUN = 0.25;

/** what the piano plays (sound/), as light: its notes' beat as heard now, each note a swell that rises in a moment
 * and dies away (0 … 1.5, zero while nothing plays), all of them and per band (bass, middle, high: the thick cords,
 * the middling strands, the fine threads swell most with their own); a chord struck this frame, its accent: how loud
 * against the music's usual (1; 0 none: music.ts accent; the treasure glints with the strong ones); the beads' pace (periods a second: one a bar of the music,
 * BEAD_RUN without), and how far they have run by it (periods: the renderer adds it up, so a change of
 * pace never jumps) */
export interface PianoLight {
  beat: number;
  bands: Float32Array;
  accent: number;
  /** seconds the mycelium has grown ahead of its slice's clock (behind: negative): its notes push it on, the lulls
   * between them hold it back, around the music's average beat (`mean`), within GROW_AHEAD either way */
  ahead: number;
  mean: number;
  rate: number;
  run: number;
}

export interface DrawCtx {
  gl: GL;
  p: Programs;
  common: Shared;
  /** the piano as light (the mycelium's beads swell with it) */
  piano: PianoLight;
  /** its slice's clock */
  clock: Clock;
  /** the climate as it is now. The season, the time of day and the weather go on while a forest stands (climate.ts
   * steps them), so a layer reads them here, never from the ground (its `climate` and `crown.season` are where the
   * text started them) */
  climate: ClimateNow;
  /** the ground the slice shows */
  ground: Ground;
  /** the slice's view of the camera: what uCam holds */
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
  /**
   * on: draws from here on show only where a canopy piece stands, in front of it (the air between the eye and the
   * leaves: at `air.front`, the near share of what a layer drew at `air.back`, which the leaves hid); off: back to the
   * anchor's depth, everywhere. The frame turns it off after each draw(). It costs nothing: the canopy is the only
   * thing in the depth buffer, so the test only has to turn round (drawn at the back, kept where something is nearer)
   */
  leaves(on: boolean): void;
}

/** what a layer's frame() sees: its slice's clock (the source of all growth: age), the climate, the ground, and where
 * it reports how far the slice has come, by name ('<layer id>.<what>', 0 … 1: e.g. 'hyphae.coverage'), for whoever
 * decides when to move on to the next slice */
export interface FrameCtx {
  clock: Clock;
  climate: ClimateNow;
  ground: Ground;
  metrics: Map<string, number>;
}

/** debug wireframe: one colour per shader or material (straight RGBA); `tris` per draw, as drawn */
export interface WireMaterial {
  name: string;
  color: RGBA;
  tris: number;
}

/**
 * A kind of layer, once per renderer: where its layers draw, and what all of them share, made from the mode's
 * pictures. setup() comes first and again after a lost context came back (every GL object went with the old one: it
 * makes anew what it held), upload() once the pictures are here (again after setup; gl null while the context is
 * lost), slice() makes the layer of a new slice. Its programs are entries of PROGRAMS (shaders/index.ts).
 */
export interface LayerKind {
  readonly id: string;
  /** where its layers draw (ANCHORS); a tree anchor is called once per tree, back to front */
  readonly anchors: readonly Anchor[];
  setup(gl: GL): void;
  upload(gl: GL | null, a: Assets): void;
  slice(): Layer;
}

/**
 * A kind's layer in one slice. setup() makes its GL objects (again after a lost context), build() fills them for the
 * slice's ground (once; again after a lost context; gl null without a context: the CPU side only),
 * frame() is its work on the CPU each frame, draw() runs at each of its anchors: premultiplied over what lies behind
 * (the frame turns that blend on), tested against the canopy's depth, writing none. dispose() frees its GL objects
 * and lets go of what it held of its kind's (gl null when the context is lost).
 */
export interface Layer {
  setup(gl: GL): void;
  build(g: Ground, gl: GL | null): void;
  /** its slice's values in the shared uniforms, before the slice draws (the ground's floor at a point) */
  bind?(common: Shared): void;
  /** before its slice's pass starts, what it draws into targets of its own that the slice's draws read (the sky,
   * worked out at a low resolution): any framebuffer, viewport, blend or depth state; the slice binds its target and
   * sets its own state after. Before the canopy, so the slice's target isn't left and taken up again mid-pass */
  prepare?(ctx: DrawCtx): void;
  frame?(f: FrameCtx): void;
  draw(at: Anchor, ctx: DrawCtx): void;
  /** while a journey shows no forest whole (render.ts: one fading out, the next not yet in), what of its air the
   * session's weather keeps falling: `share` of what its draws put in front of the far woods (1 with no forest shown
   * at all), over everything, through the camera as it is, nothing to test against. The slice's forest and all it drew
   * fade with it; the climate doesn't */
  journey?(ctx: DrawCtx, share: number): void;
  /** its materials in the wireframe's legend, and their edges (the wire program, over the finished picture) */
  legend(clock: Clock): WireMaterial[];
  wire(ctx: DrawCtx): void;
  /** what it keeps from frame to frame that its ground, clock and climate don't give it (the falling leaves, the
   * glints), as plain data, for a capture (capture/); load sets it again in a slice built from the same ground */
  save?(): unknown;
  load?(state: unknown): void;
  dispose(gl: GL | null): void;
}

/** a mesh's edges in one colour, for wire(): the wire program over `vao`'s line indices from `first`, `count` of them */
export function edges(ctx: DrawCtx, vao: WebGLVertexArrayObject | null, color: RGBA, first: number, count: number): void {
  const gl = ctx.gl;
  ctx.p.wire.use(ctx.common, { uColor: color });
  gl.bindVertexArray(vao);
  gl.drawElements(gl.LINES, count, gl.UNSIGNED_SHORT, first * 2);
}

/** frees a mesh: its vertex buffer and its vertex arrays with their index buffers (gl.ts' vao() makes one each, held
 * by the array as its element binding). Nothing with a lost context: everything went with it */
export function freeMesh(gl: GL | null, vbo: WebGLBuffer | null, ...vaos: (WebGLVertexArrayObject | null)[]): void {
  if (!gl || gl.isContextLost()) return;
  for (const v of vaos) {
    if (!v) continue;
    gl.bindVertexArray(v);
    gl.deleteBuffer(gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING) as WebGLBuffer | null);
    gl.bindVertexArray(null);
    gl.deleteVertexArray(v);
  }
  gl.deleteBuffer(vbo);
}
