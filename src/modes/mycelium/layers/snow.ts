// Snow (mycelium/17-snow): what falls, as hard as the climate's snow, and what lies, as deep as its pack.
// Falling: the full-screen triangle at three depths (shaders/flakes.frag): far flakes right after the sky, behind the
// far woods (the slice's background, drawn on through a journey); small sharp flakes behind every trunk and leaf
// (air.back); bigger ones up to soft blurs in front of everything (air.front). While a journey leaves no forest
// whole the renderer draws what is missing (journey()).
// Lying (shaders/snowpack.frag): a ribbon over the hill's cushions right after the hill (ridge), capping them; one over
// the floor in front of every tree (floor.front: it covers the trunks' feet), cut by the trench like the soil, the
// moss's tips poking through its bottom. Each a vertex under its curve and one over it per column, built once per
// forest; the shader cuts the snow's outline out of it. The snow on everything else (bark, leaves, plants, the moss
// outside the pack) is lit()'s (env.glsl: uPack, on what faces up).
// With reduced motion the flakes hang still and nothing glints.
import { STRIP_LIFT, WORLD, heightAt, ridgeAt } from '../ground';
import type { Ground } from '../ground';
import type { GL } from '../../../engine/gl';
import { vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { COL, COLS, MARGIN } from './curve';
import type { RidgeKind } from './ridge';

const WIRE: RGBA = [0.85, 0.95, 1, 0.9];
/** how deep the pack lies on average at a full pack (view units, 3.75 a cm: about 13 cm) */
const DEPTH = 48;
/** the ribbons reach this far under the curve they lie on (the floor's, the hill's) and over it: room for the moss
 * tips poking through below (on the hill: all the way down its cushions, past where the floor hides them) and the
 * deepest drift above */
const UNDER = [45, 520] as const;
const OVER = 120;
/** the hill's ribbon stops this far under the floor's top: the floor drawn after hides the rest (reaching all the way
 * down, it shaded the whole screen for nothing) */
const BURY = 30;
/** the hill's snow lies on its moss's tufts: this share of its strip's lift over its curve */
const TUFTS = 0.8;
/** floats per vertex: position, the curve's y */
const STRIDE = 3;
/** uPart: flakes.frag's passes */
const BACK = 0;
const FRONT = 1;
const JOURNEY = 2;

/** what the snow's layers need of the hill: its strip's height (the tufts the snow lies on) */
export class SnowKind implements LayerKind {
  readonly id = 'snow';
  readonly anchors: readonly Anchor[] = ['sky', 'ridge', 'air.back', 'floor.front', 'air.front'];
  constructor(readonly ridge: RidgeKind) {}
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new SnowLayer(this);
  }
}

class SnowLayer implements Layer {
  /** the floor's ribbon, then the hill's: per column a vertex under the curve and one over it */
  private verts = new Float32Array(COLS * 2 * 2 * STRIDE);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private wireVao: WebGLVertexArrayObject | null = null;
  /** indices per ribbon: triangles, lines */
  private count = 0;
  private lines = 0;
  /** what the last frame drew (the legend): flakes' full-screen draws, whether the pack lay */
  private flakes = 0;
  private lay = false;

  constructor(private kind: SnowKind) {}

  setup(gl: GL): void {
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const tris: number[] = [];
    const lines: number[] = [];
    for (const r of [0, COLS * 2])
      for (let i = 0; i < COLS; i++) {
        const a = r + i * 2;
        lines.push(a, a + 1);
        if (i + 1 === COLS) continue;
        tris.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
        lines.push(a, a + 2, a + 1, a + 3, a + 1, a + 2);
      }
    this.count = tris.length / 2;
    this.lines = lines.length;
    this.mesh = vao(gl, this.vbo, [2, 1], new Uint16Array(tris));
    this.wireVao = vao(gl, this.vbo, [2, 1], new Uint16Array(lines));
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  build(g: Ground, gl: GL | null): void {
    const v = this.verts;
    const tufts = TUFTS * STRIP_LIFT * this.kind.ridge.stripH;
    const curves = [(x: number) => heightAt(g, x), (x: number) => ridgeAt(g, x) + tufts];
    curves.forEach((f, r) => {
      for (let i = 0; i < COLS; i++) {
        const x = WORLD.x0 - MARGIN + i * COL;
        const y = f(x);
        const bottom = r === 0 ? y - UNDER[0] : Math.min(y, Math.max(y - UNDER[1], heightAt(g, x) - BURY));
        v.set([x, bottom, y, x, y + OVER, y], (r * COLS + i) * 2 * STRIDE);
      }
    });
    if (!gl || !this.vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
  }

  frame(): void {
    this.flakes = 0;
    this.lay = false;
  }

  draw(at: Anchor, ctx: DrawCtx): void {
    const c = ctx.climate;
    if (at === 'ridge' || at === 'floor.front') {
      if (c.pack <= 0) return;
      this.lay = true;
      const hill = at === 'ridge';
      const clock = ctx.clock;
      (hill ? ctx.p.snowHill : ctx.p.snowpack).use(ctx.common, {
        uDepth: DEPTH * c.pack,
        uTime: clock.gentle ? 0 : clock.time,
        uLook: clock.gentle ? 0 : ctx.view.x,
      });
      ctx.gl.bindVertexArray(this.mesh);
      ctx.gl.drawElements(ctx.gl.TRIANGLES, this.count, ctx.gl.UNSIGNED_SHORT, hill ? this.count * 2 : 0);
      return;
    }
    if (c.snow <= 0) return;
    if (at === 'sky') this.fall(ctx, ctx.p.flakesFar, -1);
    else this.fall(ctx, ctx.p.flakes, at === 'air.back' ? BACK : FRONT);
  }

  /** what fell on the forest that the journey's frame shows none of: `share` of the near flakes, over everything */
  journey(ctx: DrawCtx, share: number): void {
    if (ctx.climate.snow <= 0 || share <= 0) return;
    this.fall(ctx, ctx.p.flakes, JOURNEY, share);
  }

  private fall(ctx: DrawCtx, program: DrawCtx['p']['flakes'], part: number, share = 1): void {
    const own = { uSnow: ctx.climate.snow * share, uTime: ctx.clock.gentle ? 0 : ctx.clock.time };
    program.use(ctx.common, part < 0 ? own : { ...own, uPart: part });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
    this.flakes++;
  }

  legend(): WireMaterial[] {
    return [
      { name: 'snowpack.frag · snow on the floor, the hill', color: WIRE, tris: this.lay ? (this.count / 3) * 2 : 0 },
      { name: 'flakes.frag · full-screen (far, behind the trees, in front)', color: WIRE, tris: this.flakes },
    ];
  }

  wire(ctx: DrawCtx): void {
    if (this.lay) edges(ctx, this.wireVao, WIRE, 0, this.lines);
    if (!this.flakes) return;
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
