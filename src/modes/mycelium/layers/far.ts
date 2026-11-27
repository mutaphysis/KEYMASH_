// The far woods (far.ts) at the `far` anchor, in front of the sky: the forest's own trunk pictures in rows further
// back, each row a forest still to come on its own floor, panning slower by its depth, blurred and greyed by distance
// and fading into exactly the sky behind them (shaders/far.glsl). Row by row from the back: its trunks, then its
// floor, whose ragged top hides their feet, so no tree floats and every row covers the ones behind it, as depth
// would. Each tree stands as it will in its forest (layers/trunks.ts treeAt: its foot TREE_SINK under its floor, its
// picture at its size, leaning), so the row that comes to depth 1 is that forest. Per slice, like everything built
// from a ground; the director changes them on its way (render.ts: a row sunk in mist, an edit's forest in front, the
// woods taken over by the next slice). The trunks' textures are the trunks kind's (layers/trunks.ts), held here too:
// they stay as long as a slice's far woods stand them, and no far tree needs a download of its own.
import { TREE_PAGES } from '../assets';
import { FAR_MAX, FAR_ROWS, farBox, farFloorAt, farReach } from '../far';
import type { FarRow, FarWoods } from '../far';
import { TREE_SINK, WORLD } from '../ground';
import type { Ground } from '../ground';
import { FAR, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { vao, vertexBuffer } from '../gl';
import { freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import type { TrunkKind } from './trunks';

/** floats per tree vertex: pos xy (its row's units), uv in its page, its floor's line under it and down its picture,
 * its row's depth (far.vert: how blurred and fogged follows from it) */
const STRIDE = 7;
/** at most this many rows: the far woods', and on the journey's way the one that came to stand where the forest is */
const ROWS = FAR_ROWS.length + 1;
/** each row's floor: this many columns across all the row can show (a column every 60–310 row units: a mound of the
 * floor still shows near), three vertices each (farfloor.vert); floats per vertex: across, the line there, which of
 * the three, its row's depth, the depth of the row in front, the lowest its line comes */
const FLOOR_COLS = 256;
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

/** ground g's forest as a far row: its own trees on its own terrain (an edit's forest, taking the front row) */
export function forestRow(g: Ground): FarRow {
  const { waves, bumps, bands, drift, moss, ridge } = g;
  return { depth: 0, terrain: { waves, bumps, bands, drift, moss, ridge }, trees: g.trees };
}

export class FarLayer implements Layer {
  /** a quad per far tree, row by row from the back, each row's grouped by trunk; corners top left, top right, bottom
   * left, bottom right */
  private verts = new Float32Array(FAR_MAX * 4 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  /** each row's floor, row by row from the back */
  private floorVerts = new Float32Array(ROWS * FLOOR_VERTS * FLOOR_STRIDE);
  private floorVbo: WebGLBuffer | null = null;
  private floorMesh: WebGLVertexArrayObject | null = null;
  private floorWire: WebGLVertexArrayObject | null = null;
  /** per row a draw per trunk group: its trunk, first quad and quads */
  private draws: { trunk: number; first: number; count: number }[][] = [];
  private count = 0;
  /** the far woods laid out, and whether the vertex buffers have them */
  woods: FarWoods | null = null;
  private uploaded = false;
  /** the trunks they stand (TRUNKS indices), held in the trunks' kind */
  private stands = new Set<number>();
  /** how far a row has sunk into the mist (0 … 1), by its depth: the director's (render.ts mist) */
  readonly mist = new Map<number, number>();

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
    this.mesh = vao(gl, this.vbo, [2, 2, 2, 1], idx);
    this.wireVao = vao(gl, this.vbo, [2, 2, 2, 1], lines);
    // a row's floor: per column its vertex over the line, on it and at its foot; a quad per band and column
    this.floorVbo = vertexBuffer(gl, this.floorVerts.byteLength);
    const fidx = new Uint16Array(ROWS * FLOOR_IDX);
    const flines = new Uint16Array(ROWS * FLOOR_LINES);
    for (let r = 0; r < ROWS; r++) {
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
   * The meshes of ground g's far woods (or of the woods the director has set since: set), laid out once: each tree
   * its trunk's picture at its size, mirrored or not, stretched taller, its foot under its row's floor; each floor
   * along its line.
   */
  build(g: Ground, gl: GL | null): void {
    if (!this.woods) this.set(partOf(g, FAR), gl);
    else this.upload(gl);
  }

  /** these woods from now on. The trunks they stand are held in their kind (the new ones first, so one standing in
   * both stays) */
  set(woods: FarWoods, gl: GL | null): void {
    this.woods = woods;
    this.uploaded = false;
    const want = new Set(woods.rows.flatMap((r) => r.trees.map((t) => t.trunk)));
    for (const i of want) if (!this.stands.has(i)) this.trunks.hold(gl, i);
    for (const i of this.stands) if (!want.has(i)) this.trunks.release(gl, i);
    this.stands = want;
    for (const d of this.mist.keys()) if (!woods.rows.some((r) => r.depth === d)) this.mist.delete(d);
    this.layOut(woods);
    this.upload(gl);
  }

  private upload(gl: GL | null): void {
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
    const rows = woods.rows.slice(-ROWS);
    // each floor's line across all its row can show; the row in front covers it down to its lowest top
    const lines = rows.map((row) => {
      const reach = farReach(row.depth);
      const x0 = WORLD.x0 - reach;
      const x1 = WORLD.x1 + reach;
      return Array.from({ length: FLOOR_COLS + 1 }, (_, c) => {
        const x = x0 + ((x1 - x0) * c) / FLOOR_COLS;
        return [x, farFloorAt(row, x)] as const;
      });
    });
    this.draws = rows.map((row, r) => {
      const draws: { trunk: number; first: number; count: number }[] = [];
      const d = row.depth;
      const trees = row.trees.slice(0, FAR_MAX - n).sort((a, b) => a.trunk - b.trunk);
      for (const t of trees) {
        const { left, right, height: h, frame: f } = farBox(t);
        const page = TREE_PAGES[t.trunk]!;
        const ground = farFloorAt(row, t.x);
        const base = ground - TREE_SINK;
        const foot = f.ay / f.h;
        const lean = Math.sin(t.tilt);
        const up = Math.cos(t.tilt);
        for (let corner = 0; corner < 4; corner++) {
          const s = corner & 1;
          const k = corner >> 1;
          const u = t.flip ? 1 - s : s;
          // leaning as the forest's trees do (layers/trunks.ts): a shear, its foot staying where it stands
          const above = (foot - k) * h;
          v.set(
            [
              left + s * (right - left) + above * lean,
              base + above * up,
              (f.x + u * f.w) / page.w,
              (f.y + k * f.h) / page.h,
              ground,
              k / foot,
              d,
            ],
            (n * 4 + corner) * STRIDE,
          );
        }
        const last = draws[draws.length - 1];
        if (last?.trunk === t.trunk && last.first + last.count === n) last.count++;
        else draws.push({ trunk: t.trunk, first: n, count: 1 });
        n++;
      }
      const next = rows[r + 1];
      const front = next?.depth ?? 0;
      const low = next ? Math.min(...lines[r + 1]!.map(([, y]) => y)) : 0;
      lines[r]!.forEach(([x, line], c) => {
        for (let k = 0; k < 3; k++) this.floorVerts.set([x, line, k, d, front, low], (r * FLOOR_VERTS + c * 3 + k) * FLOOR_STRIDE);
      });
      return draws;
    });
    this.count = n;
  }

  /** premultiplied over the sky, row by row from the back: its trunks, a draw per trunk group, then its floor in
   * front of their feet; all fading into the sky's texels, and into its mist */
  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p.far;
    const fl = ctx.p.farFloor;
    const rows = this.woods?.rows.slice(-ROWS) ?? [];
    this.draws.forEach((draws, r) => {
      const uMist = this.mist.get(rows[r]!.depth) ?? 0;
      if (uMist >= 1) return;
      p.use(ctx.common, { uMist });
      gl.bindVertexArray(this.mesh);
      for (const d of draws) {
        p.set({ uTree: this.trunks.textures(d.trunk).picture });
        gl.drawElements(gl.TRIANGLES, d.count * 6, gl.UNSIGNED_SHORT, d.first * 12);
      }
      fl.use(ctx.common, { uMist });
      gl.bindVertexArray(this.floorMesh);
      gl.drawElements(gl.TRIANGLES, FLOOR_IDX, gl.UNSIGNED_SHORT, r * FLOOR_IDX * 2);
    });
  }

  legend(): WireMaterial[] {
    return [
      { name: 'far.frag · far woods', color: WIRE, tris: this.count * 2 },
      { name: 'farfloor.frag · far floors', color: WIRE_FLOOR, tris: (this.draws.length * FLOOR_IDX) / 3 },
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
    gl.drawElements(gl.LINES, this.draws.length * FLOOR_LINES, gl.UNSIGNED_SHORT, 0);
  }
}
