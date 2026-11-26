// The trunks (trees.ts), tree by tree from the back, each between its crown's pieces (render.ts draws those): standing
// in the floor, the foot sunk into the moss, the ground projected onto it and handed over in height blends
// (shaders/tree.frag). A tree further back fades into the air. Only the trunks a forest stands are on the GPU.
import { TREE_PAGES } from '../assets';
import type { Assets, Trunk } from '../assets';
import { heightAt } from '../ground';
import type { Ground } from '../ground';
import type { RGB } from '../climate';
import { TREE_SCALE, TREES_MAX, trunkFrame } from '../trees';
import type { Tree } from '../trees';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges } from '../layer';
import type { Anchor, DrawCtx, Layer, RGBA, WireMaterial } from '../layer';
import { gain, meanColor } from './picture';

/** a tree's mesh: this many columns; the rows below KNEE (a share of the picture from the top) bend with the floor */
const TREE_COLS = 16;
const KNEE = 0.82;
/** the mesh's rows, down the picture: its top, the knee, its foot */
const TREE_ROWS = [0, KNEE, 1] as const;
/** vertices per tree */
export const TREE_VERTS = (TREE_COLS + 1) * TREE_ROWS.length;
/** floats per vertex: position, uv in the picture */
export const TREE_STRIDE = 4;
/** how far a tree's foot is sunk under the floor's curve: the strip's dense moss starts about 17 units under it (its
 * top rows are clear, then tufts), so this is the foot about 7 cm into the moss */
const SINK = 45;
/** how far a tree furthest back (Tree.depth 1) has faded into the air: its trunk and its crown */
export const HAZE = 0.3;
/** the shade map's layer of tree 0's trunk (render.ts bakes them) */
export const SHADE_TRUNK = 1;
const WIRE: RGBA = [1, 1, 1, 0.8];

/** tree t's foot (the manifest's anchor, SINK under the floor at its x) and the top of its trunk, leaning with it,
 * and its view units per tree unit */
export function treeAt(g: Ground, t: Tree): { foot: number; top: [number, number]; k: number } {
  const f = trunkFrame(t);
  const k = TREE_SCALE * t.scale;
  const foot = heightAt(g, t.x) - SINK;
  const h = f.ay * f.s * k * t.stretch;
  return { foot, top: [t.x + h * Math.sin(t.tilt), foot + h * Math.cos(t.tilt)], k };
}

export class TrunkLayer implements Layer {
  readonly id = 'trunks';
  readonly anchors: readonly Anchor[] = ['tree.trunk'];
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
  /** the trunks the forest stands (and the one easing in), and their pictures and reliefs as textures (by TRUNKS
   * index; dropTrunks frees the others) */
  private trunks = new Map<number, Trunk>();
  private tex = new Map<number, { picture: WebGLTexture; relief: WebGLTexture }>();
  /** the moss carpets' colour matched to the floor strip's moss: what climbs the foot */
  private mossGain: RGB = [1, 1, 1];

  /** the meshes, and the trunks' textures again after a lost context */
  setup(gl: GL): void {
    // pos xy, uv in the picture; per tree TREE_ROWS per column, a quad per cell; tree t's vertices and indices follow
    // tree t - 1's
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const tidx: number[] = [];
    const tlines: number[] = [];
    const R = TREE_ROWS.length;
    for (let t = 0; t < TREES_MAX; t++) {
      for (let i = 0; i <= TREE_COLS; i++) {
        const a = t * TREE_VERTS + i * R;
        const b = a + R;
        for (let r = 0; r + 1 < R; r++) {
          tlines.push(a + r, a + r + 1);
          if (i < TREE_COLS) {
            tidx.push(a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1);
            tlines.push(a + r, b + r, a + r + 1, b + r);
          }
        }
        if (i < TREE_COLS) tlines.push(a + R - 1, b + R - 1);
      }
    }
    this.idx = tidx.length / TREES_MAX;
    this.mesh = vao(gl, this.vbo, [2, 2], new Uint16Array(tidx));
    this.wireIdx = tlines.length / TREES_MAX;
    this.wireVao = vao(gl, this.vbo, [2, 2], new Uint16Array(tlines));
    this.tex.clear();
    for (const [i, t] of this.trunks) this.tex.set(i, this.textures(gl, t));
  }

  /** the moss climbing the foot matches the floor strip's moss (rows 15–50 %: under the tufts, above the soil) */
  upload(_gl: GL | null, a: Assets): void {
    const carpets = [a['moss-0'], a['moss-1'], a['moss-2'], a['moss-3']].map((m) => meanColor(m, 0, 1));
    this.mossGain = gain(meanColor(a.ground, 0.15, 0.5), carpets, 0.5, 1.5);
  }

  /** trunks as they arrive (assets.ts: fetchTrunks), as textures: their pictures and reliefs (data: mipmapped like a
   * picture, the normals average out with distance). A ground may only be set once its trunks are here */
  addTrunks(gl: GL | null, trunks: Map<number, Trunk>): void {
    for (const [i, t] of trunks) {
      if (this.trunks.has(i)) continue;
      this.trunks.set(i, t);
      if (gl) this.tex.set(i, this.textures(gl, t));
    }
  }

  private textures(gl: GL, t: Trunk): { picture: WebGLTexture; relief: WebGLTexture } {
    return { picture: texture(gl, t.picture, 'clamp', 'clamp'), relief: texture(gl, t.relief, 'clamp', 'clamp') };
  }

  /**
   * Frees the textures of the trunks `g` doesn't stand, once it is all that is shown: a trunk is 10 MB or more on the
   * GPU, and each new text stands others. One that comes back is uploaded again from assets.ts' cache (a few ms).
   */
  dropTrunks(gl: GL | null, g: Ground): void {
    const keep = new Set(g.trees.map((t) => t.trunk));
    for (const [i, tex] of this.tex) {
      if (keep.has(i)) continue;
      gl?.deleteTexture(tex.picture);
      gl?.deleteTexture(tex.relief);
      this.tex.delete(i);
      this.trunks.delete(i);
    }
  }

  /**
   * The meshes, one after the other: each its picture at its size, mirrored or not, its foot standing in the floor
   * (treeAt). Above KNEE it leans by its tilt (a shear: the foot stays on the floor); below, each column bends toward
   * the floor under it, so the foot follows a slope instead of floating over one side of it.
   */
  build(g: Ground, gl: GL | null): void {
    const v = this.verts;
    this.count = g.trees.length;
    g.trees.forEach((t, n) => {
      const f = trunkFrame(t);
      const page = TREE_PAGES[t.trunk]!;
      const { foot: base, k } = treeAt(g, t);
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
        const bend = heightAt(g, x) - heightAt(g, t.x);
        TREE_ROWS.forEach((r, j) => {
          const above = (foot - r) * h;
          const y = base + above * up + bend * Math.min(1, Math.max(0, (r - KNEE) / (foot - KNEE)));
          // u, v in its page (the picture sits GAP texels in, the relief page has the same layout)
          v.set(
            [x + above * lean, y, (f.x + u * f.w) / page.w, (f.y + r * f.h) / page.h],
            (n * TREE_VERTS + i * TREE_ROWS.length + j) * TREE_STRIDE,
          );
        });
      }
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
      tr.use(ctx.common, { uSink: SINK, uMossGain: this.mossGain });
      gl.bindVertexArray(this.mesh);
    }
    const n = ctx.tree;
    const t = ctx.ground.trees[n]!;
    const tex = this.tex.get(t.trunk)!;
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
