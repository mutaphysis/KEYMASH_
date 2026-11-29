// What grows out of the moss (undergrowth.ts). The plants at the `floor.back` anchor, before the floor, so its moss
// closes over their feet: the hill's, then the floor's clump by clump. The mushrooms at `floor.front`, after the
// floor: each stands down in the moss at a depth of its own, its foot cut away along a ragged line, so the floor's
// own moss shows in front of it (shaders/growth.frag). Per plant or mushroom a column of rows from its foot up,
// rebuilt each frame on the CPU: bent by the one wind (wind.ts swayAt), browned by the season as it is now, a summer
// plant gone in winter, a mushroom at its moment in its life on its slice's clock. It reports how far the forest has
// fruited ('growth.fruit'): the director waits for the mushrooms before it moves on.
import { GROWTH } from '../assets';
import type { Assets, GrowthKey } from '../assets';
import { atlases, frames } from '../assets/manifest.json';
import { STRIP_H, STRIP_LIFT, STRIP_MOSS, heightAt, mossAt, ridgeAt } from '../ground';
import { PLANTS_MAX, SHROOMS_MAX, browned, fruited, lifeAt, summerShows } from '../undergrowth';
import type { GrowthFrame, Life, Shroom } from '../undergrowth';
import { swayAt } from '../wind';
import { MUSHROOMS, PLANTS, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** rows per plant from its foot to its top (the wind bends it along them); floats per vertex: position, uv, the next
 * picture's uv, how far toward it, height over the foot, atlas; light, browning, haze, alpha; where the moss in front
 * cuts it off (world y; far below for a plant) */
const ROWS = 6;
const STRIDE = 14;
const SIZES = [2, 2, 2, 1, 1, 1, 4, 1];
const SPRITES = PLANTS_MAX + SHROOMS_MAX;
/** how far a plant's foot stands below the curve, into the moss (view units, give or take a third): its stems vanish
 * among the tufts instead of standing on top of them. On the hill, whose moss is drawn before them, a plant's foot
 * fades out instead (growth.frag) */
const PLANT_SINK = 20;
const HILL_SINK = 12;
/** the moss in front of a mushroom covers its foot this far up (view units), along a ragged line (growth.frag), and
 * never higher than this under the floor's curve, where the strip's moss is solid */
const SHROOM_COVER = 12;
const SOLID = 4;
/** how far the wind bends a plant's top at full sway, for one that sways fully: a share of its height; a mushroom
 * bends this much less */
const WIND_BEND = 0.2;
const SHROOM_BEND = 0.2;
/** the hill's plants: in its light (layers/ridge.ts RIDGE_SHADE) and a little into the air, being further back */
const HILL_LIGHT = 0.82;
const HILL_HAZE = 0.14;
/** the library photographed its plants in a studio's light: toned down to the forest's */
const GAIN = 0.82;
/** the mushrooms are painted, an illustration over the photographs: they keep their colour (a touch more saturated)
 * and their brightness */
const DRAWN: [number, number] = [1.08, 1];
const NO_CUT = -1e5;
const WIRE: RGBA = [0.7, 1, 0.2, 0.9];

/** the atlases, shared by every slice (GROWTH order) */
export class GrowthKind implements LayerKind {
  readonly id = 'growth';
  readonly anchors: readonly Anchor[] = ['floor.back', 'floor.front'];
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
  /** sprites in the buffer this frame (the plants first), how many floats, whether this frame's are uploaded */
  private plants = 0;
  private count = 0;
  private floats = 0;
  private uploaded = false;
  /** this frame's mushrooms where they stand, reused frame to frame: drawn from the highest foot to the lowest */
  private standing: { life: Life; m: Shroom; top: number; rest: number }[] = [];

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
    this.mesh = vao(gl, this.vbo, SIZES, new Uint16Array(idx));
    this.wireVao = vao(gl, this.vbo, SIZES, new Uint16Array(lines));
    this.uploaded = false;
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
      const wither = Math.min(1, p.turns * brown);
      const look: RGBA = p.hill ? [HILL_LIGHT, wither, HILL_HAZE, alpha] : [1, wither, 0, alpha];
      o = this.sprite(p.frame, p.frame, 0, p.x, foot, p.scale, p.flip, p.tilt, bend, 0, look, NO_CUT, o);
    }
    this.plants = o / (ROWS * 2 * STRIDE);
    // where each stands this frame: its own depth down in the moss (ground.ts: where the strip's moss ends)
    const standing = this.standing;
    standing.length = 0;
    for (const m of shrooms) {
      const life = lifeAt(m, age, gentle);
      if (!life) continue;
      const top = heightAt(g, life.x);
      standing.push({ life, m, top, rest: top - m.deep * STRIP_H * (STRIP_MOSS * mossAt(g, life.x) - STRIP_LIFT) });
    }
    // one further back in the moss stands higher and lies behind the ones in front: the lowest foot drawn last
    standing.sort((a, b) => b.rest - a.rest);
    for (const { life, m, top, rest } of standing) {
      const fr = frames[life.a];
      // the moss in front covering its foot; a rotting one sinks further in, fading as it goes
      const foot = rest - life.sink * fr.h * fr.s * m.scale;
      const cut = Math.min(rest + SHROOM_COVER, top - SOLID);
      const bend = SHROOM_BEND * WIND_BEND * swayAt(f.climate, life.x, m.seed % 7);
      const look: RGBA = [1, 0, 0, 1 - life.sink * life.sink];
      o = this.sprite(life.a, life.b, life.k, life.x, foot, m.scale, m.flip, 0, bend, 1, look, cut, o);
    }
    this.floats = o;
    this.count = o / (ROWS * 2 * STRIDE);
    this.uploaded = false;
  }

  /**
   * One plant or mushroom at offset o: its picture `a` (and `b`, the next of its life, k of the way to it, the same
   * size), its foot at (x, foot), times its library size, mirrored, leaning; its top bent `bend` of its height
   * sideways, more the higher up (and dipping a little, so it bends rather than stretches); cut off below `cut`.
   * Returns the next offset.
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
    cut: number,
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
        v[o++] = cut;
      }
    }
    return o;
  }

  /** the plants at floor.back, the mushrooms at floor.front; the frame's mesh uploaded at the first */
  draw(at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    if (!this.count || !this.vbo || this.kind.tex.length < GROWTH.length) return;
    const [first, n] = at === 'floor.back' ? [0, this.plants] : [this.plants, this.count - this.plants];
    if (!n) return;
    if (!this.uploaded) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, this.floats);
      this.uploaded = true;
    }
    ctx.p.growth.use(ctx.common, { uPlants: this.kind.tex[0]!, uShrooms: this.kind.tex[1]!, uGain: GAIN, uDrawn: DRAWN });
    gl.bindVertexArray(this.mesh);
    const per = (ROWS - 1) * 6;
    gl.drawElements(gl.TRIANGLES, n * per, gl.UNSIGNED_SHORT, first * per * 2);
  }

  legend(): WireMaterial[] {
    return [{ name: 'growth.frag · plants, mushrooms', color: WIRE, tris: this.count * (ROWS - 1) * 2 }];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE, 0, this.count * (ROWS * 2 + (ROWS - 1) * 6));
  }
}
