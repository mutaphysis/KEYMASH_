// The ground fog (mycelium/20-groundfog), as thick as the climate's fog: the weather's, or the morning's mist
// (climate.ts). Three veils at their depths, each a band across the view (shaders/fog.vert, fog.frag): the far one at
// floor.back, in front of the hill, which fades into it (the floor drawn next hides its foot); the middle one between
// the trees further back and those in front, at the first front tree's tree.behind, behind the front moss's tufts;
// the near one at floor.front, thin over the front moss, never over the cut soil. Nothing is built per forest but
// which tree the middle veil stands at: its banks drift on the one wind and churn on its clock, so reduced motion
// stills them; their height follows the fog as it is now.
import { heightAt } from '../ground';
import type { Ground } from '../ground';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** each veil, back to front: its opacity, its banks' height and its noise's scale (times the fog's, BANK), how fast
 * the breeze moves it (nearer, faster: the veils slide past each other a little, like layers at different distances),
 * how far under the floor's curve it shows, whether the front moss hides it */
const VEILS = [
  { amount: 0.85, height: 1.5, scale: 1.5, speed: 0.6, clip: 40, hide: 0 },
  { amount: 0.75, height: 1.1, scale: 1.1, speed: 1, clip: 60, hide: 1 },
  { amount: 0.55, height: 0.5, scale: 0.75, speed: 1.5, clip: 24, hide: 0 },
] as const;
/** a tree this far back or further stands behind the middle veil (trees.ts: back trees 0.6 … 1, front 0 … 0.3) */
const FOG_BACK = 0.45;
/** how high the banks stand over the floor (view units, 3.75 per cm): in a light mist, and in the thickest fog */
const BANK = [130, 210] as const;
/** the floor is sampled this often across the view (and this far past it) for the lowest and highest it comes */
const SAMPLE = 30;
const PAST = 60;
const WIRE: RGBA = [0.85, 0.88, 1, 0.7];

/** nothing to share: the fog is made of the climate */
export class FogKind implements LayerKind {
  readonly id = 'fog';
  readonly anchors: readonly Anchor[] = ['floor.back', 'tree.behind', 'floor.front'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new FogLayer();
  }
}

class FogLayer implements Layer {
  /** the tree the middle veil stands behind: the first in front in the forest's order (crown.ts: from the back, the
   * deepest first); -1 with none in front, then it goes at floor.front before the near veil */
  private middle = -1;
  /** where the veils' noise is read: the forest's own (its ground's drift) */
  private seed = 0;
  /** the floor's lowest and highest across the view this frame (found at the far veil, the first drawn) */
  private lo = 0;
  private hi = 0;
  /** each veil's band this frame (world y: bottom, top), both 0 when not drawn: the wireframe outlines it */
  private bands = VEILS.map(() => [0, 0]);
  private veil = [0, 0, 0, 0];
  private aspect = [1, 1];

  setup(): void {}
  dispose(): void {}

  build(g: Ground): void {
    this.middle = -1;
    g.trees.forEach((t, i) => {
      if (t.depth < FOG_BACK && (this.middle < 0 || t.depth > g.trees[this.middle]!.depth)) this.middle = i;
    });
    this.seed = g.drift[0] / 100;
  }

  draw(at: Anchor, ctx: DrawCtx): void {
    if (at === 'floor.back') {
      this.span(ctx);
      this.drawVeil(ctx, 0);
    } else if (at === 'tree.behind') {
      if (ctx.tree === this.middle) this.drawVeil(ctx, 1);
    } else {
      if (this.middle < 0) this.drawVeil(ctx, 1);
      this.drawVeil(ctx, 2);
    }
  }

  /** the floor's lowest and highest across what the camera sees */
  private span(ctx: DrawCtx): void {
    const { x, hw } = ctx.view;
    this.lo = Infinity;
    this.hi = -Infinity;
    for (let px = x - hw - PAST; px < x + hw + PAST; px += SAMPLE) {
      const y = heightAt(ctx.ground, px);
      this.lo = Math.min(this.lo, y);
      this.hi = Math.max(this.hi, y);
    }
  }

  /**
   * Veil `v` (VEILS) at the anchor the frame set: a band across the view from under the lowest floor in sight to over
   * the highest its banks can reach there (fog.glsl fogReach), blended over what is drawn, hidden behind the leaves in
   * front. Nothing without fog.
   */
  private drawVeil(ctx: DrawCtx, v: number): void {
    const veil = VEILS[v]!;
    const band = this.bands[v]!;
    band[0] = band[1] = 0;
    const fog = ctx.climate.fog;
    if (fog <= 0) return;
    const height = (BANK[0] + (BANK[1] - BANK[0]) * fog) * veil.height;
    band[0] = this.lo - Math.min(veil.clip, 2 * height);
    band[1] = this.hi + 4 * height;
    const w = this.veil;
    w[0] = fog * veil.amount;
    w[1] = height;
    w[2] = veil.scale;
    w[3] = this.seed + v * 17.3;
    this.aspect[0] = ctx.view.aspect;
    const gl = ctx.gl;
    ctx.p.fog.use(ctx.common, { uBand: band, uVeil: w, uSpeed: veil.speed, uClip: veil.clip, uHide: veil.hide, uAspect: this.aspect });
    gl.bindVertexArray(ctx.empty);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
  }

  legend(): WireMaterial[] {
    return [{ name: 'fog.frag · fog veils', color: WIRE, tris: this.bands.filter((b) => b[0] !== b[1]).length * 2 }];
  }

  /** each veil drawn this frame as its band's outline */
  wire(ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p.wireFog;
    p.use(ctx.common, { uColor: WIRE });
    gl.bindVertexArray(ctx.empty);
    for (const band of this.bands) {
      if (band[0] === band[1]) continue;
      p.set({ uBand: band });
      gl.drawArrays(gl.LINE_LOOP, 0, 4);
    }
  }
}
