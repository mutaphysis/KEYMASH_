// A slice of forest: everything drawn from one Ground. A layer of every kind (layer.ts) with its meshes, the canopy and
// its shade map, the forest's order and the depth slots, its own clock (growth starts when the slice is shown) and the
// metrics its layers report. The renderer (render.ts) keeps what slices share and draws them back to front, each
// through its view of the one camera. On the way to the next slice (director.ts) the camera flies forward: the forest
// shown grows past it through its view, the far woods come closer (uForward), their front row arrives where the next
// slice's forest stands, and that fades in over it. A slice is disposed as a whole: its GL objects and what it held of
// its kinds' (trunks).
//
// Depth: each slice is drawn on its own, after a depth clear, over the whole depth range (its canopy first, front to
// back, then its layers at their slots): the slices never compare depths, the one drawn later lies over the one before.
// While a journey splits it, its two parts are drawn apart (the current slice's background, then every slice's
// forest), a forest with an opacity into a target of its own, laid over the picture with it. A slice shows one ground
// all its life: another text, or the forest moving on, is another slice.
import { CANOPIES, CANOPY, LEAF_FILL, LEAF_FILLS } from './assets';
import { FarLayer } from './layers/far';
import type { Assets } from './assets';
import { CROWN_OPAQUE, CROWN_PIECES, fleckLight, fleckShare, treeSeason } from './crown';
import { TREES_MAX, TREE_SCALE } from './trees';
import { WORLD } from './ground';
import type { Ground } from './ground';
import { FLECKS, partOf, trunksOf } from './world';
import { Story, sightsOf } from './story';
import type { StoryState } from './story';
import type { FarWoods } from './far';
import { CALM, weathered } from './climate';
import type { ClimateNow, RGB } from './climate';
import { clearTarget, texture, vao, vertexBuffer } from './gl';
import type { Target } from './gl';
import { touched } from '../../engine/gl';
import type { GL, Program } from '../../engine/gl';
import type { Programs } from './shaders';
import { ANCHORS, TREE_ANCHORS, edges, freeMesh, isTreeAnchor } from './layer';
import type { Anchor, Clock, DrawCtx, FrameCtx, Layer, LayerKind, PianoLight, RGBA, Shared, View, WireMaterial } from './layer';
import { HAZE, SHADE_TRUNK, TREE_STRIDE, TREE_VERTS, TrunkKind, TrunkLayer, treeAt } from './layers/trunks';
import { gain, meanColor } from './layers/picture';

const WIRE_CROWN: RGBA = [1, 0.45, 0.35, 0.85];
/** each canopy piece's outline: its underside in this many segments, between two straight sides */
const CROWN_COLS = 40;
/** columns per piece (the sides' tops, the underside's points) and vertices (three per column: the ribbon's inner
 * edge, where it stops being opaque, its outer edge; and the fan's centre) */
const CROWN_COLUMNS = CROWN_COLS + 3;
const CROWN_VERTS = 3 * CROWN_COLUMNS + 1;
/** floats per crown vertex: position, uv, piece */
const CROWN_STRIDE = 5;
/** a piece's sides run up this far past the world's top (or its ellipse's centre, if that is higher) */
const CROWN_ABOVE = 100;
/** the crowns' leaves are drawn this much smaller than the library measured them (its `s`, by leaf length): at that
 * size they looked 20–40 % too large beside the trunks; strip and fill shrink together, so their leaves still match */
const LEAF_SCALE = 0.7;
/** each piece reads the canopy strip this many strip widths on from the one before, so their cells don't line up */
const PIECE_U = 2.37;
/** how far a piece's underside wobbles in and out, a share of its size */
const WOBBLE = 0.07;
/** how light each layer of a crown's pieces is, back to front (crown.ts, LAYERS): further in, more shaded */
const LAYER_SHADE = [0.6, 0.72, 0.86, 1];
/** the crown's strip cells are seeded apart from the ground's and the hill's */
const CROWN_SEED = 29;
/** how dark the crown's shade gets right under a piece: on its crown's other pieces and the trunks, and on the hill
 * and floor (further down it is lighter anyway; the floor is lit from the sides too) */
const CROWN_SHADOW = 0.6;
const FLOOR_SHADOW = 0.4;
/** the canopy's shade map (shaders/shademap.glsl, baked by bakeShade): view units per texel over the whole world (the
 * shade is soft: its narrowest edges are 60 units), and its layers: the floor's, one per tree's trunk (from
 * SHADE_TRUNK), one per piece, then the sun shafts' two (SHADE_RAYS and the one after: red where the sun reaches past
 * every piece at a lean, green how much canopy hangs above: shaders/rays.frag), and last the floor's second
 * (SHADE_FLOOR2: the floor's two follow the shade's lean as a LeanPair); tiles of one texture, SHADE_COLS across, so a
 * bake is one render pass */
const SHADE_TEXEL = 16;
const SHADE_W = Math.ceil((WORLD.x1 - WORLD.x0) / SHADE_TEXEL);
const SHADE_H = Math.ceil((WORLD.top - WORLD.bottom) / SHADE_TEXEL);
const SHADE_PIECE = SHADE_TRUNK + TREES_MAX;
const SHADE_COLS = 9;
export const SHADE_RAYS = SHADE_PIECE + CROWN_PIECES;
const SHADE_FLOOR2 = SHADE_RAYS + 2;
const SHADE_ROWS = Math.ceil((SHADE_FLOOR2 + 1) / SHADE_COLS);
/** the tiles each pair blends: the sun shafts', the floor's */
const RAY_TILES = [SHADE_RAYS, SHADE_RAYS + 1] as const;
const FLOOR_TILES = [0, SHADE_FLOOR2] as const;
/** the shade map's tiles: the world a tile covers (x0, y0, 1 / width, 1 / height); tiles across and down, half a texel
 * of a tile across and down (shaders/shademap.glsl) */
export const SHADE_RECT = [WORLD.x0, WORLD.bottom, 1 / (SHADE_W * SHADE_TEXEL), 1 / (SHADE_H * SHADE_TEXEL)];
export const SHADE_GRID = [SHADE_COLS, SHADE_ROWS, 0.5 / SHADE_W, 0.5 / SHADE_H];
/** the canopy's shade leans with the sun (one sun), half as far: SHADE_SLANT (right per unit down,
 * light from the upper left) under the calm afternoon's sun, SHADE_LEAN of how far the sun stands off that, so dawn
 * and dusk don't smear it into long bands. A slice bakes the trunks' and pieces' layers again once its
 * lean is RESHADE off the sun's; the floor's (what the fog, the hill, the floor, the plants and the falling leaves are
 * lit by) follows it as a LeanPair, FLOOR_STEP at a time */
const SHADE_SLANT = 0.18;
const SHADE_LEAN = 0.5;
const RESHADE = 0.01;
const FLOOR_STEP = 0.002;
/** the sun shafts lean with the sun itself: a LeanPair, RAY_STEP at a time */
const RAY_STEP = 0.002;
export const shadeSlant = (sun: number): number => SHADE_SLANT + SHADE_LEAN * (sun - CALM.sun.slant);

/** which tiles of a pair to bake: none, one (the one the lean left), both */
const NONE: readonly number[] = [];
const BOTH: readonly number[] = [0, 1];

/**
 * Two tiles of the shade map baked at two leans either side of a lean that moves (the sun's for the shafts, the
 * shade's for the floor), blended by where it lies between them (`mix`: shademap.glsl, rays.frag), so what they cast
 * moves on with the sun instead of jumping at each bake (one tile baked in steps alone: at dusk the wedge of sun
 * coming in past the world's edge, cast from high up, jumps ~25 units at a step of 0.005, the floor's shade through
 * the fog too). While the lean lies between the two nothing is baked; once it
 * leaves them, the tile it left is baked `step` past it and the other kept, so the blend goes on from where it was;
 * the two stay close enough (5 units a beam 2500 down at 0.002) that the blend reads as the edge moving. A lean that
 * leapt further (a clock set, the first frame) bakes both, at it and a step on.
 */
class LeanPair {
  readonly leans: [number, number];
  mix = 0;
  constructor(
    lean: number,
    private step: number,
  ) {
    this.leans = [lean, lean];
  }

  /** on to `lean`: the tiles (0, 1) to bake at their new leans */
  follow(lean: number): readonly number[] {
    const l = this.leans;
    let bake = NONE;
    if (lean < Math.min(l[0], l[1]) || lean > Math.max(l[0], l[1])) {
      const near = Math.abs(lean - l[0]) <= Math.abs(lean - l[1]) ? 0 : 1;
      const dir = Math.sign(lean - l[near]);
      if (Math.abs(lean - l[near]) > this.step) {
        l[near] = lean;
        bake = BOTH;
      } else bake = near ? [0] : [1];
      l[1 - near] = lean + dir * this.step;
    }
    this.mix = l[0] === l[1] ? 0 : Math.min(1, Math.max(0, (lean - l[0]) / (l[1] - l[0])));
    return bake;
  }
}

/**
 * How a slice's forest sees the renderer's camera: scaled by `scale` about the world point `focus` (2: twice as
 * large, as if flown toward it), moved by `offset` view units; `opacity` how much of it lies over what is drawn before
 * it. The identity (1, any focus, 0, 0, 1) draws the camera as it is.
 */
export interface SliceView {
  scale: number;
  focus: [number, number];
  offset: [number, number];
  opacity: number;
}

/** what of a slice to draw: all of it at once, or apart while a journey moves its forest: its background (the sky
 * and the far woods, at BACK: always through the camera as it is) and its forest (the rest) */
export type Part = 'all' | 'back' | 'fore';
const BACK: readonly Anchor[] = ['sky', 'far'];
const STILL: SliceView = { scale: 1, focus: [0, 0], offset: [0, 0], opacity: 1 };

const identity = (v: SliceView) => v.scale === 1 && v.offset[0] === 0 && v.offset[1] === 0 && v.opacity === 1;

/** what the renderer lends its slices */
export interface Stage {
  readonly gl: GL;
  readonly kinds: readonly LayerKind[];
  readonly leaves: Leaves;
  readonly common: Shared;
  readonly piano: PianoLight;
  readonly gentle: boolean;
  /** every program, once compiled; and the same with the lit ones swapped for their weather's (withWeather) */
  p: Programs | null;
  pw: Programs | null;
  /** a vertex array with nothing in it, for full-screen triangles */
  empty: WebGLVertexArrayObject | null;
  lost: boolean;
  /** the kinds of layers not drawn, by id, and 'canopy' (the debug menu's; empty, everything is) */
  readonly hidden: ReadonlySet<string>;
  /** a texture drawn with once where no one sees it (render.ts): Safari readies a texture for the GPU at its first
   * draw, a frame's share for a trunk's picture, so a slice built ahead does that a texture a step */
  touch(tex: WebGLTexture): void;
}

/** the canopy's pictures, shared by every slice: per kind of leaves (trees.ts: LEAVES) its canopy strip and leaf
 * fill, where the strip stops being solid, the fill's colour matched to the strip's dense top and that top's
 * brightness (what the season's colours map from) */
export class Leaves {
  strip: WebGLTexture[] = [];
  fill: WebGLTexture[] = [];
  solid = CANOPIES.map(() => 0.3);
  gain: RGB[] = CANOPIES.map(() => [1, 1, 1]);
  luma = CANOPIES.map(() => 0.3);

  /** the canopy strip is cut into cells like the ground strip, so clamped; its leaf fill is hex-tiled, so repeating */
  upload(gl: GL, a: Assets): void {
    this.strip = CANOPIES.map((k) => texture(gl, a[k], 'clamp', 'clamp'));
    this.fill = LEAF_FILLS.map((k) => texture(gl, a[k], 'repeat', 'repeat'));
    CANOPIES.forEach((k, i) => {
      const solid = solidRows(a[k]);
      const top = meanColor(a[k], 0, 0.8 * solid);
      this.solid[i] = solid;
      this.gain[i] = gain(top, [meanColor(a[LEAF_FILLS[i]!], 0, 1)], 0.6, 1.6);
      this.luma[i] = 0.299 * top[0] + 0.587 * top[1] + 0.114 * top[2];
    });
  }
}

/** where a hanging strip stops being solid: the first row (0 … 1 from the top) less than 97 % opaque */
function solidRows(b: ImageBitmap): number {
  const W = 64;
  const H = Math.min(256, b.height);
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext('2d')!;
  g.drawImage(b, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  for (let y = 0; y < H; y++) {
    let a = 0;
    for (let x = 0; x < W; x++) a += px[(y * W + x) * 4 + 3]!;
    if (a / (W * 255) < 0.97) return y / H;
  }
  return 1;
}

/** a canopy piece where it hangs: its underside's centre, half widths left and right, its depth and roundness (a
 * superellipse) */
export interface PiecePlace {
  cx: number;
  cy: number;
  left: number;
  right: number;
  ry: number;
  round: number;
}

/** where every canopy piece of g hangs, in its order: over the top of its tree's trunk (crown.ts gives them relative to
 * it), scaled by TREE_SCALE only: a smaller tree further back keeps a crown as wide as any, or the crowns shrank to
 * lollipops. The canopy's mesh (buildCrown) and the falling leaves (layers/fall.ts) both stand on it */
export function placePieces(g: Ground): PiecePlace[] {
  const tops = g.trees.map((t) => treeAt(g, t).top);
  return g.crown.pieces.map(({ tree, dx, bottom, left, right, ry, round }) => ({
    cx: tops[tree]![0] + dx * TREE_SCALE,
    cy: tops[tree]![1] + (bottom + ry) * TREE_SCALE,
    left: left * TREE_SCALE,
    right: right * TREE_SCALE,
    ry: ry * TREE_SCALE,
    round,
  }));
}

/** one of the forest's draws: a tree's trunk (piece -1; under its crown's pieces from `first` on) or a canopy piece;
 * its tree's pieces are start … end - 1; its depth slot (assignSlots) */
interface Step {
  tree: number;
  piece: number;
  first: number;
  start: number;
  end: number;
  slot: number;
}

/** the forest in painter's order, tree by tree from the back: the pieces behind its trunk, the trunk, then the rest
 * (crown.ts sorts them so; every crown has a piece in front, so every trunk is drawn) */
function forestOrder(pieces: readonly { tree: number; behind: boolean }[]): Step[] {
  const steps: Step[] = [];
  let start = 0;
  let end = 0;
  pieces.forEach(({ tree, behind }, p) => {
    const first = p === 0 || pieces[p - 1]!.tree !== tree;
    if (first) {
      start = end = p;
      while (pieces[end]?.tree === tree) end++;
    }
    const step = { tree, piece: p, first: p, start, end, slot: 0 };
    if (!behind && (first || pieces[p - 1]!.behind)) steps.push({ ...step, piece: -1 });
    steps.push(step);
  });
  return steps;
}

/** the shade map's texels (a scissor: x, y, width, height) over the vertices `count` from `at`, `stride` floats apart
 * in v (position first), a texel more around for the filtering */
function shadeBox(v: Float32Array, at: number, count: number, stride: number): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let k = at * stride; k < (at + count) * stride; k += stride) {
    x0 = Math.min(x0, v[k]!);
    x1 = Math.max(x1, v[k]!);
    y0 = Math.min(y0, v[k + 1]!);
    y1 = Math.max(y1, v[k + 1]!);
  }
  const c0 = Math.max(0, Math.floor((x0 - WORLD.x0) / SHADE_TEXEL) - 1);
  const r0 = Math.max(0, Math.floor((y0 - WORLD.bottom) / SHADE_TEXEL) - 1);
  const c1 = Math.min(SHADE_W, Math.ceil((x1 - WORLD.x0) / SHADE_TEXEL) + 1);
  const r1 = Math.min(SHADE_H, Math.ceil((y1 - WORLD.bottom) / SHADE_TEXEL) + 1);
  return [c0, r0, Math.max(0, c1 - c0), Math.max(0, r1 - r0)];
}

/** a slice as capture/ saves it (Slice.save): plain data */
export interface SliceState {
  clock: { time: number; dt: number; age: number };
  view: SliceView;
  grows: boolean;
  metrics: [string, number][];
  shadeLean: number;
  rays: { leans: number[]; mix: number };
  floor: { leans: number[]; mix: number };
  far: { woods: FarWoods | null; mist: [number, number][] };
  layers: Record<string, unknown>;
  story: StoryState | null;
}

export class Slice {
  /** its clock: the renderer's time, its own age */
  readonly clock: Clock;
  /** how its forest sees the camera: the identity unless a journey moves it */
  readonly view: SliceView = { scale: 1, focus: [0, 0], offset: [0, 0], opacity: 1 };
  /** whether its clock runs: one coming in on a journey holds its growth until it is in view */
  grows = true;
  /** its far woods' layer: the director changes them on its way (render.ts preview, mist, settle) */
  readonly far: FarLayer;
  /** how far it has come, by name ('<layer id>.<what>', 0 … 1), reported by its layers each frame (FrameCtx) */
  readonly metrics = new Map<string, number>();

  private layers: Layer[];
  private trunks: TrunkLayer;
  /** who draws at each anchor (in kind order); the layers and the canopy in painter's order, for the wireframe */
  private placed = new Map<Anchor, Layer[]>();
  /** each layer's kind's id (what the debug menu hides by) */
  private ids = new Map<Layer, string>();
  private painted: (Layer | 'canopy')[] = [];
  /** the slot the frame drew at last (DrawCtx.at), and whether draws are kept to the leaves (DrawCtx.leaves) */
  private here = 0;
  private masked = false;
  /** the anchors' depth slots (assignSlots): an anchor with a layer at it, and each tree's trunk */
  private slot = new Map<Anchor, number>();
  private trunkSlot: number[] = [];
  private slots = 1;
  /** the forest's draws in painter's order (forestOrder) */
  private order: Step[] = [];

  /** the ground it shows, all its life */
  private shown: Ground;

  private crownVao: WebGLVertexArrayObject | null = null;
  private crownVbo: WebGLBuffer | null = null;
  /** indices per piece (triangles, and edges for the wireframe), and how many pieces the canopy has; a piece's body
   * (its fan and the opaque inner band of its ribbon) comes first, crownBody indices, then its fringe */
  private crownIdx = 0;
  private crownBody = 0;
  private wireCrownVao: WebGLVertexArrayObject | null = null;
  private wireCrownIdx = 0;
  private pieceCount = 0;
  private crownVerts = new Float32Array(CROWN_PIECES * CROWN_VERTS * CROWN_STRIDE);
  /** per piece in world units: its centre, its width left and right; its underside's height and roundness
   * (shaders/crown.glsl); how light it is by its layer */
  private pieces = new Float32Array(CROWN_PIECES * 4);
  private pieceShape = new Float32Array(CROWN_PIECES * 2);
  private pieceShade = new Float32Array(CROWN_PIECES);
  /** each tree's season this frame: the climate's, by the tree's pace (treeSeason) */
  private seasons = new Float32Array(TREES_MAX);
  /** the canopy's shade, baked per slice (bakeShade): its layers, the framebuffer they are drawn into */
  private shadeTex: WebGLTexture | null = null;
  private shadeFbo: WebGLFramebuffer | null = null;
  /** the lean the trunks' and pieces' layers are baked at (shadeSlant): the calm afternoon's until a frame's sun says
   * otherwise */
  private shadeLean = SHADE_SLANT;
  /** the sun shafts' two tiles about the sun's lean, the floor's two about the shade's */
  private rays = new LeanPair(CALM.sun.slant, RAY_STEP);
  private floor = new LeanPair(SHADE_SLANT, FLOOR_STEP);
  /** what its layers draw with and work with (made at its first draw, refreshed each frame) */
  private ctx: DrawCtx | null = null;
  private fctx: FrameCtx | null = null;

  /** a slice made `later` (prepare): what is left of its build, a step at a time; null once built */
  private pending: Iterator<void> | null = null;
  /** the trunks it holds itself while it is built ahead: their textures uploaded a step each, released at dispose */
  private preheld: number[] = [];

  /** `later`: nothing built yet, step() builds it a piece at a time (the renderer's prepare, while another forest
   * plays), finish() the rest at once */
  constructor(
    private stage: Stage,
    g: Ground,
    later = false,
  ) {
    this.clock = { time: 0, dt: 0, age: 0, gentle: stage.gentle };
    this.shown = g;
    this.layers = stage.kinds.map((k) => k.slice());
    this.layers.forEach((l, i) => this.ids.set(l, stage.kinds[i]!.id));
    this.trunks = this.layers.find((l) => l instanceof TrunkLayer)!;
    this.far = this.layers.find((l) => l instanceof FarLayer)!;
    for (const a of ANCHORS) {
      if (a === 'tree.front') this.painted.push('canopy');
      stage.kinds.forEach((k, i) => {
        if (!k.anchors.includes(a)) return;
        const l = this.layers[i]!;
        this.placed.set(a, [...(this.placed.get(a) ?? []), l]);
        if (!this.painted.includes(l)) this.painted.push(l);
      });
    }
    if (later) this.pending = this.steps(g);
    else {
      if (!stage.lost) this.setup(stage.gl);
      this.build(g);
    }
  }

  /** whether a slice made later is built */
  get built(): boolean {
    return !this.pending;
  }

  /** builds on until `budget` ms have gone (at least a step); true once built */
  step(budget: number): boolean {
    const t = performance.now();
    while (this.pending) {
      if (this.pending.next().done) this.pending = null;
      else if (performance.now() - t >= budget) break;
    }
    return !this.pending;
  }

  /** the rest of its build, now */
  finish(): void {
    this.step(Infinity);
  }

  /** setup() and build(), cut where a frame can pause: each new trunk's textures (an upload and its mipmaps, 3–8 ms
   * each), each layer's setup and build, the canopy, the shade */
  private *steps(g: Ground): Generator<void> {
    const trunks = this.stage.kinds.find((k) => k instanceof TrunkKind);
    if (trunks)
      for (const i of new Set(trunksOf(g))) {
        trunks.hold(this.live(), i);
        this.preheld.push(i);
        yield;
        if (this.stage.lost) continue;
        const { picture, relief } = trunks.textures(i);
        this.stage.touch(picture);
        yield;
        this.stage.touch(relief);
        yield;
      }
    let gl = this.live();
    if (gl) {
      for (const l of this.layers) {
        l.setup(gl);
        yield;
      }
      this.setupOwn(gl);
      yield;
    }
    for (const l of this.layers) {
      // a context lost meanwhile: its GL objects are gone, the renderer rebuilds what it shows when it comes back
      gl = this.live();
      l.build(g, gl);
      yield;
    }
    this.buildCrown(g, this.live());
    yield;
    this.assignSlots();
    this.bakeShade();
  }

  /** the ground it shows */
  get ground(): Ground {
    return this.shown;
  }

  /** the camera's story through it (story.ts), made when the director first asks */
  get story(): Story {
    return (this.told ??= new Story(sightsOf(this.shown)));
  }
  private told: Story | null = null;

  /** what its ground doesn't give, as plain data (capture/): its clock and view, the leans its shade was baked at, its
   * far woods as the director left them, its layers' own state, its story's */
  save(): SliceState {
    const layers: Record<string, unknown> = {};
    for (const l of this.layers) {
      const s = l.save?.();
      if (s !== undefined) layers[this.ids.get(l)!] = s;
    }
    const { time, dt, age } = this.clock;
    return {
      clock: { time, dt, age },
      view: structuredClone(this.view),
      grows: this.grows,
      metrics: [...this.metrics],
      shadeLean: this.shadeLean,
      rays: { leans: [...this.rays.leans], mix: this.rays.mix },
      floor: { leans: [...this.floor.leans], mix: this.floor.mix },
      far: { woods: this.far.woods, mist: [...this.far.mist] },
      layers,
      story: this.told?.save() ?? null,
    };
  }

  /** as saved, in a slice built from the same ground; its shade baked again at the saved leans (each tile was last
   * baked at the lean it keeps) */
  load(s: SliceState): void {
    Object.assign(this.clock, s.clock);
    Object.assign(this.view, structuredClone(s.view));
    this.grows = s.grows;
    this.metrics.clear();
    for (const [k, v] of s.metrics) this.metrics.set(k, v);
    this.shadeLean = s.shadeLean;
    for (const [pair, saved] of [
      [this.rays, s.rays],
      [this.floor, s.floor],
    ] as const) {
      pair.leans[0] = saved.leans[0];
      pair.leans[1] = saved.leans[1];
      pair.mix = saved.mix;
    }
    if (s.far.woods && s.far.woods !== this.far.woods) this.far.set(s.far.woods, this.live());
    this.far.mist.clear();
    for (const [d, m] of s.far.mist) this.far.mist.set(d, m);
    for (const l of this.layers) {
      const state = s.layers[this.ids.get(l)!];
      if (state !== undefined) l.load?.(state);
    }
    if (s.story) this.story.load(s.story);
    this.bakeShade();
  }

  private live(): GL | null {
    return this.stage.lost ? null : this.stage.gl;
  }

  /** its layers' GL objects, the canopy's buffers and the shade map; again after a lost context */
  setup(gl: GL): void {
    for (const l of this.layers) l.setup(gl);
    this.setupOwn(gl);
  }

  /** the canopy's buffers and the shade map */
  private setupOwn(gl: GL): void {
    // the canopy: pos xy, uv, piece; per piece a ribbon (an inner, an opaque edge's and an outer vertex per column)
    // and a fan from high above to the ribbon's inner edge. The topology is fixed, build() moves the vertices; piece
    // p's indices follow piece p - 1's, its body's (fan and inner band) before its fringe's (outer band)
    this.crownVbo = vertexBuffer(gl, this.crownVerts.byteLength);
    const cidx: number[] = [];
    const clines: number[] = [];
    for (let p = 0; p < CROWN_PIECES; p++) {
      const centre = (p + 1) * CROWN_VERTS - 1;
      const body: number[] = [];
      const fringe: number[] = [];
      for (let i = 0; i < CROWN_COLUMNS; i++) {
        const a = p * CROWN_VERTS + 3 * i; // inner; a + 1 opaque edge, a + 2 outer
        const b = a + 3;
        clines.push(a, a + 2, centre, a);
        if (i + 1 < CROWN_COLUMNS) {
          body.push(centre, a, b, a, a + 1, b, b, a + 1, b + 1);
          fringe.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
          clines.push(a, b, a + 1, b + 1, a + 2, b + 2, a + 1, b, a + 2, b + 1);
        }
      }
      this.crownBody = body.length;
      cidx.push(...body, ...fringe);
    }
    this.crownIdx = cidx.length / CROWN_PIECES;
    this.crownVao = vao(gl, this.crownVbo, [2, 2, 1], new Uint16Array(cidx));
    this.wireCrownIdx = clines.length / CROWN_PIECES;
    this.wireCrownVao = vao(gl, this.crownVbo, [2, 2, 1], new Uint16Array(clines));
    // the shade map: two channels per layer (shade, occlusion), filled by bakeShade()
    this.shadeTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadeTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, SHADE_W * SHADE_COLS, SHADE_H * SHADE_ROWS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadeFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shadeTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** its GL objects, and what it held of its kinds' (the trunks it stands) */
  dispose(): void {
    const gl = this.live();
    this.pending = null;
    const trunks = this.stage.kinds.find((k) => k instanceof TrunkKind);
    for (const i of this.preheld) trunks?.release(gl, i);
    this.preheld = [];
    for (const l of this.layers) l.dispose(gl);
    freeMesh(gl, this.crownVbo, this.crownVao, this.wireCrownVao);
    if (!gl) return;
    gl.deleteTexture(this.shadeTex);
    gl.deleteFramebuffer(this.shadeFbo);
  }

  /** a ground's meshes: every layer's, then the canopy's; the slots of its steps, and its shade */
  build(g: Ground): void {
    const gl = this.live();
    for (const l of this.layers) l.build(g, gl);
    this.buildCrown(g, gl);
    this.assignSlots();
    this.bakeShade();
  }

  /**
   * The canopy's pieces, each over the top of its tree's trunk (crown.ts gives them relative to it). Per piece its
   * outline, a U: the straight sides from high above down to its centre's height, the underside between, a
   * superellipse wider on one side, wobbling a little. The canopy strip runs along it, its dense band inside the
   * outline and its leaves hanging out of it along the outline's normal, u counting from the lowest point; a row of
   * vertices where crown.frag turns translucent cuts it into the body and the fringe. The fan's centre sits high
   * above, on the U's open top.
   */
  private buildCrown(g: Ground, gl: GL | null): void {
    const solid = this.stage.leaves.solid;
    const places = placePieces(g);
    const v = this.crownVerts;
    // per column of the outline: x, y, the outward normal, arc length from the first
    const e: number[][] = [];
    this.pieceCount = g.crown.pieces.length;
    g.crown.pieces.forEach(({ tree, layer, wobble }, p) => {
      // placed over its trunk's top (placePieces); the strip is its tree's kind of leaves
      const { cx, cy, left, right, ry, round } = places[p]!;
      const kind = g.trees[tree]!.leaves;
      const sw = CANOPY[kind]!.w * CANOPY[kind]!.s * LEAF_SCALE;
      const sh = CANOPY[kind]!.h * CANOPY[kind]!.s * LEAF_SCALE;
      const din = solid[kind]! * sh;
      // how far out the ribbon is opaque: CROWN_OPAQUE of its dense band
      const opaque = CROWN_OPAQUE * solid[kind]!;
      const high = Math.max(WORLD.top, cy) + CROWN_ABOVE;
      this.pieces.set([cx, cy, left, right], p * 4);
      this.pieceShape.set([ry, round], p * 2);
      this.pieceShade[p] = LAYER_SHADE[layer]!;
      e.length = 0;
      e.push([cx - left, high]);
      for (let j = 0; j <= CROWN_COLS; j++) {
        const a = Math.PI * (1 + j / CROWN_COLS);
        const c = Math.cos(a);
        const s = Math.sin(a);
        // the wobble fades out toward the sides, where the outline turns into its straight sides
        const k = 1 + WOBBLE * (0.6 * Math.sin(3 * a + wobble) + 0.4 * Math.sin(5 * a + 2 * wobble)) * s * s;
        const x = Math.sign(c) * Math.abs(c) ** (2 / round) * (c < 0 ? left : right);
        const y = -(Math.abs(s) ** (2 / round)) * ry;
        e.push([cx + x * k, cy + y * k]);
      }
      e.push([cx + right, high]);
      // outward normals from the neighbours (the outline runs down its left side, along its underside, up its right)
      let arc = 0;
      e.forEach((c, i) => {
        const a = e[Math.max(0, i - 1)]!;
        const b = e[Math.min(e.length - 1, i + 1)]!;
        const tl = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
        if (i > 0) arc += Math.hypot(c[0]! - a[0]!, c[1]! - a[1]!);
        c.push((b[1]! - a[1]!) / tl, -(b[0]! - a[0]!) / tl, arc);
      });
      const lowest = e[1 + CROWN_COLS / 2]![4]!;
      let o = p * CROWN_VERTS * CROWN_STRIDE;
      for (const [x, y, nx, ny, s] of e as [number, number, number, number, number][]) {
        const u = (s - lowest) / sw + p * PIECE_U;
        // the strip lies across the outline, its leaves hanging along the normal: blended toward straight down, the
        // ribbon sheared on the steep sides and tilted their leaves
        const mid = opaque * sh - din;
        v.set(
          [
            x - nx * din,
            y - ny * din,
            u,
            0,
            p,
            x + nx * mid,
            y + ny * mid,
            u,
            opaque,
            p,
            x + nx * (sh - din),
            y + ny * (sh - din),
            u,
            1,
            p,
          ],
          o,
        );
        o += 3 * CROWN_STRIDE;
      }
      // the fan's centre: v keeps falling inward (only the fill shows there)
      v.set([cx, high, p * PIECE_U, -(high - (cy - ry) - din) / sh, p], o);
    });
    this.order = forestOrder(g.crown.pieces);
    if (!gl || !this.crownVbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.crownVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v, 0, this.pieceCount * CROWN_VERTS * CROWN_STRIDE);
  }

  /**
   * The depth slots, from the anchors in order: one per anchor a layer draws at, and in the forest one per step (each
   * canopy piece, each trunk; a tree's three anchors share its trunk's). An anchor nobody draws at takes none, so
   * adding anchors never moves a depth, and no two layers ever pick numbers of their own.
   */
  private assignSlots(): void {
    let n = 0;
    this.slot.clear();
    for (const a of ANCHORS) {
      if (a === 'tree.behind') {
        for (const s of this.order) {
          s.slot = n++;
          if (s.piece < 0) this.trunkSlot[s.tree] = s.slot;
        }
      } else if (!isTreeAnchor(a) && this.placed.has(a)) this.slot.set(a, n++);
    }
    this.slots = n;
  }

  /**
   * The canopy's shade, baked into the shade map once per forest instead of every pixel of every frame looping over
   * the pieces: the floor's layer (every piece's column shade, at the floor's strength), each trunk's (every piece's,
   * and the occlusion by the pieces drawn after it), each piece's (its own crown's other pieces, as in a crown standing
   * alone, and the occlusion by the pieces drawn after it), and the sun shafts'. The floor's and the shafts' are
   * LeanPairs: `floors` and `rays` say which of each pair's two tiles, each at its own lean. Again whenever the sun has
   * moved (frame(): `all` the trunks' and pieces' once the shade's lean is RESHADE off, a pair's tile once its lean
   * leaves the pair).
   */
  bakeShade(all = true, floors: readonly number[] = BOTH, rays: readonly number[] = BOTH): void {
    const gl = this.live();
    const sh = this.stage.p?.shade;
    if (!gl || !sh || !this.shadeFbo) return;
    const n = this.pieceCount;
    const hw = (SHADE_W * SHADE_TEXEL) / 2;
    const hh = (SHADE_H * SHADE_TEXEL) / 2;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeFbo);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    sh.use(null, {
      uCam: [WORLD.x0 + hw, WORLD.bottom + hh, hw, hh],
      uPieces: this.pieces,
      uPieceShape: this.pieceShape,
      uPieceCount: n,
      uShadeSlant: this.shadeLean,
    });
    gl.bindVertexArray(this.stage.empty);
    gl.enable(gl.SCISSOR_TEST);
    // layer i: its tile as the viewport (the full-screen triangle spans the world in it), the scissor within it
    const layer = (i: number, dark: number, cast: [number, number, number], first: number, box: [number, number, number, number]) => {
      const x = (i % SHADE_COLS) * SHADE_W;
      const y = Math.floor(i / SHADE_COLS) * SHADE_H;
      gl.viewport(x, y, SHADE_W, SHADE_H);
      gl.scissor(x + box[0], y + box[1], box[2], box[3]);
      sh.set({ uCrownShadow: dark, uCast: cast, uFirst: first, uBeams: i === RAY_TILES[0] || i === RAY_TILES[1] ? 1 : 0 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // the sun shafts' and the floor's everywhere, each tile at its pair's lean (alone when only a lean left its pair); a
    // trunk's or a piece's layer is only ever read where it is drawn: baked within its mesh's bounds
    for (const k of rays) {
      sh.set({ uRaySlant: this.rays.leans[k] });
      layer(RAY_TILES[k]!, 0, [0, 0, -1], n, [0, 0, SHADE_W, SHADE_H]);
    }
    for (const k of floors) {
      sh.set({ uShadeSlant: this.floor.leans[k] });
      layer(FLOOR_TILES[k]!, FLOOR_SHADOW, [0, n, -1], n, [0, 0, SHADE_W, SHADE_H]);
    }
    if (all) sh.set({ uShadeSlant: this.shadeLean });
    for (const s of all ? this.order : []) {
      if (s.piece < 0)
        layer(
          SHADE_TRUNK + s.tree,
          CROWN_SHADOW,
          [0, n, -1],
          s.first,
          shadeBox(this.trunks.verts, s.tree * TREE_VERTS, TREE_VERTS, TREE_STRIDE),
        );
      else
        layer(
          SHADE_PIECE + s.piece,
          CROWN_SHADOW,
          [s.start, s.end, s.piece],
          s.piece + 1,
          shadeBox(this.crownVerts, s.piece * CROWN_VERTS, CROWN_VERTS, CROWN_STRIDE),
        );
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** the frame's work on the CPU: its clock (the renderer's time, its age), each tree's season from the climate, its
   * layers' frame() and the metrics they report */
  frame(time: number, dt: number, climate: ClimateNow): void {
    const clock = this.clock;
    clock.time = time;
    clock.dt = dt;
    if (this.grows) clock.age += dt;
    const g = this.shown;
    g.trees.forEach((t, i) => (this.seasons[i] = treeSeason(climate.season, t)));
    // the shade leans with the sun: the trunks' and pieces' baked again once it has moved far enough to show, the
    // floor's and the shafts' pairs following it
    const lean = shadeSlant(climate.sun.slant);
    const all = Math.abs(lean - this.shadeLean) > RESHADE;
    if (all) this.shadeLean = lean;
    const floors = this.floor.follow(lean);
    const rays = this.rays.follow(climate.sun.slant);
    if (all || floors.length || rays.length) this.bakeShade(all, floors, rays);
    const f = (this.fctx ??= { clock, climate, ground: g, metrics: this.metrics });
    f.climate = climate;
    f.ground = g;
    for (const l of this.layers) l.frame?.(f);
  }

  /** whether a journey moves its forest: then its parts are drawn apart */
  get split(): boolean {
    return !identity(this.view);
  }

  /** what its layers draw with this frame: its view `view` of the camera `base` in uCam, its ground's values in the
   * shared uniforms (layer.ts, Shared) */
  private look(base: View, climate: ClimateNow, view: SliceView): DrawCtx {
    const s = this.stage;
    const c = s.common;
    const ctx = (this.ctx ??= {
      gl: s.gl,
      p: s.p!,
      common: c,
      piano: s.piano,
      clock: this.clock,
      climate,
      ground: this.shown,
      view: { x: 0, y: 0, hw: 1, hh: 1, aspect: 1 },
      empty: s.empty!,
      tree: -1,
      follows: false,
      at: (a, tree = -1) => this.depth((this.here = isTreeAnchor(a) ? this.trunkSlot[tree]! : this.slot.get(a)!)),
      leaves: (on) => this.onLeaves(on),
    });
    // lit with the weather's terms only while there is any: calm, the plain programs cost nothing extra
    ctx.p = weathered(climate) ? s.pw! : s.p!;
    ctx.empty = s.empty!;
    ctx.climate = climate;
    ctx.ground = this.shown;
    // scaled by k about the focus f, moved by o: a world point p shows where f + (p - f) k + o would without it, so
    // this slice's camera looks at cam - o / k + (f - cam)(1 - 1 / k), k times closer. Written so the identity gives
    // the camera exactly
    const { scale: k, focus: f, offset: o } = view;
    const v = ctx.view;
    v.x = c.uCam[0] = base.x - o[0] / k + (f[0] - base.x) * (1 - 1 / k);
    v.y = c.uCam[1] = base.y - o[1] / k + (f[1] - base.y) * (1 - 1 / k);
    v.hw = c.uCam[2] = base.hw / k;
    v.hh = c.uCam[3] = base.hh / k;
    v.aspect = base.aspect;
    c.uDrift = this.shown.drift;
    c.uBands = this.shown.bands;
    c.uShadeMap = this.shadeTex;
    c.uRays[0] = RAY_TILES[0];
    c.uRays[1] = RAY_TILES[1];
    c.uRays[2] = this.rays.mix;
    c.uFloorShade[0] = FLOOR_TILES[0];
    c.uFloorShade[1] = FLOOR_TILES[1];
    c.uFloorShade[2] = this.floor.mix;
    const flecks = partOf(this.shown, FLECKS);
    c.uFlecks[0] = flecks[0];
    c.uFlecks[1] = fleckShare(flecks, climate.season);
    c.uFlecks[2] = fleckLight(climate.rain);
    for (const l of this.layers) l.bind?.(c);
    touched(c);
    return ctx;
  }

  /**
   * Draws the slice, or a part of it, into target `into`, through its view of the camera `base`. All of it: first what
   * its layers prepare in targets of their own (the sky), then in `into` the canopy, opaque, front to back, writing
   * depth, unblended (a tiled GPU then removes hidden pixels itself); then the layers back to front, premultiplied over
   * what lies behind, tested against it but not writing it. Its background (through the camera as it is): the sky
   * prepared and the layers at BACK, nothing to test against. Its forest (through `view`): the canopy and every other
   * layer, over what the target holds.
   */
  draw(base: View, climate: ClimateNow, into: Target, part: Part = 'all', clear = false): void {
    const gl = this.stage.gl;
    const ctx = this.look(base, climate, part === 'back' ? STILL : this.view);
    if (part !== 'fore') for (const l of this.layers) l.prepare?.(ctx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo);
    gl.viewport(0, 0, into.w, into.h);
    // `into` new this frame (render.ts), cleared here, after the prepare: its depth too, so the depth clear below
    // isn't needed
    if (clear) clearTarget(gl);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let last: Layer | null = null;
    if (part === 'back') {
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      for (const a of BACK) last = this.drawAt(ctx, a, -1, last);
      return;
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    if (!clear) gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    if (!this.stage.hidden.has('canopy')) this.drawCanopy(ctx);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    for (const a of ANCHORS) {
      if (part === 'fore' && BACK.includes(a)) continue;
      // the tree anchors, per tree in the forest's order, where its trunk stands among its crown's pieces
      if (a === 'tree.behind') {
        for (const s of this.order) if (s.piece < 0) for (const ta of TREE_ANCHORS) last = this.drawAt(ctx, ta, s.tree, last);
      } else if (!isTreeAnchor(a)) last = this.drawAt(ctx, a, -1, last);
    }
  }

  /** what its layers keep falling while a journey shows no forest whole (Layer.journey): `share` of it, into `into`,
   * over everything, through the camera as it is */
  drawJourney(base: View, climate: ClimateNow, into: Target, share: number): void {
    const gl = this.stage.gl;
    const ctx = this.look(base, climate, STILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo);
    gl.viewport(0, 0, into.w, into.h);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const l of this.layers) {
      if (!l.journey || (this.stage.hidden.size && this.stage.hidden.has(this.ids.get(l)!))) continue;
      ctx.tree = -1;
      ctx.follows = false;
      l.journey(ctx, share);
    }
  }

  /** the layers at anchor `a` (for `tree`, at a tree anchor), each at its depth; returns the last one drawn */
  private drawAt(ctx: DrawCtx, a: Anchor, tree: number, last: Layer | null): Layer | null {
    const ls = this.placed.get(a);
    if (!ls) return last;
    for (const l of ls) {
      if (this.stage.hidden.size && this.stage.hidden.has(this.ids.get(l)!)) continue;
      ctx.tree = tree;
      ctx.follows = l === last;
      ctx.at(a, tree);
      l.draw(a, ctx);
      if (this.masked) this.onLeaves(false);
      last = l;
    }
    return last;
  }

  /**
   * ctx.leaves: on, the test turned round at a depth behind every slot (nearer only than nothing drawn at all), so a
   * draw shows only where the canopy wrote a depth, nearer than it: on the leaves. Off, the anchor's slot again.
   */
  private onLeaves(on: boolean): void {
    const gl = this.stage.gl;
    this.masked = on;
    if (on) {
      gl.depthFunc(gl.GREATER);
      const d = 1 - 0.5 / (this.slots + 1);
      gl.depthRange(d, d);
    } else {
      gl.depthFunc(gl.LESS);
      this.depth(this.here);
    }
  }

  /**
   * The canopy, all opaque, front to back, each piece at its depth: first every piece's body, then every fringe of
   * hanging leaves, cut out at their edges. A pixel is shaded by the nearest piece only, a cut-out one where its
   * leaves are thin; the bodies go first, unbroken by cut-outs, so a tiled GPU hides what lies behind them itself.
   */
  private drawCanopy(ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p;
    for (const [cr, first, count] of [
      [p.crown, 0, this.crownBody],
      [p.crownFringe, this.crownBody, this.crownIdx - this.crownBody],
    ] as const) {
      cr.use(ctx.common, {
        uPieces: this.pieces,
        uPieceShape: this.pieceShape,
        uPieceCount: this.pieceCount,
        uPieceLayer: SHADE_PIECE,
        uPieceShade: this.pieceShade,
        uCellSeed: CROWN_SEED,
      });
      gl.bindVertexArray(this.crownVao);
      let tree = -1;
      for (let i = this.order.length - 1; i >= 0; i--) {
        const s = this.order[i]!;
        if (s.piece < 0) continue;
        if (s.tree !== tree) this.leaves(ctx.ground, s, cr);
        tree = s.tree;
        this.depth(s.slot);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, (s.piece * this.crownIdx + first) * 2);
      }
    }
  }

  /** step s's crown in program p (in use): its kind of leaves, its season now and its shade of it */
  private leaves(g: Ground, s: Step, p: Program): void {
    const t = g.trees[s.tree]!;
    const kind = t.leaves;
    const l = this.stage.leaves;
    p.set({
      uStrip: l.strip[kind]!,
      uLeafFill: l.fill[kind]!,
      uSolid: l.solid[kind]!,
      uLeafTile: LEAF_FILL[kind]!.w * LEAF_FILL[kind]!.s * LEAF_SCALE,
      uLeafGain: l.gain[kind]!,
      uLeafLuma: l.luma[kind]!,
      uLeafKind: kind,
      uSeason: this.seasons[s.tree]!,
      uFoliage: t.foliage,
      uHaze: HAZE * t.depth,
    });
  }

  /** draws from here on lie at this slot's depth (assignSlots; every vertex shader puts z at 0, so the range is the
   * depth) */
  private depth(slot: number): void {
    const d = 1 - (slot + 1) / (this.slots + 1);
    this.stage.gl.depthRange(d, d);
  }

  /** the materials the wireframe colours, with their triangles, back to front */
  legend(): WireMaterial[] {
    return this.painted.flatMap((l) =>
      l === 'canopy'
        ? [{ name: 'crown.frag · canopy pieces', color: WIRE_CROWN, tris: (this.pieceCount * this.crownIdx) / 3 }]
        : l.legend(this.clock),
    );
  }

  /** every draw's edges, in its layer's colour, over the finished picture, through its view of the camera `base` */
  wire(base: View, climate: ClimateNow): void {
    const ctx = this.look(base, climate, this.view);
    for (const l of this.painted) {
      if (l === 'canopy') edges(ctx, this.wireCrownVao, WIRE_CROWN, 0, this.pieceCount * this.wireCrownIdx);
      else l.wire(ctx);
    }
  }
}
