// Falling leaves (fall.ts): one instance each, refilled from the simulation when it moves,
// its quad built in fall.vert and drawn with fall.frag (lit as the crowns' leaves). Those behind the trunks at air.back
// (behind every tree and canopy piece), the rest at air.front, in front of everything: a near one may pass before the
// canopy too. They let go of the lower canopy pieces' undersides (slice.ts placePieces), in their tree's kind and its
// season now (crown.ts treeSeason), on the climate's wind and rain. Leaves with no forest under them (fallfar.frag)
// fall at `far`, over the far rows, the slice's background, and nearer through a journey (journey()), so they fall on
// from one forest into the next. With reduced motion they only lie on the floor.
import { atlases, frames } from '../assets/manifest.json';
import { ATLASES } from '../assets';
import type { Assets } from '../assets';
import { treeSeason } from '../crown';
import { smooth } from '../ease';
import { FALL_FRAMES, FALL_MAX, Fall, fallShare, showsOf } from '../fall';
import type { FallAir, FallState, Leaf, Spawn } from '../fall';
import { heightAt } from '../ground';
import type { Ground } from '../ground';
import type { GL, Values } from '../../../engine/gl';
import { pointAt, vao, vertexBuffer } from '../gl';
import { freeMesh } from '../layer';
import type { Anchor, Clock, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { placePieces } from '../slice';
import { LEAVES } from '../trees';
import type { BuriedKind } from './buried';

/** floats per leaf (an instance): its middle, its half width and half height turned, its sprite's corners in the
 * atlas, kind, season, alpha, side, haze, sink, brightness, blur, how far it has settled into lying */
const STRIDE = 19;
const SIZES = [2, 4, 4, 4, 4, 1];
/** a quad's corners as fall.vert numbers them (0 top left, 1 top right, 2 bottom left, 3 bottom right): two triangles,
 * and for the wireframe its edges and a diagonal */
const TRIS = new Uint16Array([0, 2, 1, 1, 2, 3]);
const LINES = new Uint16Array([0, 1, 1, 3, 3, 2, 2, 0, 1, 2]);
/** falling leaves at this share of their library size: the crowns' leaves are LEAF_SCALE, these are nearer the eye */
const FALL_SCALE = 1.05;
/** a near leaf, big in front of the eye, is this blurred (a mip bias) */
const NEAR_BLUR = 2.2;
/** leaves let go of the pieces from this layer of a crown on (crown.ts: the lower ones, which show; the higher ones
 * hang behind them) */
const SHEDDING = 2;
/** milliseconds a frame a new forest's leaf prewarm (Fall.warm) may take while the forest is unseen: an autumn storm's
 * 90 ms (M4) spread over a third of a second, a phone's over a second or two, both well before the handover */
const WARM_MS = 4;
/** the sprites falling leaves are drawn with (fall.ts: Leaf.kind, frame): per kind its leaf and its dry one (the same
 * if it has none), then the maple's seed */
const SPRITES: (keyof typeof frames)[][] = [
  ...LEAVES.map((k): (keyof typeof frames)[] => [FALL_FRAMES[k][0], FALL_FRAMES[k][FALL_FRAMES[k].length - 1]!]),
  [FALL_FRAMES.seed, FALL_FRAMES.seed],
];
const ATLAS = atlases['ground-0'];
/** the ground atlas among the buried things' textures */
const GROUND_ATLAS = ATLASES.indexOf('ground-0');
const WIRE: RGBA = [1, 0.55, 0.1, 0.95];

/** a sprite's mean brightness (straight colour, 0 … 1), each texel weighed by its coverage, so its clear edges don't
 * count: what fall.frag maps onto a season's middle colour */
function spriteLuma(b: ImageBitmap, f: { x: number; y: number; w: number; h: number }): number {
  const c = new OffscreenCanvas(f.w, f.h);
  const g = c.getContext('2d')!;
  g.drawImage(b, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  const px = g.getImageData(0, 0, f.w, f.h).data;
  let l = 0;
  let a = 0;
  for (let i = 0; i < px.length; i += 4) {
    const w = px[i + 3]! / 255;
    l += w * (0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!);
    a += w * 255;
  }
  return a > 0 ? l / a : 0.4;
}

/** the sprites' brightness, shared by every slice; the ground atlas is the buried things' (one texture) */
export class FallKind implements LayerKind {
  readonly id = 'fall';
  readonly anchors: readonly Anchor[] = ['far', 'air.back', 'air.front'];
  /** per sprite of SPRITES its mean brightness */
  luma = SPRITES.map((s) => s.map(() => 0.4));
  /** the leaves with no forest under them (fallfar.frag): per kind its leaf in the atlas (uv x, y, width, height), and
   * its half width and height as a near leaf's, its mean brightness, its texels high */
  readonly sprites = new Float32Array(LEAVES.length * 4);
  readonly looks = new Float32Array(LEAVES.length * 4);

  constructor(readonly buried: BuriedKind) {}

  setup(): void {}

  upload(_gl: GL | null, a: Assets): void {
    this.luma = SPRITES.map((s) => s.map((id) => spriteLuma(a['ground-0'], frames[id])));
    LEAVES.forEach((_, k) => {
      const f = frames[SPRITES[k]![0]!];
      const s = f.s * FALL_SCALE;
      this.sprites.set([f.x / ATLAS.w, f.y / ATLAS.h, f.w / ATLAS.w, f.h / ATLAS.h], k * 4);
      this.looks.set([(f.w / 2) * s, (f.h / 2) * s, this.luma[k]![0]!, f.h], k * 4);
    });
  }

  /** what fallfar.frag reads of the climate: how many fall, each kind's season (its lag, no tree's own pace); they
   * fall on the slice's clock, as the near ones do, and swing on the wind's (uWindTime) */
  air(c: FallAir, clock: Clock): Values | null {
    const share = clock.gentle ? 0 : fallShare(c);
    if (share <= 0) return null;
    return {
      uAtlas: this.buried.atlasTex[GROUND_ATLAS]!,
      uSprites: this.sprites,
      uLook: this.looks,
      uSeasons: LEAVES.map((_, k) => treeSeason(c.season, { leaves: k, pace: 0 })),
      uFallShare: share,
      uTime: clock.time,
    };
  }

  slice(): Layer {
    return new FallLayer(this);
  }
}

class FallLayer implements Layer {
  private fall = new Fall();
  private ground: Ground | null = null;
  private spawns: Spawn[] = [];
  /** a new forest: the fall starts over (on the first frame, which knows the climate) */
  private fresh = false;
  /** a leaf each, those behind the trunks first; how many of each; whether the buffer is behind */
  private verts = new Float32Array(FALL_MAX * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  private back = 0;
  private front = 0;
  private dirty = false;
  /** the far leaves' full-screen triangle, while drawn (the legend) */
  private far = 0;
  /** the floor the leaves fall to, made once (frame() hands it to the fall every frame) */
  private floor = (x: number) => heightAt(this.ground!, x);

  constructor(private kind: FallKind) {}

  setup(gl: GL): void {
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    this.mesh = vao(gl, this.vbo, SIZES, TRIS, true);
    this.wireVao = vao(gl, this.vbo, SIZES, LINES, true);
    this.dirty = true;
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  /** where leaves let go: the lower pieces' undersides */
  build(g: Ground): void {
    if (g === this.ground) return;
    this.ground = g;
    const places = placePieces(g);
    this.spawns = g.crown.pieces.flatMap(({ tree, layer }, p): Spawn[] =>
      layer < SHEDDING ? [] : [{ ...places[p]!, tree, kind: g.trees[tree]!.leaves, season: 0, depth: g.trees[tree]!.depth }],
    );
    this.fresh = true;
  }

  frame(f: FrameCtx): void {
    this.far = 0;
    const g = this.ground;
    if (!g) return;
    // the season goes on while the forest stands: each crown's leaves fall in its season now
    for (const s of this.spawns) s.season = treeSeason(f.climate.season, g.trees[s.tree]!);
    if (this.fresh) {
      this.fresh = false;
      const seed = Math.round(g.drift[0] * 1000 + g.drift[1] * 7919);
      // warmed a few ms a frame while unseen, the rest at its first draw (a journey's next forest is unseen until the
      // handover, seconds later; the first forest draws in this frame)
      this.fall.reset(this.spawns, seed, f.climate, this.floor, f.clock.gentle, true);
    } else if (!this.fall.ready) this.fall.warm(WARM_MS);
    else if (!f.clock.gentle) this.fall.step(f.clock.dt, f.climate, this.floor);
    // with reduced motion nothing moves after the reset: nothing to fill or upload
    else return;
    if (this.fall.ready) this.quads();
  }

  /** the fall as it stands; null while a new forest's is still to start (its first frame) */
  save(): FallState | null {
    return this.fresh || !this.ground ? null : this.fall.save();
  }

  load(s: FallState | null): void {
    if (!s || !this.ground) return;
    this.fresh = false;
    this.fall.load(s, this.spawns, this.floor);
    if (this.fall.ready) this.quads();
  }

  /** the leaves, those behind the trunks first */
  private quads(): void {
    let o = 0;
    const leaves = this.fall.leaves;
    for (const l of leaves) if (!l.front) o = this.put(l, o);
    this.back = o / STRIDE;
    for (const l of leaves) if (l.front) o = this.put(l, o);
    this.front = o / STRIDE - this.back;
    this.dirty = true;
  }

  /**
   * Leaf l at `o` of the buffer (returns where the next goes): its sprite at its size, narrowed as it turns about its
   * long axis (mirrored past edge-on: its back shows), squashed across lying down, turned in the picture's plane, as
   * the two half axes fall.vert builds its corners from.
   */
  private put(l: Leaf, o: number): number {
    const v = this.verts;
    const seed = l.frame === 2;
    const sprite = seed ? LEAVES.length : l.kind;
    const frame = seed ? 0 : l.frame;
    const f = frames[SPRITES[sprite]![frame]!];
    const k = f.s * FALL_SCALE * l.size;
    const turn = showsOf(l);
    const side = turn < 0 ? -1 : 1;
    const hx = (f.w / 2) * k * l.squash * side * Math.max(0.08, Math.abs(turn));
    const hy = (f.h / 2) * k;
    const cos = Math.cos(l.rot);
    const sin = Math.sin(l.rot);
    // one lying stays where it landed: fall.ts put it on the floor then (l.y), and a slice's floor never moves
    v[o] = l.x;
    v[o + 1] = l.y;
    v[o + 2] = hx * cos;
    v[o + 3] = hx * sin;
    v[o + 4] = -hy * sin;
    v[o + 5] = hy * cos;
    v[o + 6] = f.x / ATLAS.w;
    v[o + 7] = f.y / ATLAS.h;
    v[o + 8] = (f.x + f.w) / ATLAS.w;
    v[o + 9] = (f.y + f.h) / ATLAS.h;
    v[o + 10] = seed ? -1 : l.kind;
    v[o + 11] = l.season;
    v[o + 12] = l.alpha;
    v[o + 13] = side;
    v[o + 14] = l.haze;
    v[o + 15] = l.resting ? l.sink : 0;
    v[o + 16] = this.kind.luma[sprite]![frame]!;
    v[o + 17] = l.near ? NEAR_BLUR : 0;
    v[o + 18] = l.resting ? smooth(l.settle) : 0;
    return o + STRIDE;
  }

  draw(at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    if (at === 'far') {
      const air = this.kind.air(ctx.climate, ctx.clock);
      if (!air) return;
      ctx.p.fallFar.use(ctx.common, air);
      gl.bindVertexArray(ctx.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.far = 1;
      return;
    }
    if (!this.fall.ready && this.ground) {
      this.fall.warm();
      this.quads();
    }
    if (!this.vbo) return;
    if (this.dirty) {
      this.dirty = false;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, (this.back + this.front) * STRIDE);
    }
    const front = at === 'air.front';
    const count = front ? this.front : this.back;
    if (!count) return;
    ctx.p.fall.use(ctx.common, { uAtlas: this.kind.buried.atlasTex[GROUND_ATLAS]! });
    gl.bindVertexArray(this.mesh);
    pointAt(gl, this.vbo, SIZES, front ? this.back : 0);
    gl.drawElementsInstanced(gl.TRIANGLES, TRIS.length, gl.UNSIGNED_SHORT, 0, count);
  }

  /** while a journey shows no forest whole: `share` of the leaves a forest's air would hold, over everything, so the
   * leaves of the forest left behind carry on into the next one's */
  journey(ctx: DrawCtx, share: number): void {
    const air = share > 0 ? this.kind.air(ctx.climate, ctx.clock) : null;
    if (!air) return;
    ctx.p.fallJourney.use(ctx.common, { ...air, uShare: share });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
  }

  legend(): WireMaterial[] {
    return [
      { name: 'fall.frag · falling leaves', color: WIRE, tris: (this.back + this.front) * 2 },
      { name: 'fallfar.frag · full-screen (far leaves)', color: WIRE, tris: this.far },
    ];
  }

  /** each leaf's quad as lines: fall.vert builds the corners (wire.vert knows no instances) */
  wire(ctx: DrawCtx): void {
    const n = this.back + this.front;
    if (!n) return;
    const gl = ctx.gl;
    ctx.p.wireFall.use(ctx.common, { uColor: WIRE });
    gl.bindVertexArray(this.wireVao);
    gl.drawElementsInstanced(gl.LINES, LINES.length, gl.UNSIGNED_SHORT, 0, n);
  }
}
