// What grows out of the moss (undergrowth.ts). The plants at the `floor.back` anchor, before the floor, so its moss
// closes over their feet: the hill's, then the floor's clump by clump. The mushrooms at `floor.front`, after the
// floor: each stands down in the moss at a depth of its own, its foot cut away along a ragged line, so the floor's
// own moss shows in front of it (shaders/growth.frag). Per plant or mushroom a column of rows from its foot up, laid
// at rest on the CPU and bent by the one wind in growth.vert (wind.glsl swayAt). A plant's column is browned by the
// season as it is now, a summer plant gone in winter: built again only when the season or the ground changes it. A
// mushroom's is built every frame, at its moment in its life on its slice's clock. It reports how far the forest has
// fruited ('growth.fruit'): the director waits for the mushrooms before it moves on.
import { GROWTH } from '../assets';
import type { Assets, GrowthKey } from '../assets';
import { atlases, frames } from '../assets/manifest.json';
import { STRIP_H, STRIP_LIFT, STRIP_MOSS, heightAt, mossAt, ridgeAt } from '../ground';
import type { Ground } from '../ground';
import { PLANTS_MAX, SHROOMS_MAX, browned, fruited, lifeAt, summerShows } from '../undergrowth';
import type { GrowthFrame, Life, Shroom } from '../undergrowth';
import { MUSHROOMS, PLANTS, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import { PACK_DEPTH } from './snow';
import type { Anchor, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** rows per plant from its foot to its top (the wind bends it along them); floats per vertex: position at rest, uv,
 * the next picture's uv, how far toward it, height over the foot, atlas; light, browning, haze, alpha; where the moss
 * in front cuts it off (world y; far below for a plant); its sway (where it stands, its phase, its top's bend at full
 * sway, its height); its lean */
const ROWS = 6;
const STRIDE = 19;
const SIZES = [2, 2, 2, 1, 1, 1, 4, 1, 4, 1];
const SPRITES = PLANTS_MAX + SHROOMS_MAX;
/** a picture's page by its atlas: 0 the plants, 1 and 2 the mushrooms (growth.frag picks the texture by it) */
const PAGE = Object.fromEntries(GROWTH.map((k, i) => [k, i])) as Record<GrowthKey, number>;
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

/** one look, filled sprite by sprite (sprite() copies it into the vertices) */
const LOOK: RGBA = [0, 0, 0, 0];

function look(light: number, wither: number, haze: number, alpha: number): RGBA {
  LOOK[0] = light;
  LOOK[1] = wither;
  LOOK[2] = haze;
  LOOK[3] = alpha;
  return LOOK;
}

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
  /** the plants' floats at the buffer's start, what they were built for (the ground, its browning, summer's share)
   * and whether they are uploaded: the wind bends them in growth.vert, the season seldom changes them */
  private plantFloats = 0;
  private plantsFor: [Ground | null, number, number] = [null, NaN, NaN];
  private plantsUp = false;
  /** this frame's mushrooms where they stand, drawn from the highest foot to the lowest; array and entries reused
   * frame to frame */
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
    this.plantsUp = false;
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  /** nothing to build ahead: the mesh is the frame's (frame) */
  build(): void {}

  /**
   * The frame's mesh, placed on the slice's ground: the plants browned by the season now (built again only when that
   * or the ground changed), then the mushrooms at their moments in their lives. A few thousand floats.
   */
  frame(f: FrameCtx): void {
    const g = f.ground;
    const { age, gentle } = f.clock;
    const season = f.climate.season;
    const brown = browned(season);
    const summer = summerShows(season);
    const shrooms = partOf(g, MUSHROOMS);
    f.metrics.set('growth.fruit', gentle ? 1 : fruited(shrooms, age));
    const [was, wasBrown, wasSummer] = this.plantsFor;
    if (was !== g || wasBrown !== brown || wasSummer !== summer) {
      this.plantsFor = [g, brown, summer];
      this.plantsUp = false;
      let o = 0;
      for (const p of partOf(g, PLANTS)) {
        const alpha = p.summer ? summer : 1;
        if (alpha <= 0) continue;
        // its own sink from its phase: some stand deeper in the moss than others
        const foot = p.hill ? ridgeAt(g, p.x) - HILL_SINK : heightAt(g, p.x) - PLANT_SINK * (0.7 + 0.6 * (p.phase / 6.3));
        const wither = Math.min(1, p.turns * brown);
        const lk = p.hill ? look(HILL_LIGHT, wither, HILL_HAZE, alpha) : look(1, wither, 0, alpha);
        o = this.sprite(p.frame, p.frame, 0, p.x, foot, p.scale, p.flip, p.tilt, p.sway * WIND_BEND, p.phase, lk, NO_CUT, o);
      }
      this.plantFloats = o;
      this.plants = o / (ROWS * 2 * STRIDE);
    }
    let o = this.plantFloats;
    // where each stands this frame: its own depth down in the moss (ground.ts: where the strip's moss ends)
    const standing = this.standing;
    let n = 0;
    for (const m of shrooms) {
      const life = lifeAt(m, age, gentle);
      if (!life) continue;
      const top = heightAt(g, life.x);
      const rest = top - m.deep * STRIP_H * (STRIP_MOSS * mossAt(g, life.x) - STRIP_LIFT);
      const s = standing[n++];
      if (!s) standing.push({ life, m, top, rest });
      else {
        s.life = life;
        s.m = m;
        s.top = top;
        s.rest = rest;
      }
    }
    standing.length = n;
    // one further back in the moss stands higher and lies behind the ones in front: the lowest foot drawn last
    standing.sort((a, b) => b.rest - a.rest);
    for (const { life, m, top, rest } of standing) {
      const fr = frames[life.a];
      // the moss in front covering its foot; a rotting one sinks further in, fading as it goes
      const foot = rest - life.sink * fr.h * fr.s * m.scale;
      const cut = Math.min(rest + SHROOM_COVER, top - SOLID);
      const lk = look(1, 0, 0, 1 - life.sink * life.sink);
      o = this.sprite(life.a, life.b, life.k, life.x, foot, m.scale, m.flip, 0, SHROOM_BEND * WIND_BEND, m.seed % 7, lk, cut, o);
    }
    this.floats = o;
    this.count = o / (ROWS * 2 * STRIDE);
    this.uploaded = false;
  }

  /**
   * One plant or mushroom at offset o, at rest: its picture `a` (and `b`, the next of its life, k of the way to it,
   * the same size), its foot at (x, foot), times its library size, mirrored, leaning; cut off below `cut`. growth.vert
   * bends its top up to `reach` of its height sideways at full sway, rocking at its own `phase`. Both pictures are on
   * the same page (pack.py keeps a life's frames together). Returns the next offset.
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
    reach: number,
    phase: number,
    look: RGBA,
    cut: number,
    o: number,
  ): number {
    const v = this.verts;
    const fa = frames[a];
    const fb = frames[b];
    const A = atlases[fa.atlas as GrowthKey];
    const atlas = PAGE[fa.atlas as GrowthKey];
    const s = fa.s * scale;
    const top = fa.ay * s;
    const bottom = -(fa.h - fa.ay) * s;
    const left = flip ? fa.ax * s : -fa.ax * s;
    const right = flip ? -(fa.w - fa.ax) * s : (fa.w - fa.ax) * s;
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    for (let r = 0; r < ROWS; r++) {
      const q = r / (ROWS - 1);
      const ly = bottom + q * (top - bottom);
      const va = (fa.y + fa.h * (1 - q)) / A.h;
      const vb = (fb.y + fb.h * (1 - q)) / A.h;
      for (let c = 0; c < 2; c++) {
        const lx = c === 0 ? left : right;
        v[o++] = x + lx * cos - ly * sin;
        v[o++] = foot + lx * sin + ly * cos;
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
        v[o++] = x;
        v[o++] = phase;
        v[o++] = reach;
        v[o++] = top;
        v[o++] = tilt;
      }
    }
    return o;
  }

  /** the plants at floor.back, the mushrooms at floor.front; the frame's mesh uploaded at the first, the plants only
   * when they were built again */
  draw(at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    if (!this.count || !this.vbo || this.kind.tex.length < GROWTH.length) return;
    const [first, n] = at === 'floor.back' ? [0, this.plants] : [this.plants, this.count - this.plants];
    if (!n) return;
    if (!this.uploaded) {
      const from = this.plantsUp ? this.plantFloats : 0;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, from * 4, this.verts, from, this.floats - from);
      this.uploaded = this.plantsUp = true;
    }
    const [uPlants, uShrooms0, uShrooms1] = this.kind.tex as [WebGLTexture, WebGLTexture, WebGLTexture];
    // uDepth: the pack's, as layers/snow.ts draws it: the mushrooms stand down in it (growth.frag)
    ctx.p.growth.use(ctx.common, { uPlants, uShrooms0, uShrooms1, uGain: GAIN, uDrawn: DRAWN, uDepth: PACK_DEPTH * ctx.climate.pack });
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
