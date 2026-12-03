// The trunks (trees.ts), tree by tree from the back, each between its crown's pieces (slice.ts draws those): standing
// in the floor, the foot sunk into the moss, the ground projected onto it and handed over in height blends
// (shaders/tree.frag). A tree further back fades into the air. Only the trunks some slice stands are on the GPU.
import { TREE_PAGES } from '../assets';
import type { Assets, Trunk } from '../assets';
import { TREE_SINK, heightAt } from '../ground';
import type { Ground } from '../ground';
import type { RGB } from '../climate';
import { TREE_SCALE, TREES_MAX, trunkFrame } from '../trees';
import type { Tree } from '../trees';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { gain, meanColor } from './picture';

/** a tree's mesh: this many columns; the rows below KNEE (a share of the picture from the top) bend with the floor */
const TREE_COLS = 16;
const KNEE = 0.82;
/** the mesh's rows, down the picture: its top, the knee, its foot */
export const TREE_ROWS = [0, KNEE, 1] as const;
/** vertices per tree */
export const TREE_VERTS = (TREE_COLS + 1) * TREE_ROWS.length;
/** floats per vertex: position, uv in the picture */
export const TREE_STRIDE = 4;
/** how far a tree furthest back (Tree.depth 1) has faded into the air: its trunk and its crown */
export const HAZE = 0.3;
/** the shade map's layer of tree 0's trunk (slice.ts bakes them) */
export const SHADE_TRUNK = 1;
const WIRE: RGBA = [1, 1, 1, 0.8];

/** tree t's foot (the manifest's anchor, TREE_SINK under the floor at its x: about 7 cm into the dense moss) and the
 * top of its trunk, leaning with it, and its view units per tree unit */
export function treeAt(g: Ground, t: Tree): { foot: number; top: [number, number]; k: number } {
  const f = trunkFrame(t);
  const k = TREE_SCALE * t.scale;
  const foot = heightAt(g, t.x) - TREE_SINK;
  const h = f.ay * f.s * k * t.stretch;
  return { foot, top: [t.x + h * Math.sin(t.tilt), foot + h * Math.cos(t.tilt)], k };
}

/**
 * Tree t's mesh, its foot at `base` over x = t.x on `floor`: per column (TREE_COLS + 1, left to right as drawn) per
 * TREE_ROWS row (top, knee, foot) `put(column, row, x, y, u, v)`, u and v in texels of its page. Its picture at its
 * size, mirrored or not; above KNEE it leans by its tilt (a shear: the foot stays on the floor); below, each column
 * bends toward the floor under it, so the foot follows a slope instead of floating over one side of it. The forest's
 * trees and the far ones (layers/far.ts) are laid by it, so a far row arriving at depth 1 stands as the forest it
 * becomes: a flat far tree's foot floated where the floor fell away, and fading into the bent one it slid (user, 3 Dec).
 */
export function treeGrid(
  t: Tree,
  base: number,
  floor: (x: number) => number,
  put: (i: number, j: number, x: number, y: number, u: number, v: number) => void,
): void {
  const f = trunkFrame(t);
  const k = TREE_SCALE * t.scale;
  const w = f.w * f.s * k;
  const h = f.h * f.s * k * t.stretch;
  const foot = f.ay / f.h;
  // the anchor's share of the width, from the left as drawn
  const ax = t.flip ? 1 - f.ax / f.w : f.ax / f.w;
  const lean = Math.sin(t.tilt);
  const up = Math.cos(t.tilt);
  for (let i = 0; i <= TREE_COLS; i++) {
    const s = i / TREE_COLS;
    const u = t.flip ? 1 - s : s;
    const x = t.x + (s - ax) * w;
    const bend = floor(x) - floor(t.x);
    TREE_ROWS.forEach((r, j) => {
      const above = (foot - r) * h;
      const y = base + above * up + bend * Math.min(1, Math.max(0, (r - KNEE) / (foot - KNEE)));
      put(i, j, x + above * lean, y, f.x + u * f.w, f.y + r * f.h);
    });
  }
}

/** a tree mesh's indices (treeGrid's vertices, TREE_VERTS a tree, tree n's after tree n - 1's) for `trees` trees:
 * triangles, a quad per cell, and edges for the wireframe */
export function treeIndices(trees: number): { tris: Uint16Array; lines: Uint16Array } {
  const tris: number[] = [];
  const lines: number[] = [];
  const R = TREE_ROWS.length;
  for (let t = 0; t < trees; t++) {
    for (let i = 0; i <= TREE_COLS; i++) {
      const a = t * TREE_VERTS + i * R;
      const b = a + R;
      for (let r = 0; r + 1 < R; r++) {
        lines.push(a + r, a + r + 1);
        if (i < TREE_COLS) {
          tris.push(a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1);
          lines.push(a + r, b + r, a + r + 1, b + r);
        }
      }
      if (i < TREE_COLS) lines.push(a + R - 1, b + R - 1);
    }
  }
  return { tris: new Uint16Array(tris), lines: new Uint16Array(lines) };
}

/**
 * What every slice's trunks share: the trunks' pictures as they arrive, and as textures those of the trunks some slice
 * stands, counted per holder (each slice's trunks, and its far woods, which stand the same pictures further back,
 * layers/far.ts): a trunk is 10 MB or more on the GPU and each new forest stands others, so its textures go once the
 * last holder lets go. One that comes back is uploaded again from the pictures (a few ms).
 */
export class TrunkKind implements LayerKind {
  readonly id = 'trunks';
  readonly anchors: readonly Anchor[] = ['tree.trunk'];
  /** the moss carpets' colour matched to the floor strip's moss: what climbs the foot */
  mossGain: RGB = [1, 1, 1];
  /** by TRUNKS index: the pictures (assets.ts keeps them anyway), the textures, how many holders stand each */
  private pictures = new Map<number, Trunk>();
  private tex = new Map<number, { picture: WebGLTexture; relief: WebGLTexture }>();
  private held = new Map<number, number>();

  /** again after a lost context: the textures of every trunk a slice stands */
  setup(gl: GL): void {
    this.tex.clear();
    for (const i of this.held.keys()) this.upload1(gl, i);
  }

  /** the moss climbing the foot matches the floor strip's moss (rows 15–50 %: under the tufts, above the soil) */
  upload(_gl: GL | null, a: Assets): void {
    const carpets = [a['moss-0'], a['moss-1'], a['moss-2'], a['moss-3']].map((m) => meanColor(m, 0, 1));
    this.mossGain = gain(meanColor(a.ground, 0.15, 0.5), carpets, 0.5, 1.5);
  }

  slice(): TrunkLayer {
    return new TrunkLayer(this);
  }

  /** trunks as they arrive (assets.ts: fetchTrunks). A slice may only stand a forest once its trunks are here */
  addTrunks(trunks: Map<number, Trunk>): void {
    for (const [i, t] of trunks) this.pictures.set(i, t);
  }

  /** a holder stands trunk i: its textures, made when the first does (gl null: when the context comes back) */
  hold(gl: GL | null, i: number): void {
    const n = this.held.get(i) ?? 0;
    this.held.set(i, n + 1);
    if (!n && gl) this.upload1(gl, i);
  }

  /** a holder lets go of trunk i: its textures go with the last */
  release(gl: GL | null, i: number): void {
    const n = this.held.get(i)! - 1;
    if (n) return void this.held.set(i, n);
    this.held.delete(i);
    const tex = this.tex.get(i);
    this.tex.delete(i);
    if (!tex || !gl || gl.isContextLost()) return;
    gl.deleteTexture(tex.picture);
    gl.deleteTexture(tex.relief);
  }

  textures(i: number): { picture: WebGLTexture; relief: WebGLTexture } {
    return this.tex.get(i)!;
  }

  /** a trunk's picture and relief as textures (the relief is data: mipmapped like a picture, the normals average out
   * with distance) */
  private upload1(gl: GL, i: number): void {
    const t = this.pictures.get(i)!;
    this.tex.set(i, { picture: texture(gl, t.picture, 'clamp', 'clamp'), relief: texture(gl, t.relief, 'clamp', 'clamp') });
  }
}

export class TrunkLayer implements Layer {
  /** the meshes one after the other (TREE_COLS + 1 columns of TREE_ROWS each); the canopy's shade bake reads their
   * bounds */
  readonly verts = new Float32Array(TREES_MAX * TREE_VERTS * TREE_STRIDE);
  private vbo: WebGLBuffer | null = null;
  /** indices per tree (triangles, and edges for the wireframe) */
  private mesh: WebGLVertexArrayObject | null = null;
  private idx = 0;
  private wireVao: WebGLVertexArrayObject | null = null;
  private wireIdx = 0;
  /** how many trees the forest has */
  private count = 0;
  /** the trunks it stands (TRUNKS indices), held in its kind, and the trees they are for */
  private stands = new Set<number>();
  private trees: readonly Tree[] | null = null;

  constructor(private kind: TrunkKind) {}

  setup(gl: GL): void {
    // pos xy, uv in the picture; per tree TREE_ROWS per column, a quad per cell; tree t's vertices and indices follow
    // tree t - 1's
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const { tris, lines } = treeIndices(TREES_MAX);
    this.idx = tris.length / TREES_MAX;
    this.mesh = vao(gl, this.vbo, [2, 2], tris);
    this.wireIdx = lines.length / TREES_MAX;
    this.wireVao = vao(gl, this.vbo, [2, 2], lines);
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
    for (const i of this.stands) this.kind.release(gl, i);
    this.stands.clear();
  }

  /**
   * The meshes, one after the other: each its picture at its size, mirrored or not, its foot standing in the floor
   * (treeAt), its foot bent with the floor (treeGrid). The trunks it stands are held in its kind (the new ones first,
   * so one standing in both forests stays).
   */
  build(g: Ground, gl: GL | null): void {
    if (g.trees !== this.trees) {
      this.trees = g.trees;
      const want = new Set(g.trees.map((t) => t.trunk));
      for (const i of want) if (!this.stands.has(i)) this.kind.hold(gl, i);
      for (const i of this.stands) if (!want.has(i)) this.kind.release(gl, i);
      this.stands = want;
    }
    const v = this.verts;
    this.count = g.trees.length;
    const floor = (x: number) => heightAt(g, x);
    g.trees.forEach((t, n) => {
      const page = TREE_PAGES[t.trunk]!;
      treeGrid(t, treeAt(g, t).foot, floor, (i, j, x, y, u, w) => {
        // u, w in its page (the picture sits GAP texels in, the relief page has the same layout)
        v.set([x, y, u / page.w, w / page.h], (n * TREE_VERTS + i * TREE_ROWS.length + j) * TREE_STRIDE);
      });
    });
    if (!gl || !this.vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v, 0, g.trees.length * TREE_VERTS * TREE_STRIDE);
  }

  /** ctx.tree's trunk: its picture and its grade, blended over what lies behind, hidden where leaves in front cover
   * it. The trunks come one after the other (ctx.follows), so the program is set up once for all of them */
  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const tr = ctx.p.tree;
    if (!ctx.follows) {
      tr.use(ctx.common, { uSink: TREE_SINK, uMossGain: this.kind.mossGain });
      gl.bindVertexArray(this.mesh);
    }
    const n = ctx.tree;
    const t = ctx.ground.trees[n]!;
    const tex = this.kind.textures(t.trunk);
    tr.set({
      uTree: tex.picture,
      uRelief: tex.relief,
      uSeed: t.seed,
      uGrade: [...t.tint, t.saturation],
      uClimb: t.climb,
      uShadeLayer: SHADE_TRUNK + n,
      uHaze: HAZE * t.depth,
    });
    gl.drawElements(gl.TRIANGLES, this.idx, gl.UNSIGNED_SHORT, n * this.idx * 2);
  }

  legend(): WireMaterial[] {
    return [{ name: 'tree.frag · trees', color: WIRE, tris: (this.count * this.idx) / 3 }];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE, 0, this.count * this.wireIdx);
  }
}
