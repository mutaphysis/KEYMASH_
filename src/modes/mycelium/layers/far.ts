// The far woods (far.ts) at the `far` anchor, in front of the sky: the forest's own trunk pictures in rows further
// back, each row on a floor of its own and panning slower by its depth, blurred and greyed by distance and fading into
// exactly the sky behind them (shaders/far.glsl). Row by row from the back: its trunks, then its floor, whose ragged
// top hides their feet, so no tree floats and every row covers the ones behind it, as depth would. Per slice, like
// everything built from a ground, so they follow the slice's view. The trunks' textures are the trunks kind's
// (layers/trunks.ts), held here too: they stay as long as a slice's far woods stand them, and no far tree needs a
// download of its own.
import { TREE_PAGES } from '../assets';
import { FAR_MAX, FAR_REACH, FAR_ROWS, farBox, farFloorAt } from '../far';
import type { FarWoods } from '../far';
import { WORLD } from '../ground';
import type { Ground } from '../ground';
import { FAR, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { vao, vertexBuffer } from '../gl';
import { freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import type { TrunkKind } from './trunks';

/** floats per tree vertex: pos xy (its row's units), uv in its page, its floor's line under it and down its picture,
 * its row's depth, blur, fog (far.vert) */
const STRIDE = 9;
/** each row's floor: this many columns across all the row can show (a column every 30–150 view units on screen:
 * its line swells over thousands of row units), three vertices each (farfloor.vert); floats per vertex: across, the
 * line there, which of the three, its row's depth, the depth of the row in front, its fog */
const FLOOR_COLS = 96;
const FLOOR_VERTS = (FLOOR_COLS + 1) * 3;
const FLOOR_STRIDE = 6;
/** indices per row's floor (two bands of quads), and per row's floor edges for the wireframe */
const FLOOR_IDX = FLOOR_COLS * 12;
const FLOOR_LINES = FLOOR_COLS * 10 + 4;
const WIRE: RGBA = [0.6, 0.7, 1, 0.6];
const WIRE_FLOOR: RGBA = [0.45, 0.55, 0.85, 0.6];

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
  /** each row's floor, row by row from the back */
  private floorVerts = new Float32Array(FAR_ROWS.length * FLOOR_VERTS * FLOOR_STRIDE);
  private floorVbo: WebGLBuffer | null = null;
  private floorMesh: WebGLVertexArrayObject | null = null;
  private floorWire: WebGLVertexArrayObject | null = null;
  /** per row a draw per trunk group: its trunk, first quad and quads */
  private draws: { trunk: number; first: number; count: number }[][] = FAR_ROWS.map(() => []);
  private count = 0;
  /** the far woods laid out (their identity: an edit's ground swaps them halfway, with the trees), and whether the
   * vertex buffers have them */
  private woods: FarWoods | null = null;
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
    // a row's floor: per column its vertex over the line, on it and at its foot; a quad per band and column
    this.floorVbo = vertexBuffer(gl, this.floorVerts.byteLength);
    const fidx = new Uint16Array(FAR_ROWS.length * FLOOR_IDX);
    const flines = new Uint16Array(FAR_ROWS.length * FLOOR_LINES);
    for (let r = 0; r < FAR_ROWS.length; r++) {
      const base = r * FLOOR_VERTS;
      let n = r * FLOOR_IDX;
      let m = r * FLOOR_LINES;
      for (let c = 0; c < FLOOR_COLS; c++) {
        const a = base + c * 3;
        const b = a + 3;
        for (const k of [0, 1]) {
          fidx.set([a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1], n);
          n += 6;
        }
        flines.set([a, b, a + 1, b + 1, a + 2, b + 2, a, a + 1, a + 1, a + 2], m);
        m += 10;
      }
      const last = base + FLOOR_COLS * 3;
      flines.set([last, last + 1, last + 1, last + 2], m);
    }
    this.floorMesh = vao(gl, this.floorVbo, [1, 1, 1, 3], fidx);
    this.floorWire = vao(gl, this.floorVbo, [1, 1, 1, 3], flines);
    this.uploaded = false;
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
    freeMesh(gl, this.floorVbo, this.floorMesh, this.floorWire);
    for (const i of this.stands) this.trunks.release(gl, i);
    this.stands.clear();
  }

  /**
   * The meshes of ground g's far woods, laid out once per forest (an edit's easing grounds share them until the swap):
   * each tree its trunk's picture at its size, mirrored or not, stretched taller, its foot under its row's floor; each
   * floor along its line. The trunks it stands are held in their kind (the new ones first, so one standing in both
   * forests stays).
   */
  build(g: Ground, gl: GL | null): void {
    const woods = partOf(g, FAR);
    if (woods !== this.woods) {
      this.woods = woods;
      this.uploaded = false;
      const want = new Set(woods.trees.map((t) => t.trunk));
      for (const i of want) if (!this.stands.has(i)) this.trunks.hold(gl, i);
      for (const i of this.stands) if (!want.has(i)) this.trunks.release(gl, i);
      this.stands = want;
      this.layOut(woods);
    }
    if (!gl || !this.vbo || !this.floorVbo || this.uploaded) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, this.count * 4 * STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.floorVerts);
    this.uploaded = true;
  }

  /** the quads, row by row from the back, each row's trees grouped by trunk: a draw per group (they overlap little);
   * then the floors */
  private layOut(woods: FarWoods): void {
    const v = this.verts;
    let n = 0;
    this.draws = FAR_ROWS.map((look, r) => {
      const draws: { trunk: number; first: number; count: number }[] = [];
      const floor = woods.floors[r]!;
      const row = woods.trees.filter((t) => t.row === r).sort((a, b) => a.trunk - b.trunk);
      for (const t of row) {
        const { left, right, height: h, frame: f } = farBox(t);
        const page = TREE_PAGES[t.trunk]!;
        const ground = farFloorAt(floor, t.x);
        const foot = f.ay / f.h;
        for (let corner = 0; corner < 4; corner++) {
          const s = corner & 1;
          const k = corner >> 1;
          const u = t.flip ? 1 - s : s;
          v.set(
            [
              left + s * (right - left),
              t.foot + (foot - k) * h,
              (f.x + u * f.w) / page.w,
              (f.y + k * f.h) / page.h,
              ground,
              k / foot,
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
      // its floor, across all the row can show, as its trees
      const d = look.depth;
      const x0 = WORLD.x0 - FAR_REACH * d;
      const x1 = WORLD.x1 + FAR_REACH * d;
      const front = FAR_ROWS[r + 1]?.depth ?? 0;
      for (let c = 0; c <= FLOOR_COLS; c++) {
        const x = x0 + ((x1 - x0) * c) / FLOOR_COLS;
        const line = farFloorAt(floor, x);
        for (let k = 0; k < 3; k++) {
          this.floorVerts.set([x, line, k, d, front, look.fog], (r * FLOOR_VERTS + c * 3 + k) * FLOOR_STRIDE);
        }
      }
      return draws;
    });
    this.count = n;
  }

  /** premultiplied over the sky, row by row from the back: its trunks, a draw per trunk group, then its floor in
   * front of their feet; all fading into the sky's texels */
  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p.far;
    const fl = ctx.p.farFloor;
    this.draws.forEach((draws, r) => {
      p.use(ctx.common);
      gl.bindVertexArray(this.mesh);
      for (const d of draws) {
        p.set({ uTree: this.trunks.textures(d.trunk).picture });
        gl.drawElements(gl.TRIANGLES, d.count * 6, gl.UNSIGNED_SHORT, d.first * 12);
      }
      fl.use(ctx.common);
      gl.bindVertexArray(this.floorMesh);
      gl.drawElements(gl.TRIANGLES, FLOOR_IDX, gl.UNSIGNED_SHORT, r * FLOOR_IDX * 2);
    });
  }

  legend(): WireMaterial[] {
    return [
      { name: 'far.frag · far woods', color: WIRE, tris: this.count * 2 },
      { name: 'farfloor.frag · far floors', color: WIRE_FLOOR, tris: (FAR_ROWS.length * FLOOR_IDX) / 3 },
    ];
  }

  /** each far tree's quad and each floor's mesh where they show (placed by their row's depth) */
  wire(ctx: DrawCtx): void {
    const gl = ctx.gl;
    ctx.p.wireFar.use(ctx.common, { uColor: WIRE });
    gl.bindVertexArray(this.wireVao);
    gl.drawElements(gl.LINES, this.count * 8, gl.UNSIGNED_SHORT, 0);
    ctx.p.wireFarFloor.use(ctx.common, { uColor: WIRE_FLOOR });
    gl.bindVertexArray(this.floorWire);
    gl.drawElements(gl.LINES, FAR_ROWS.length * FLOOR_LINES, gl.UNSIGNED_SHORT, 0);
  }
}
