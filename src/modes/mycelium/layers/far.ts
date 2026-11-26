// The far woods (far.ts) at the `far` anchor, in front of the sky: the forest's own trunk pictures in rows further
// back, each row panning slower by its depth, blurred and greyed by distance and fading into exactly the sky behind
// them (shaders/far.vert, far.frag). Per slice, like everything built from a ground, so they follow the slice's view.
// The trunks' textures are the trunks kind's (layers/trunks.ts), held here too: they stay as long as a slice's far
// woods stand them, and no far tree needs a download of its own.
import { frames } from '../assets/manifest.json';
import { TREE_PAGES } from '../assets';
import { FAR_MAX, FAR_ROWS } from '../far';
import type { FarTree } from '../far';
import type { Ground } from '../ground';
import { TREE_SCALE, TRUNKS } from '../trees';
import { FAR, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { vao, vertexBuffer } from '../gl';
import { freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import type { TrunkKind } from './trunks';

/** floats per vertex: pos xy (its row's units), uv in its page, across and down its picture, its row's depth, blur,
 * fog (far.vert) */
const STRIDE = 9;
const WIRE: RGBA = [0.6, 0.7, 1, 0.6];

/** the trunks' kind holds the textures the far woods use */
export class FarKind implements LayerKind {
  readonly id = 'far';
  readonly anchors: readonly Anchor[] = ['far'];
  constructor(private trunks: TrunkKind) {}
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new FarLayer(this.trunks);
  }
}

class FarLayer implements Layer {
  /** a quad per far tree, row by row from the back, each row's grouped by trunk; corners top left, top right, bottom
   * left, bottom right */
  private verts = new Float32Array(FAR_MAX * 4 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  /** a draw per trunk group: its trunk, first quad and quads */
  private draws: { trunk: number; first: number; count: number }[] = [];
  private count = 0;
  /** the far woods laid out (their identity: an edit's ground swaps them halfway, with the trees), and whether the
   * vertex buffer has them */
  private woods: readonly FarTree[] | null = null;
  private uploaded = false;
  /** the trunks they stand (TRUNKS indices), held in the trunks' kind */
  private stands = new Set<number>();

  constructor(private trunks: TrunkKind) {}

  setup(gl: GL): void {
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const idx = new Uint16Array(FAR_MAX * 6);
    const lines = new Uint16Array(FAR_MAX * 8);
    for (let i = 0; i < FAR_MAX; i++) {
      const a = i * 4;
      idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6);
      lines.set([a, a + 1, a + 1, a + 3, a + 3, a + 2, a + 2, a], i * 8);
    }
    this.mesh = vao(gl, this.vbo, [2, 2, 2, 3], idx);
    this.wireVao = vao(gl, this.vbo, [2, 2, 2, 3], lines);
    this.uploaded = false;
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
    for (const i of this.stands) this.trunks.release(gl, i);
    this.stands.clear();
  }

  /**
   * The quads of ground g's far woods, laid out once per forest (an edit's easing grounds share them until the swap):
   * each tree its trunk's picture at its size, mirrored or not, stretched taller, its foot about its row's floor. The
   * trunks it stands are held in their kind (the new ones first, so one standing in both forests stays).
   */
  build(g: Ground, gl: GL | null): void {
    const woods = partOf(g, FAR);
    if (woods !== this.woods) {
      this.woods = woods;
      this.uploaded = false;
      const want = new Set(woods.map((t) => t.trunk));
      for (const i of want) if (!this.stands.has(i)) this.trunks.hold(gl, i);
      for (const i of this.stands) if (!want.has(i)) this.trunks.release(gl, i);
      this.stands = want;
      this.layOut(woods);
    }
    if (!gl || !this.vbo || this.uploaded) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, this.count * 4 * STRIDE);
    this.uploaded = true;
  }

  /** the quads, row by row from the back, each row's trees grouped by trunk: a draw per group (they overlap little,
   * and all are soft) */
  private layOut(woods: readonly FarTree[]): void {
    const v = this.verts;
    const draws: typeof this.draws = [];
    let n = 0;
    const byRow = FAR_ROWS.map((_, r) => woods.filter((t) => t.row === r).sort((a, b) => a.trunk - b.trunk));
    for (const row of byRow) {
      for (const t of row) {
        const look = FAR_ROWS[t.row]!;
        const f = frames[TRUNKS[t.trunk]!];
        const page = TREE_PAGES[t.trunk]!;
        const k = TREE_SCALE * t.scale;
        const w = f.w * f.s * k;
        const h = f.h * f.s * k * t.stretch;
        const foot = f.ay / f.h;
        // the anchor's share of the width, from the left as drawn
        const ax = t.flip ? 1 - f.ax / f.w : f.ax / f.w;
        for (let corner = 0; corner < 4; corner++) {
          const s = corner & 1;
          const r = corner >> 1;
          const u = t.flip ? 1 - s : s;
          v.set(
            [
              t.x + (s - ax) * w,
              t.foot + (foot - r) * h,
              (f.x + u * f.w) / page.w,
              (f.y + r * f.h) / page.h,
              s,
              r / foot,
              look.depth,
              look.blur,
              look.fog,
            ],
            (n * 4 + corner) * STRIDE,
          );
        }
        const last = draws[draws.length - 1];
        if (last?.trunk === t.trunk && last.first + last.count === n) last.count++;
        else draws.push({ trunk: t.trunk, first: n, count: 1 });
        n++;
      }
    }
    this.draws = draws;
    this.count = n;
  }

  /** premultiplied over the sky, row by row from the back, a draw per trunk group, fading into the sky's texels */
  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p.far;
    p.use(ctx.common);
    gl.bindVertexArray(this.mesh);
    for (const d of this.draws) {
      p.set({ uTree: this.trunks.textures(d.trunk).picture });
      gl.drawElements(gl.TRIANGLES, d.count * 6, gl.UNSIGNED_SHORT, d.first * 12);
    }
  }

  legend(): WireMaterial[] {
    return [{ name: 'far.frag · far woods', color: WIRE, tris: this.count * 2 }];
  }

  /** each far tree's quad where it shows (far.vert places it by its row's depth) */
  wire(ctx: DrawCtx): void {
    const gl = ctx.gl;
    ctx.p.wireFar.use(ctx.common, { uColor: WIRE });
    gl.bindVertexArray(this.wireVao);
    gl.drawElements(gl.LINES, this.count * 8, gl.UNSIGNED_SHORT, 0);
  }
}
