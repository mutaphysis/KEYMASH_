// Falling leaves (fall.ts, mycelium/02-falling-leaves): a quad each, refilled every frame from the simulation, drawn
// with fall.frag (lit as the crowns' leaves). Those behind the trunks at air.back (behind every tree and canopy piece),
// the rest at air.front, in front of everything: a near one may pass before the canopy too. They let go of the lower
// canopy pieces' undersides (slice.ts placePieces), in their tree's kind and its season now (crown.ts treeSeason), on
// the climate's wind and rain. Leaves with no forest under them (fallfar.frag) fall at `far`, over the far rows, the
// slice's background, and nearer through a journey (journey()), so they fall on from one forest into the next. With
// reduced motion they only lie on the floor.
import { atlases, frames } from '../assets/manifest.json';
import { ATLASES } from '../assets';
import type { Assets } from '../assets';
import { treeSeason } from '../crown';
import { smooth } from '../ease';
import { FALL_FRAMES, FALL_MAX, Fall, fallShare, showsOf } from '../fall';
import type { FallAir, Leaf, Spawn } from '../fall';
import { heightAt } from '../ground';
import type { Ground } from '../ground';
import type { GL, Values } from '../../../engine/gl';
import { vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, Clock, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { placePieces } from '../slice';
import { LEAVES } from '../trees';
import type { BuriedKind } from './buried';

/** floats per vertex: position, uv, kind, season, alpha, side, haze, sink, brightness, blur, how far it has settled
 * into lying */
const STRIDE = 13;
const SIZES = [2, 2, 4, 4, 1];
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
  /** four corners per leaf, those behind the trunks first; how many of each; whether the buffer is behind */
  private verts = new Float32Array(FALL_MAX * 4 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  private back = 0;
  private front = 0;
  private dirty = false;
  /** the far leaves' full-screen triangle, while drawn (the legend) */
  private far = 0;

  constructor(private kind: FallKind) {}

  setup(gl: GL): void {
    // a quad per leaf (two triangles); corners: top left, top right, bottom left, bottom right
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const idx = new Uint16Array(FALL_MAX * 6);
    const lines = new Uint16Array(FALL_MAX * 10);
    for (let i = 0; i < FALL_MAX; i++) {
      const a = i * 4;
      idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6);
      lines.set([a, a + 1, a + 1, a + 3, a + 3, a + 2, a + 2, a, a + 1, a + 2], i * 10);
    }
    this.mesh = vao(gl, this.vbo, SIZES, idx);
    this.wireVao = vao(gl, this.vbo, SIZES, lines);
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
    const floor = (x: number) => heightAt(g, x);
    if (this.fresh) {
      this.fresh = false;
      const seed = Math.round(g.drift[0] * 1000 + g.drift[1] * 7919);
      // warmed a few ms a frame while unseen, the rest at its first draw (a journey's next forest is unseen until the
      // handover, seconds later; the first forest draws in this frame)
      this.fall.reset(this.spawns, seed, f.climate, floor, f.clock.gentle, true);
    } else if (!this.fall.ready) this.fall.warm(WARM_MS);
    else if (!f.clock.gentle) this.fall.step(f.clock.dt, f.climate, floor);
    if (this.fall.ready) this.quads(g);
  }

  /**
   * The leaves' quads, those behind the trunks first: each its sprite at its size, narrowed as it turns about its long
   * axis (mirrored past edge-on: its back shows), squashed across lying down, turned in the picture's plane. One lying
   * rides along with the floor.
   */
  private quads(g: Ground): void {
    const v = this.verts;
    let o = 0;
    const quad = (l: Leaf) => {
      const sprite = l.frame === 2 ? LEAVES.length : l.kind;
      const frame = l.frame === 2 ? 0 : l.frame;
      const f = frames[SPRITES[sprite]![frame]!];
      const k = f.s * FALL_SCALE * l.size;
      const turn = showsOf(l);
      const side = turn < 0 ? -1 : 1;
      const hx = (f.w / 2) * k * l.squash * side * Math.max(0.08, Math.abs(turn));
      const hy = (f.h / 2) * k;
      const y = l.resting ? heightAt(g, l.x) + l.above : l.y;
      const cos = Math.cos(l.rot);
      const sin = Math.sin(l.rot);
      const look = [
        l.frame === 2 ? -1 : l.kind,
        l.season,
        l.alpha,
        side,
        l.haze,
        l.resting ? l.sink : 0,
        this.kind.luma[sprite]![frame]!,
        l.near ? NEAR_BLUR : 0,
        l.resting ? smooth(l.settle) : 0,
      ];
      for (let c = 0; c < 4; c++) {
        const px = c & 1 ? hx : -hx;
        const py = c < 2 ? hy : -hy;
        v[o++] = l.x + px * cos - py * sin;
        v[o++] = y + px * sin + py * cos;
        v[o++] = (c & 1 ? f.x + f.w : f.x) / ATLAS.w;
        v[o++] = (c < 2 ? f.y : f.y + f.h) / ATLAS.h;
        v.set(look, o);
        o += look.length;
      }
    };
    const leaves = this.fall.leaves;
    for (const l of leaves) if (!l.front) quad(l);
    this.back = o / (4 * STRIDE);
    for (const l of leaves) if (l.front) quad(l);
    this.front = o / (4 * STRIDE) - this.back;
    this.dirty = true;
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
      this.quads(this.ground);
    }
    if (this.dirty && this.vbo) {
      this.dirty = false;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, (this.back + this.front) * 4 * STRIDE);
    }
    const [count, first] = at === 'air.back' ? [this.back, 0] : [this.front, this.back];
    if (!count) return;
    ctx.p.fall.use(ctx.common, { uAtlas: this.kind.buried.atlasTex[GROUND_ATLAS]! });
    gl.bindVertexArray(this.mesh);
    gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, first * 12);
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

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE, 0, (this.back + this.front) * 10);
  }
}
