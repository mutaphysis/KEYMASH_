// MYCELIUM_'s picture: a side view of the forest floor in WebGL2, panned in x and y. It is made of layers (layer.ts,
// layers/): each draws at its anchors, places in painter's order, into a target sized by the pixel budget, then post
// finishes it onto the canvas. That order is also each draw's depth: the canopy, all opaque, is drawn first, front to
// back, writing it (each piece's body, then its fringe of hanging leaves cut out at their edges), so each pixel is
// shaded by the nearest leaves only and everything behind them is skipped before it is shaded; the layers follow back
// to front, tested against it:
//   sky      the air behind everything (full screen)                                            layers/sky.ts
//   ridge    a mossy hill behind the floor                                                      layers/ridge.ts
//   ground   the moss-and-soil strip along the curve over the soil horizons (one mesh)          layers/ground.ts
//   forest   tree by tree from the back (trees.ts, crown.ts): its crown's pieces behind its trunk, the trunk
//            (layers/trunks.ts), the rest; each piece the canopy strip hanging along a U with the leaf fill for its
//            body, recoloured by the tree's season (the climate's); trees further back smaller and fading into the
//            air. The canopy's shade on itself, the trunks, hill and floor is baked once per forest into the shade map
//   buried   treasure and stones in the soil (buried.ts)                                       layers/buried.ts
//   post     contrast, vignette, grain
//   wire     debug only (dev builds' wireframe button): every draw's edges, one colour per shader or material
// The canopy and its shade map stay here rather than in a layer: they come before every layer (the depth the others
// are tested against, the shade they read), and the forest's steps that the tree anchors follow are the canopy's.
// Shaders live in shaders/, one file per piece.
import { CANOPIES, CANOPY, LEAF_FILL, LEAF_FILLS } from './assets';
import type { Assets, Trunk } from './assets';
import { CROWN_OPAQUE, CROWN_PIECES, treeSeason } from './crown';
import { TREES_MAX, TREE_SCALE } from './trees';
import { WORLD, heightAt, mixGround } from './ground';
import type { Ground } from './ground';
import { AIR, airOf, settled, stepClimate } from './climate';
import type { Air, ClimateNow, RGB } from './climate';
import { freeTarget, target, texture, vao, vertexBuffer } from './gl';
import type { Target } from './gl';
import type { GL, Program } from '../../engine/gl';
import { programs } from './shaders';
import type { Programs } from './shaders';
import { PixelBudget } from '../../ui/budget';
import { ANCHORS, TREE_ANCHORS, edges, isTreeAnchor } from './layer';
import type { Anchor, Clock, DrawCtx, Layer, RGBA, Shared, WireMaterial } from './layer';
import { SkyLayer } from './layers/sky';
import { RidgeLayer } from './layers/ridge';
import { GroundLayer } from './layers/ground';
import { HAZE, SHADE_TRUNK, TREE_STRIDE, TREE_VERTS, TrunkLayer, treeAt } from './layers/trunks';
import { BuriedLayer } from './layers/buried';
import { gain, meanColor } from './layers/picture';

const WIRE_COLOR: Record<'crown' | 'post', RGBA> = {
  crown: [1, 0.45, 0.35, 0.85],
  post: [1, 0.35, 0.85, 0.9],
};

/** view units from the top of the stage to the bottom, whatever its size */
export const VIEW_H = 720;
/** where the forest floor sits when the camera is at rest: this share of the view from the top */
const FLOOR_AT = 0.38;
/** seconds a ground needs to settle into an edited one */
const MORPH = 0.6;
/** a desktop starts at the top of the pixel ladder (src/ui/budget.ts), a touch screen this many steps down */
const TOUCH = 3;
/** how far out and in the camera zooms (1: VIEW_H tall) */
const ZOOM = [0.5, 4] as const;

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
 * SHADE_TRUNK), one per piece; tiles of one texture, SHADE_COLS across, so a bake is one render pass */
const SHADE_TEXEL = 16;
const SHADE_W = Math.ceil((WORLD.x1 - WORLD.x0) / SHADE_TEXEL);
const SHADE_H = Math.ceil((WORLD.top - WORLD.bottom) / SHADE_TEXEL);
const SHADE_PIECE = SHADE_TRUNK + TREES_MAX;
const SHADE_COLS = 9;
const SHADE_ROWS = Math.ceil((SHADE_PIECE + CROWN_PIECES) / SHADE_COLS);
/** the shade map's tiles: the world a tile covers (x0, y0, 1 / width, 1 / height); tiles across and down, half a texel
 * of a tile across and down (shaders/shademap.glsl) */
const SHADE_RECT = [WORLD.x0, WORLD.bottom, 1 / (SHADE_W * SHADE_TEXEL), 1 / (SHADE_H * SHADE_TEXEL)];
const SHADE_GRID = [SHADE_COLS, SHADE_ROWS, 0.5 / SHADE_W, 0.5 / SHADE_H];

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

export class ForestRenderer {
  /** false: no WebGL2 */
  readonly ok: boolean;
  /** settles once the programs are compiled (they compile in the background, frame() draws nothing before);
   * rejects with the ShaderError of one that doesn't */
  ready: Promise<void> = Promise.resolve();
  /** the one clock: the layers and post take time from it */
  readonly clock: Clock = {
    time: 0,
    dt: 0,
    age: 0,
    gentle: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  /** where the camera looks, in view units; clamped to the world each frame */
  cam = { x: 0, y: 0 };
  /** 1: VIEW_H units tall; pinch or ctrl + wheel changes it */
  zoom = 1;
  /** debug: draw every draw's edges over the picture (dev builds' wireframe button) */
  wire = false;

  private cv: HTMLCanvasElement;
  private gl: GL | null;
  private lost = false;
  private assets: Assets | null = null;
  /** the pictures are textures (upload with a live context) */
  private uploaded = false;
  private W = 1;
  private H = 1;
  private budget: PixelBudget;
  private scene: Target | null = null;

  /** every program (shaders/index.ts), once compiled; setups counts setup() calls, so a context lost and restored
   * while they compiled keeps the newer ones */
  private p: Programs | null = null;
  private setups = 0;
  /** the climate's air, refreshed in place each frame (airOf): the shared uniforms hold its arrays */
  private air: Air = {
    skyHigh: [...AIR.skyHigh],
    skyLow: [...AIR.skyLow],
    light: [...AIR.light],
    tint: [...AIR.tint],
    deep: [...AIR.deep],
  };
  /** what the frame's programs share, each taking what it declares (layer.ts, Shared: who fills which) */
  private common: Shared = {
    uCam: new Float32Array(4),
    uSkyHigh: this.air.skyHigh,
    uSkyLow: this.air.skyLow,
    uLight: this.air.light,
    uTint: this.air.tint,
    uDeep: this.air.deep,
    uDrift: [0, 0],
    uBands: [0, 0, 0],
    uShadeMap: null,
    uShadeRect: SHADE_RECT,
    uShadeGrid: SHADE_GRID,
    uStrip: null,
    uCellSeed: 0,
    uGroundAt: null,
    uGroundCols: [0, 1],
    uLift: 0,
    uMossV: 0,
    uSoil: null,
    uSoilTile: 1,
    uSoilGain: [1, 1, 1],
    uEarth: [0.3, 0.22, 0.15],
    uMossFill: null,
    uMossTile: 1,
  };
  /** the climate as it is now, stepped toward the goal's each frame */
  private climate: ClimateNow | null = null;

  /** the layers; at one anchor they draw in this order */
  private trunks = new TrunkLayer();
  private layers: Layer[] = [new SkyLayer(), new RidgeLayer(), new GroundLayer(this.common), this.trunks, new BuriedLayer()];
  /** who draws at each anchor; the layers and the canopy in painter's order, for the wireframe and its legend */
  private placed = new Map<Anchor, Layer[]>();
  private painted: (Layer | 'canopy')[] = [];
  /** the anchors' depth slots (assignSlots): an anchor with a layer at it, and each tree's trunk */
  private slot = new Map<Anchor, number>();
  private trunkSlot: number[] = [];
  /** what a layer draws with (frame() makes it once there is something to draw) */
  private ctx: DrawCtx | null = null;

  private empty: WebGLVertexArrayObject | null = null;
  /** the canopy's shade, baked per forest (bakeShade): the framebuffer its layers are drawn into */
  private shadeFbo: WebGLFramebuffer | null = null;
  /** the canopy, per kind of leaves (trees.ts: LEAVES): its canopy strip and leaf fill, where the strip stops being
   * solid, the fill's colour matched to the strip's dense top and that top's brightness (what the season's colours
   * map from) */
  private canopyTex: WebGLTexture[] = [];
  private leafTex: WebGLTexture[] = [];
  private canopySolid = CANOPIES.map(() => 0.3);
  private leafGain: RGB[] = CANOPIES.map(() => [1, 1, 1]);
  private leafLuma = CANOPIES.map(() => 0.3);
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
  /** the forest's draws in painter's order (forestOrder), and how many depth slots the frame has */
  private order: Step[] = [];
  private slots = 1;

  /** the ground drawn now, the one it eases toward, and how long that still takes */
  private shown: Ground | null = null;
  private goal: Ground | null = null;
  private morph = 0;

  constructor(cv: HTMLCanvasElement) {
    this.cv = cv;
    this.gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: true });
    this.ok = !!this.gl;
    this.budget = new PixelBudget(undefined, typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches ? 0 : TOUCH);
    for (const a of ANCHORS) {
      if (a === 'tree.front') this.painted.push('canopy');
      for (const l of this.layers) {
        if (!l.anchors.includes(a)) continue;
        this.placed.set(a, [...(this.placed.get(a) ?? []), l]);
        if (!this.painted.includes(l)) this.painted.push(l);
      }
    }
    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.uploaded = false;
      this.scene = null;
    });
    cv.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.setup();
      if (this.assets) this.upload(this.assets);
      if (this.shown) this.build(this.shown);
    });
    this.setup();
  }

  /** prefers-reduced-motion (read once) */
  get gentle(): boolean {
    return this.clock.gentle;
  }

  /** the context, unless there is none or it is lost */
  private live(): GL | null {
    return this.lost ? null : this.gl;
  }

  /** programs, the layers' GL objects, the canopy's buffers and the shade map; again after a lost context */
  private setup(): void {
    const gl = this.gl;
    if (!gl) return;
    // a saved shader file (dev) relinks them in place; the baked shade comes from one of them
    const setup = ++this.setups;
    this.p = null;
    this.ready = programs(gl, () => this.bakeShade()).then((p) => {
      if (setup !== this.setups) return;
      this.p = p;
      this.bakeShade();
    });
    this.empty = gl.createVertexArray();
    for (const l of this.layers) l.setup(gl);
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
    const shade = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shade);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, SHADE_W * SHADE_COLS, SHADE_H * SHADE_ROWS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.common.uShadeMap = shade;
    this.shadeFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shade, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** the pictures as textures: each layer's, and the crowns' leaves */
  upload(a: Assets): void {
    this.assets = a;
    const gl = this.live();
    for (const l of this.layers) l.upload?.(gl, a);
    if (!gl) return;
    // the crowns' leaves, per kind: the canopy strip (cut into cells like the ground strip, so clamped) and its leaf
    // fill (hex-tiled, so repeating); the fill's colour matched to the strip's dense top, whose brightness the
    // season's colours map from
    this.canopyTex = CANOPIES.map((k) => texture(gl, a[k], 'clamp', 'clamp'));
    this.leafTex = LEAF_FILLS.map((k) => texture(gl, a[k], 'repeat', 'repeat'));
    CANOPIES.forEach((k, i) => {
      const solid = solidRows(a[k]);
      const top = meanColor(a[k], 0, 0.8 * solid);
      this.canopySolid[i] = solid;
      this.leafGain[i] = gain(top, [meanColor(a[LEAF_FILLS[i]!], 0, 1)], 0.6, 1.6);
      this.leafLuma[i] = 0.299 * top[0] + 0.587 * top[1] + 0.114 * top[2];
    });
    this.uploaded = true;
  }

  /** trunks as they arrive (assets.ts: fetchTrunks; layers/trunks.ts). A ground may only be set once its trunks are
   * here */
  addTrunks(trunks: Map<number, Trunk>): void {
    this.trunks.addTrunks(this.live(), trunks);
  }

  /** a new ground (its trunks added already): eases in from the one shown, or snaps (`now`, or nothing shown yet) */
  setGround(g: Ground, now = false): void {
    this.goal = g;
    this.clock.age = 0;
    if (now || !this.shown || this.gentle) {
      this.shown = g;
      this.morph = 0;
      this.climate = settled(g.climate);
      this.build(g);
      this.trunks.dropTrunks(this.live(), g);
    } else this.morph = MORPH;
  }

  /** the camera at rest: the floor under x at FLOOR_AT of the view */
  home(x = 0): void {
    this.cam.x = x;
    this.cam.y = (this.shown ? heightAt(this.shown, x) : 0) + this.viewH * (FLOOR_AT - 0.5);
    this.clamp();
  }

  /** view units from the top of the stage to the bottom at the current zoom */
  get viewH(): number {
    return VIEW_H / this.zoom;
  }

  /** moves the camera by a drag of dx, dy CSS pixels (the world follows the finger) */
  pan(dx: number, dy: number): void {
    const k = this.viewH / this.H;
    this.cam.x -= dx * k;
    this.cam.y += dy * k;
    this.clamp();
  }

  /** zooms by `f` (> 1: closer) around the stage point x, y (CSS pixels): what is under it stays there */
  zoomAt(f: number, x: number, y: number): void {
    const k = this.viewH / this.H;
    const wx = this.cam.x + (x - this.W / 2) * k;
    const wy = this.cam.y - (y - this.H / 2) * k;
    this.zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], this.zoom * f));
    const k2 = this.viewH / this.H;
    this.cam.x = wx - (x - this.W / 2) * k2;
    this.cam.y = wy + (y - this.H / 2) * k2;
    this.clamp();
  }

  private clamp(): void {
    const hh = this.viewH / 2;
    const hw = (hh * this.W) / this.H;
    const c = this.cam;
    c.x = WORLD.x1 - WORLD.x0 <= 2 * hw ? (WORLD.x0 + WORLD.x1) / 2 : Math.max(WORLD.x0 + hw, Math.min(WORLD.x1 - hw, c.x));
    c.y = WORLD.top - WORLD.bottom <= 2 * hh ? (WORLD.top + WORLD.bottom) / 2 : Math.max(WORLD.bottom + hh, Math.min(WORLD.top - hh, c.y));
  }

  resize(cssW: number, cssH: number): void {
    this.W = Math.max(1, cssW);
    this.H = Math.max(1, cssH);
    const dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2);
    const w = Math.max(1, Math.round(this.W * dpr));
    const h = Math.max(1, Math.round(this.H * dpr));
    if (this.cv.width !== w || this.cv.height !== h) {
      this.cv.width = w;
      this.cv.height = h;
    }
    this.clamp();
  }

  /** a ground's meshes: every layer's, then the canopy's; the slots of its steps, and its shade */
  private build(g: Ground): void {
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
    const tops = g.trees.map((t) => treeAt(g, t));
    const v = this.crownVerts;
    // per column of the outline: x, y, the outward normal, arc length from the first
    const e: number[][] = [];
    this.pieceCount = g.crown.pieces.length;
    g.crown.pieces.forEach(({ tree, layer, dx, bottom: b, left: l, right: r, ry: h, round, wobble }, p) => {
      // crown.ts gives the pieces relative to their trunk's top, scaled by TREE_SCALE only: a smaller tree further
      // back keeps a crown as wide as any, or the crowns shrank to lollipops; the strip is its tree's kind of leaves
      const { top } = tops[tree]!;
      const kind = g.trees[tree]!.leaves;
      const sw = CANOPY[kind]!.w * CANOPY[kind]!.s * LEAF_SCALE;
      const sh = CANOPY[kind]!.h * CANOPY[kind]!.s * LEAF_SCALE;
      const din = this.canopySolid[kind]! * sh;
      // how far out the ribbon is opaque: CROWN_OPAQUE of its dense band
      const opaque = CROWN_OPAQUE * this.canopySolid[kind]!;
      const [bottom, left, right, ry] = [b, l, r, h].map((n) => n * TREE_SCALE) as [number, number, number, number];
      const cx = top[0] + dx * TREE_SCALE;
      const cy = top[1] + bottom + ry;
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

  /** the scene target for the canvas as it is now and the current budget */
  private ensureTarget(gl: GL): Target {
    const k = this.budget.scale(this.cv.width, this.cv.height);
    const w = Math.max(1, Math.round(this.cv.width * k));
    const h = Math.max(1, Math.round(this.cv.height * k));
    if (this.scene && (this.scene.w !== w || this.scene.h !== h)) {
      freeTarget(gl, this.scene);
      this.scene = null;
    }
    return (this.scene ??= target(gl, w, h));
  }

  frame(dt: number): void {
    const gl = this.gl;
    if (!gl || this.lost || !this.p || !this.shown || !this.goal || !this.climate || !this.uploaded) return;
    const clock = this.clock;
    clock.dt = dt;
    clock.time += dt;
    clock.age += dt;
    this.budget.frame(dt);
    if (this.morph > 0) {
      this.morph = Math.max(0, this.morph - dt);
      this.shown = this.morph > 0 ? mixGround(this.shown, this.goal, 1 - Math.exp(-dt * 7)) : this.goal;
      this.build(this.shown);
      if (this.morph === 0) this.trunks.dropTrunks(gl, this.goal);
    }
    // the climate goes on, the air every program shares follows it
    const climate = this.climate;
    stepClimate(climate, this.goal.climate, dt, clock.gentle);
    airOf(climate, this.air);
    this.clamp();
    const g = this.shown;
    for (const l of this.layers) l.frame?.(clock, climate, g);
    g.trees.forEach((t, i) => (this.seasons[i] = treeSeason(climate.season, t)));

    const t = this.ensureTarget(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    const p = this.p;
    const c = this.common;
    const ctx = (this.ctx ??= {
      gl,
      p,
      common: c,
      clock,
      climate,
      ground: g,
      view: { x: 0, y: 0, hw: 1, hh: 1, aspect: 1 },
      empty: this.empty!,
      tree: -1,
      follows: false,
      at: (a, tree = -1) => this.depth(isTreeAnchor(a) ? this.trunkSlot[tree]! : this.slot.get(a)!),
    });
    ctx.p = p;
    ctx.climate = climate;
    ctx.ground = g;
    ctx.empty = this.empty!;
    const view = ctx.view;
    view.x = c.uCam[0] = this.cam.x;
    view.y = c.uCam[1] = this.cam.y;
    view.hh = c.uCam[3] = this.viewH / 2;
    view.hw = c.uCam[2] = (view.hh * this.W) / this.H;
    view.aspect = this.W / this.H;
    c.uDrift = g.drift;
    c.uBands = g.bands;
    // painter's order as depth: first the canopy, opaque, front to back, writing it, unblended (a tiled GPU then
    // removes hidden pixels itself); then the layers back to front, premultiplied over what lies behind, tested
    // against it but not writing it
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    this.drawCanopy(g);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let last: Layer | null = null;
    for (const a of ANCHORS) {
      // the tree anchors, per tree in the forest's order, where its trunk stands among its crown's pieces
      if (a === 'tree.behind') {
        for (const s of this.order) if (s.piece < 0) for (const ta of TREE_ANCHORS) last = this.drawAt(ctx, ta, s.tree, last);
      } else if (!isTreeAnchor(a)) last = this.drawAt(ctx, a, -1, last);
    }

    // post: onto the canvas
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthRange(0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    p.post.use(null, { uScene: t.tex, uAspect: [view.aspect, 1], uSeed: clock.gentle ? 0 : (clock.time * 97.13) % 1000 });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.wire) this.drawWire(ctx);
    gl.bindVertexArray(null);
  }

  /** the layers at anchor `a` (for `tree`, at a tree anchor), each at its depth; returns the last one drawn */
  private drawAt(ctx: DrawCtx, a: Anchor, tree: number, last: Layer | null): Layer | null {
    const ls = this.placed.get(a);
    if (!ls) return last;
    for (const l of ls) {
      ctx.tree = tree;
      ctx.follows = l === last;
      ctx.at(a, tree);
      l.draw(a, ctx);
      last = l;
    }
    return last;
  }

  /**
   * The canopy, all opaque, front to back, each piece at its depth: first every piece's body, then every fringe of
   * hanging leaves, cut out at their edges. A pixel is shaded by the nearest piece only, a cut-out one where its
   * leaves are thin; the bodies go first, unbroken by cut-outs, so a tiled GPU hides what lies behind them itself.
   */
  private drawCanopy(g: Ground): void {
    const gl = this.gl!;
    const p = this.p!;
    for (const [cr, first, count] of [
      [p.crown, 0, this.crownBody],
      [p.crownFringe, this.crownBody, this.crownIdx - this.crownBody],
    ] as const) {
      cr.use(this.common, {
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
        if (s.tree !== tree) this.leaves(g, s, cr);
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
    p.set({
      uStrip: this.canopyTex[kind]!,
      uLeafFill: this.leafTex[kind]!,
      uSolid: this.canopySolid[kind]!,
      uLeafTile: LEAF_FILL[kind]!.w * LEAF_FILL[kind]!.s * LEAF_SCALE,
      uLeafGain: this.leafGain[kind]!,
      uLeafLuma: this.leafLuma[kind]!,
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
    this.gl!.depthRange(d, d);
  }

  /**
   * The canopy's shade, baked into the shade map once per forest instead of every pixel of every frame looping over
   * the pieces: the floor's layer (every piece's column shade, at the floor's strength), each trunk's (every piece's,
   * and the occlusion by the pieces drawn after it), each piece's (its own crown's other pieces, as in a crown standing
   * alone, and the occlusion by the pieces drawn after it).
   */
  private bakeShade(): void {
    const gl = this.gl;
    const sh = this.p?.shade;
    if (!gl || this.lost || !sh || !this.shadeFbo) return;
    const n = this.pieceCount;
    const hw = (SHADE_W * SHADE_TEXEL) / 2;
    const hh = (SHADE_H * SHADE_TEXEL) / 2;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeFbo);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    sh.use(null, { uCam: [WORLD.x0 + hw, WORLD.bottom + hh, hw, hh], uPieces: this.pieces, uPieceShape: this.pieceShape, uPieceCount: n });
    gl.bindVertexArray(this.empty);
    gl.enable(gl.SCISSOR_TEST);
    // layer i: its tile as the viewport (the full-screen triangle spans the world in it), the scissor within it
    const layer = (i: number, dark: number, cast: [number, number, number], first: number, box: [number, number, number, number]) => {
      const x = (i % SHADE_COLS) * SHADE_W;
      const y = Math.floor(i / SHADE_COLS) * SHADE_H;
      gl.viewport(x, y, SHADE_W, SHADE_H);
      gl.scissor(x + box[0], y + box[1], box[2], box[3]);
      sh.set({ uCrownShadow: dark, uCast: cast, uFirst: first });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // a trunk's or a piece's layer is only ever read where it is drawn: baked within its mesh's bounds; the floor's
    // everywhere
    layer(0, FLOOR_SHADOW, [0, n, -1], n, [0, 0, SHADE_W, SHADE_H]);
    for (const s of this.order) {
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

  /** the materials the wireframe colours, with their triangles, back to front: what the legend lists */
  wireLegend(): WireMaterial[] {
    return [
      ...this.painted.flatMap((l) =>
        l === 'canopy'
          ? [{ name: 'crown.frag · canopy pieces', color: WIRE_COLOR.crown, tris: (this.pieceCount * this.crownIdx) / 3 }]
          : l.legend(this.clock),
      ),
      { name: 'post.frag · full-screen', color: WIRE_COLOR.post, tris: 1 },
    ];
  }

  /**
   * Every draw's edges, on the canvas over the finished picture, in its layer's colour. The full-screen triangle of
   * post (and the sky's, the same one: corners -1,-1 / 3,-1 / -1,3) has its edges along the screen's left and bottom
   * borders and off screen, so at most a line on the border shows; the legend lists it anyway.
   */
  private drawWire(ctx: DrawCtx): void {
    const gl = ctx.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    ctx.p.wireScreen.use(null, { uColor: WIRE_COLOR.post });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.LINE_LOOP, 0, 3);
    for (const l of this.painted) {
      if (l === 'canopy') edges(ctx, this.wireCrownVao, WIRE_COLOR.crown, 0, this.pieceCount * this.wireCrownIdx);
      else l.wire(ctx);
    }
    gl.disable(gl.BLEND);
  }
}
