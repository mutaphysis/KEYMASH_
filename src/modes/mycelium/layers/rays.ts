// Sun shafts (mycelium/03-godrays): beams of the one sun slanting through the canopy's gaps and leaf holes, dust
// drifting in them, the shaded air a little dimmer so they stand out (shaders/rays.frag). Full screen at air.back,
// behind every trunk and leaf: each leaf hides it, as in 03 (drawn again over the lowest leaves too, the beams laid
// broad, even bands across the whole canopy). Nothing is built: the beams are made of the climate's sun (its lean,
// strength and warmth: env.glsl) and the canopy, baked into the shade map's SHADE_RAYS tile (slice.ts) as the sun
// moves. None without a sun: thick cloud puts them out; by night they are the moon's, faint and cool.
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { SHADE_RAYS } from '../slice';

const WIRE: RGBA = [1, 0.85, 0.5, 0.9];

/** nothing to share: the beams are made of the sun and the canopy */
export class RaysKind implements LayerKind {
  readonly id = 'rays';
  readonly anchors: readonly Anchor[] = ['air.back'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new RaysLayer();
  }
}

class RaysLayer implements Layer {
  /** whether the last frame drew them (the legend, the wireframe) */
  private drawn = false;

  setup(): void {}
  build(): void {}
  dispose(): void {}

  frame(): void {
    this.drawn = false;
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    if (ctx.climate.sun.strength <= 0) return;
    ctx.p.rays.use(ctx.common, { uRayLayer: SHADE_RAYS });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
    this.drawn = true;
  }

  legend(): WireMaterial[] {
    return [{ name: 'rays.frag · full-screen (behind the trees)', color: WIRE, tris: this.drawn ? 1 : 0 }];
  }

  /** the full-screen triangle's edges, as the rain's */
  wire(ctx: DrawCtx): void {
    if (!this.drawn) return;
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
