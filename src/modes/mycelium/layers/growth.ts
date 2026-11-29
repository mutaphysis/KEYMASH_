// What grows out of the moss (undergrowth.ts) at the `floor.back` anchor: before the floor, so its moss closes over
// their feet. The hill's plants, then the floor's clump by clump, then the mushrooms where the net has come up, all
// in one draw (shaders/growth.frag). Per plant or mushroom a column of rows from its foot up, rebuilt each frame on
// the CPU: bent by the one wind (wind.ts swayAt), browned by the season as it is now, a summer plant gone in winter,
// a mushroom at its moment in its life on its slice's clock. It reports how far the forest has fruited
// ('growth.fruit'): the director waits for the mushrooms before it moves on.
import { GROWTH } from '../assets';
import type { Assets, GrowthKey } from '../assets';
import { atlases, frames } from '../assets/manifest.json';
import { heightAt, ridgeAt } from '../ground';
import { PLANTS_MAX, SHROOMS_MAX, browned, fruited, lifeAt, summerShows } from '../undergrowth';
import type { GrowthFrame } from '../undergrowth';
import { swayAt } from '../wind';
import { MUSHROOMS, PLANTS, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** rows per plant from its foot to its top (the wind bends it along them); floats per vertex: position, uv, the next
 * picture's uv, how far toward it, height over the foot, atlas; light, browning, haze, alpha */
const ROWS = 6;
const STRIDE = 13;
const SPRITES = PLANTS_MAX + SHROOMS_MAX;
/** how far a plant's foot stands below the curve, into the moss (view units, give or take a third): its stems vanish
 * among the tufts instead of standing on top of them; a mushroom's less, it is short. On the hill, whose moss is
 * drawn before them, a plant's foot fades out instead (growth.frag) */
const PLANT_SINK = 20;
const SHROOM_SINK = 9;
const HILL_SINK = 12;
/** how far the wind bends a plant's top at full sway, for one that sways fully: a share of its height; a mushroom
 * bends this much less */
const WIND_BEND = 0.2;
const SHROOM_BEND = 0.2;
/** the hill's plants: in its light (layers/ridge.ts RIDGE_SHADE) and a little into the air, being further back */
const HILL_LIGHT = 0.82;
const HILL_HAZE = 0.14;
/** the library photographed its plants in a studio's light: toned down to the forest's */
const GAIN = 0.82;
/** the mushrooms are painted: less saturated and darker, so they sit among the photographs */
const DRAWN: [number, number] = [0.72, 0.86];
const WIRE: RGBA = [0.7, 1, 0.2, 0.9];

/** the atlases, shared by every slice (GROWTH order) */
export class GrowthKind implements LayerKind {
  readonly id = 'growth';
  readonly anchors: readonly Anchor[] = ['floor.back'];
  tex: WebGLTexture[] = [];

  setup(): void {}

  upload(gl: GL | null, a: Assets): void {
    if (gl) this.tex = GROWTH.map((k) => texture(gl, a[k], 'clamp', 'clamp'));
  }

  slice(): Layer {
    return new GrowthLayer(this);
  }
}

class GrowthLayer implements Layer {
  private verts = new Float32Array(SPRITES * ROWS * 2 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  /** sprites in the buffer this frame, and how many floats */
  private count = 0;
  private floats = 0;

  constructor(private kind: GrowthKind) {}

  setup(gl: GL): void {
    // per sprite ROWS rows of two vertices (left, right), foot first; a quad per row pair
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const idx: number[] = [];
    const lines: number[] = [];
    for (let i = 0; i < SPRITES; i++) {
      for (let r = 0; r < ROWS; r++) {
        const a = (i * ROWS + r) * 2;
        lines.push(a, a + 1);
        if (r + 1 === ROWS) continue;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
        lines.push(a, a + 2, a + 1, a + 3, a + 1, a + 2);
      }
    }
    this.mesh = vao(gl, this.vbo, [2, 2, 2, 1, 1, 1, 4], new Uint16Array(idx));
    this.wireVao = vao(gl, this.vbo, [2, 2, 2, 1, 1, 1, 4], new Uint16Array(lines));
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  /** nothing to build ahead: the mesh is the frame's (frame) */
  build(): void {}

  /**
   * The frame's mesh, placed on the slice's ground: the plants bent by the wind, browned by the season now, then the
   * mushrooms at their moments in their lives. A few thousand floats.
   */
  frame(f: FrameCtx): void {
    const g = f.ground;
    const { age, gentle } = f.clock;
    const season = f.climate.season;
    const brown = browned(season);
    const summer = summerShows(season);
    const shrooms = partOf(g, MUSHROOMS);
    f.metrics.set('growth.fruit', gentle ? 1 : fruited(shrooms, age));
    let o = 0;
    for (const p of partOf(g, PLANTS)) {
      const alpha = p.summer ? summer : 1;
      if (alpha <= 0) continue;
      // its own sink from its phase: some stand deeper in the moss than others
      const foot = p.hill ? ridgeAt(g, p.x) - HILL_SINK : heightAt(g, p.x) - PLANT_SINK * (0.7 + 0.6 * (p.phase / 6.3));
      const bend = p.sway * WIND_BEND * swayAt(f.climate, p.x, p.phase);
      const look: RGBA = p.hill
        ? [HILL_LIGHT, Math.min(1, p.turns * brown), HILL_HAZE, alpha]
        : [1, Math.min(1, p.turns * brown), 0, alpha];
      o = this.sprite(p.frame, p.frame, 0, p.x, foot, p.scale, p.flip, p.tilt, bend, 0, look, o);
    }
    for (const m of shrooms) {
      const life = lifeAt(m, age, gentle);
      if (!life) continue;
      const fr = frames[life.a];
      // a rotting one sinks back into the moss, fading as it goes
      const foot = heightAt(g, life.x) - SHROOM_SINK - life.sink * fr.h * fr.s * m.scale;
      const bend = SHROOM_BEND * WIND_BEND * swayAt(f.climate, life.x, m.seed % 7);
      const look: RGBA = [1, 0, 0, 1 - life.sink * life.sink];
      o = this.sprite(life.a, life.b, life.k, life.x, foot, m.scale, m.flip, 0, bend, 1, look, o);
    }
    this.floats = o;
    this.count = o / (ROWS * 2 * STRIDE);
  }

  /**
   * One plant or mushroom at offset o: its picture `a` (and `b`, the next of its life, k of the way to it, the same
   * size), its foot at (x, foot), times its library size, mirrored, leaning; its top bent `bend` of its height
   * sideways, more the higher up (and dipping a little, so it bends rather than stretches). Returns the next offset.
   */
  private sprite(
    a: GrowthFrame,
    b: GrowthFrame,
    k: number,
    x: number,
    foot: number,
    scale: number,
    flip: boolean,
    tilt: number,
    bend: number,
    atlas: number,
    look: RGBA,
    o: number,
  ): number {
    const v = this.verts;
    const fa = frames[a];
    const fb = frames[b];
    const A = atlases[fa.atlas as GrowthKey];
    const s = fa.s * scale;
    const top = fa.ay * s;
    const bottom = -(fa.h - fa.ay) * s;
    const sides = flip ? [fa.ax * s, -(fa.w - fa.ax) * s] : [-fa.ax * s, (fa.w - fa.ax) * s];
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    for (let r = 0; r < ROWS; r++) {
      const q = r / (ROWS - 1);
      const ly = bottom + q * (top - bottom);
      const h = Math.max(0, ly) / top;
      const dx = bend * top * h * h;
      const dy = -0.5 * bend * bend * top * h * h * h;
      const va = (fa.y + fa.h * (1 - q)) / A.h;
      const vb = (fb.y + fb.h * (1 - q)) / A.h;
      for (let c = 0; c < 2; c++) {
        const lx = sides[c]! + dx;
        const py = ly + dy;
        v[o++] = x + lx * cos - py * sin;
        v[o++] = foot + lx * sin + py * cos;
        v[o++] = (fa.x + (c === 0 ? 0 : fa.w)) / A.w;
        v[o++] = va;
        v[o++] = (fb.x + (c === 0 ? 0 : fb.w)) / A.w;
        v[o++] = vb;
        v[o++] = k;
        v[o++] = ly;
        v[o++] = atlas;
        v.set(look, o);
        o += 4;
      }
    }
    return o;
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    if (!this.count || !this.vbo || this.kind.tex.length < GROWTH.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, this.floats);
    ctx.p.growth.use(ctx.common, { uPlants: this.kind.tex[0]!, uShrooms: this.kind.tex[1]!, uGain: GAIN, uDrawn: DRAWN });
    gl.bindVertexArray(this.mesh);
    gl.drawElements(gl.TRIANGLES, this.count * (ROWS - 1) * 6, gl.UNSIGNED_SHORT, 0);
  }

  legend(): WireMaterial[] {
    return [{ name: 'growth.frag · plants, mushrooms', color: WIRE, tris: this.count * (ROWS - 1) * 2 }];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE, 0, this.count * (ROWS * 2 + (ROWS - 1) * 6));
  }
}
