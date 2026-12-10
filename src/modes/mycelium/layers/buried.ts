// Treasure and stones in the soil (buried.ts): one quad each from the library's atlases, in four passes over the same
// buffer (shaders/buried.frag): the treasures' halos, every shadow, the pictures, the glints (glints.ts says when).
import { ATLASES } from '../assets';
import type { Assets, AtlasKey } from '../assets';
import { atlases, frames } from '../assets/manifest.json';
import { BURIED_MAX, TREASURE_MAX, isGem, isTreasure, reach as reachOf } from '../buried';
import { Glints } from '../glints';
import type { GlintState, Piece } from '../glints';
import type { Buried } from '../buried';
import { heightAt } from '../ground';
import type { Ground } from '../ground';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, Clock, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** a thing's quad reaches this many texels past its picture: room for its blurred shadow (the atlases leave 16 texels
 * between pictures, and the shadow's mip level reads about 4 further, so no neighbour bleeds in) */
const PAD = 6;
/** floats per vertex: position, uv, depth, the picture's rect in its atlas, the halo's reach, gem or not */
const STRIDE = 11;
/** how much soil stains a gem's picture (other things: fully), and how bright it is (other things: DIM): its colour
 * is the find, so it stands out of the soil a little, deep down too */
const GEM_STAIN = 0.25;
const GEM_LIGHT = 0.9;
/** how dark a thing's shadow is, and how far below it it falls (view units: light comes from above) */
const SHADOW = 0.55;
const SHADOW_DROP = 3;
/** the darkened soil around a treasure follows its outline: its silhouette spread by this share of its narrow side
 * plus this many view units (so a ring gets one too), this dark where it is thickest; it fades out toward the
 * floor, never over the moss */
const HALO_REACH = 0.3;
const HALO_PAD = 14;
const HALO_DARK = 0.5;
/** buried things lie out of the sun, in the soil's shade */
const DIM = 0.8;
/** the passes of buried.frag (scripts/perf names its draws by them) */
export const PASS = { picture: 0, shadow: 1, halo: 2, glint: 3 } as const;
const WIRE: Record<'halo' | 'buried', RGBA> = { halo: [0.75, 0.45, 1, 0.8], buried: [1, 0.9, 0.25, 0.95] };

/** the atlases, shared by every slice */
export class BuriedKind implements LayerKind {
  readonly id = 'buried';
  readonly anchors: readonly Anchor[] = ['soil.front'];
  /** in ATLASES order */
  atlasTex: WebGLTexture[] = [];

  setup(): void {}

  /** sprites packed 16 texels apart, the quads padded into that gap */
  upload(gl: GL | null, a: Assets): void {
    if (gl) this.atlasTex = ATLASES.map((k) => texture(gl, a[k], 'clamp', 'clamp'));
  }

  slice(): Layer {
    return new BuriedLayer(this);
  }
}

class BuriedLayer implements Layer {
  /** four corners per thing, grouped by atlas; then the halos' */
  private verts = new Float32Array((BURIED_MAX + TREASURE_MAX) * 4 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  /** quads per atlas (ATLASES order), one after the other in the buffer */
  private counts: number[] = ATLASES.map(() => 0);
  /** treasures' halos per atlas: quads after every thing's own, grouped the same way */
  private haloCounts: number[] = ATLASES.map(() => 0);
  private things = 0;
  private halos = 0;
  /** when each treasure glints, in its halo quad's order; what the glint pass reads of it */
  private glints = new Glints([]);
  private glintOf = new Float32Array(TREASURE_MAX * 2);

  constructor(private kind: BuriedKind) {}

  setup(gl: GL): void {
    // a quad per thing (two triangles), then one per treasure's halo; pos xy, uv, depth, the picture's rect in its
    // atlas, how far the halo reaches (texels), 1 for a gem (less stained; glints). Corners: top left, top right,
    // bottom left, bottom right
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const quads = BURIED_MAX + TREASURE_MAX;
    const idx = new Uint16Array(quads * 6);
    const lines = new Uint16Array(quads * 10);
    for (let i = 0; i < quads; i++) {
      const a = i * 4;
      idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6);
      lines.set([a, a + 1, a + 1, a + 3, a + 3, a + 2, a + 2, a, a + 1, a + 2], i * 10);
    }
    this.mesh = vao(gl, this.vbo, [2, 2, 1, 4, 1, 1], idx);
    this.wireVao = vao(gl, this.vbo, [2, 2, 1, 4, 1, 1], lines);
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  /**
   * A quad per thing, its depth below the floor right above it (so it rides along while an edited floor eases),
   * turned by its tilt, padded by PAD texels; grouped by atlas, so each atlas is one draw. Then a halo quad per
   * treasure, padded by as far as its halo reaches, grouped the same way.
   */
  build(g: Ground, gl: GL | null): void {
    let o = 0;
    ATLASES.forEach((atlas, a) => {
      let n = 0;
      for (const b of g.buried) {
        if (frames[b.frame].atlas !== atlas) continue;
        o = this.quad(g, b, PAD, 0, o);
        n++;
      }
      this.counts[a] = n;
    });
    const pieces: Piece[] = [];
    ATLASES.forEach((atlas, a) => {
      let n = 0;
      for (const b of g.buried) {
        const f = frames[b.frame];
        if (f.atlas !== atlas || !isTreasure(b.frame)) continue;
        pieces.push({ x: b.x, y: heightAt(g, b.x) - b.depth, r: reachOf(b.frame, b.scale) });
        const k = f.s * b.scale;
        const reach = HALO_REACH * Math.min(f.w, f.h) + HALO_PAD / k;
        o = this.quad(g, b, reach, reach, o);
        n++;
      }
      this.haloCounts[a] = n;
    });
    this.things = this.counts.reduce((s, n) => s + n, 0);
    this.halos = this.haloCounts.reduce((s, n) => s + n, 0);
    // built again after a lost context: what has glinted stays
    if (this.glints.pieces.length !== pieces.length) this.glints = new Glints(pieces);
    if (!gl || !this.vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts, 0, o);
  }

  /** one quad over thing b's picture, `pad` texels past it, turned with it, at offset o; `reach` as the halo's.
   * Each corner carries its own depth below the floor. Returns the next offset. */
  private quad(g: Ground, b: Buried, pad: number, reach: number, o: number): number {
    const v = this.verts;
    const f = frames[b.frame];
    const A = atlases[f.atlas as AtlasKey];
    const k = f.s * b.scale;
    const hx = (f.w / 2 + pad) * k;
    const hy = (f.h / 2 + pad) * k;
    const cy = heightAt(g, b.x) - b.depth;
    const cos = Math.cos(b.tilt);
    const sin = Math.sin(b.tilt);
    const u0 = (b.flip ? f.x + f.w + pad : f.x - pad) / A.w;
    const u1 = (b.flip ? f.x - pad : f.x + f.w + pad) / A.w;
    const vt = (f.y - pad) / A.h;
    const vb = (f.y + f.h + pad) / A.h;
    for (let c = 0; c < 4; c++) {
      const px = c & 1 ? hx : -hx;
      const py = c < 2 ? hy : -hy;
      const x = b.x + px * cos - py * sin;
      const y = cy + px * sin + py * cos;
      v[o++] = x;
      v[o++] = y;
      v[o++] = c & 1 ? u1 : u0;
      v[o++] = c < 2 ? vt : vb;
      v[o++] = heightAt(g, x) - y;
      v[o++] = f.x / A.w;
      v[o++] = f.y / A.h;
      v[o++] = (f.x + f.w) / A.w;
      v[o++] = (f.y + f.h) / A.h;
      v[o++] = reach;
      v[o++] = isGem(b.frame) ? 1 : 0;
    }
    return o;
  }

  /** when the treasures glinted */
  save(): GlintState {
    return this.glints.save();
  }

  load(s: GlintState): void {
    this.glints.load(s);
  }

  /** over the soil: the treasures' halos, every shadow (dropped a little, blurred), the pictures, then the glints
   * (on the halo quads, room for their rays; none with reduced motion); an atlas a draw */
  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const bu = ctx.p.buried;
    const { time, dt, gentle } = ctx.clock;
    if (!gentle) {
      this.glints.step(time, dt, ctx.view, ctx.piano.accent);
      this.glints.write(time, this.glintOf);
    }
    bu.use(ctx.common, { uDim: DIM, uGemStain: GEM_STAIN, uGemLight: GEM_LIGHT, uTime: time, uGlint: this.glintOf, uFirst: this.things });
    gl.bindVertexArray(this.mesh);
    this.pass(ctx, PASS.halo, HALO_DARK, this.haloCounts, this.things);
    this.pass(ctx, PASS.shadow, SHADOW, this.counts, 0);
    this.pass(ctx, PASS.picture, 0, this.counts, 0);
    if (!ctx.clock.gentle) this.pass(ctx, PASS.glint, 0, this.haloCounts, this.things);
  }

  /** one pass over the quads `counts` per atlas, from quad `first` on */
  private pass(ctx: DrawCtx, pass: number, dark: number, counts: number[], first: number): void {
    const bu = ctx.p.buried;
    bu.set({ uPass: pass, uDark: dark, uOffset: [0, pass === PASS.shadow ? -SHADOW_DROP : 0] });
    counts.forEach((n, a) => {
      if (!n) return;
      bu.set({ uAtlas: this.kind.atlasTex[a]! });
      ctx.gl.drawElements(ctx.gl.TRIANGLES, n * 6, ctx.gl.UNSIGNED_SHORT, first * 12);
      first += n;
    });
  }

  legend(clock: Clock): WireMaterial[] {
    return [
      // drawn twice unless motion is reduced: halo, then the gems' glints
      { name: 'buried.frag · halos, glints', color: WIRE.halo, tris: this.halos * (clock.gentle ? 2 : 4) },
      // drawn twice: shadow, then picture
      { name: 'buried.frag · treasure, stones', color: WIRE.buried, tris: this.things * 4 },
    ];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE.buried, 0, this.things * 10);
    edges(ctx, this.wireVao, WIRE.halo, this.things * 10, this.halos * 10);
  }
}
