// The mycelium (hyphae.ts) at the `soil.fungi` anchor, over the roots it sheathes: a ribbon per strand (ribbon.ts),
// as wide as its thread and glow, growing in by the time each point grows at on its slice's clock. It reports how
// much of the net has grown ('hyphae.coverage'): what decides when the forest moves on. Where the
// net comes up and fruits, light builds up along the cord toward the moment its mushroom comes up (uFruit: when, per
// rise, from the slice's mushrooms).
import type { RGB } from '../climate';
import type { Ground } from '../ground';
import { HYPHA_STRIDE, HYPHAE_POINTS, HYPHAE_STRANDS, RISES, coverage } from '../hyphae';
import { Ribbons } from '../ribbon';
import { HYPHAE, MUSHROOMS, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { ribbonMesh, uploadRibbons } from '../gl';
import type { RibbonMesh } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, FrameCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** how far the glow reaches past a thread (view units): its ribbon is this much wider each side */
const GLOW = 7;
/** the threads' colour, the cold glow (foxfire), the links' warm beads */
const THREAD: RGB = [0.82, 0.79, 0.68];
const LIGHT: RGB = [0.24, 0.56, 0.44];
const SAP: RGB = [0.95, 0.6, 0.2];
const WIRE: RGBA = [0.6, 1, 0.95, 0.8];
/** the floats per point after x, depth and radius: birth, arc, seed, link, moss, lead */
const EXTRA = HYPHA_STRIDE - 3;

/** the piano's bands with reduced motion: nothing swells */
const NO_BANDS = new Float32Array(3);

export class HyphaeKind implements LayerKind {
  readonly id = 'hyphae';
  readonly anchors: readonly Anchor[] = ['soil.fungi'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new HyphaeLayer();
  }
}

class HyphaeLayer implements Layer {
  private ribbons = new Ribbons(HYPHAE_POINTS, HYPHAE_STRANDS, { extra: EXTRA, caps: true });
  private mesh: RibbonMesh | null = null;

  setup(gl: GL): void {
    this.mesh = ribbonMesh(gl, this.ribbons, Array<number>(EXTRA).fill(1));
  }

  dispose(gl: GL | null): void {
    if (this.mesh) freeMesh(gl, this.mesh.vbo, this.mesh.tris, this.mesh.edges);
    this.mesh = null;
  }

  /** the slice's net, a ribbon per strand (once per slice; again into a new buffer after a lost context) */
  build(g: Ground, gl: GL | null): void {
    const net = partOf(g, HYPHAE);
    const r = this.ribbons;
    r.clear();
    for (const [first, count] of net.strands) if (r.add(g, net.pts, first, count, { widen: 1, pad: GLOW }) < 0) break;
    if (gl && this.mesh) uploadRibbons(gl, this.mesh, r);
    // when each rise fruits: its first mushroom's start (-1: it doesn't)
    this.fruit.fill(-1);
    for (const m of partOf(g, MUSHROOMS)) this.fruit[m.rise] = this.fruit[m.rise]! < 0 ? m.delay : Math.min(this.fruit[m.rise]!, m.delay);
  }
  /** per rise (hyphae.ts rises), the second of its slice's life its mushroom starts to come up, or -1 */
  private fruit = new Float32Array(RISES);

  /** how much has grown: all of it at once with reduced motion */
  frame(f: FrameCtx): void {
    f.metrics.set('hyphae.coverage', f.clock.gentle ? 1 : coverage(partOf(f.ground, HYPHAE), f.clock.age));
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const r = this.ribbons;
    if (!r.triCount || !this.mesh) return;
    const gl = ctx.gl;
    const { gentle, age } = ctx.clock;
    // the threads, then their light over all of them (hyphae.frag): the same ribbons twice
    const own = {
      uGrow: gentle ? 1e9 : age + ctx.piano.ahead,
      uAge: gentle ? 1e9 : age,
      uPulse: gentle ? 0 : 1,
      uBeat: gentle ? 0 : ctx.piano.beat,
      uBands: gentle ? NO_BANDS : ctx.piano.bands,
      uRun: ctx.piano.run,
      uThread: THREAD,
      uGlow: LIGHT,
      uSap: SAP,
      uFruit: this.fruit,
      uGlowPad: GLOW,
    };
    gl.bindVertexArray(this.mesh.tris);
    for (const p of [ctx.p.hyphae, ctx.p.hyphaeGlow]) {
      p.use(ctx.common, own);
      gl.drawElements(gl.TRIANGLES, r.triCount, gl.UNSIGNED_SHORT, 0);
    }
  }

  legend(): WireMaterial[] {
    return [{ name: 'hyphae.frag · mycelium', color: WIRE, tris: this.ribbons.triCount / 3 }];
  }

  wire(ctx: DrawCtx): void {
    if (this.mesh) edges(ctx, this.mesh.edges, WIRE, 0, this.ribbons.edgeCount);
  }
}
