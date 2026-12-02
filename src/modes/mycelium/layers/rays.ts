// Sun shafts (mycelium/03-godrays): beams of the one sun slanting through the canopy's gaps and leaf holes, dust
// drifting in them, the shaded air a little dimmer so they stand out (shaders/rays.frag). Full screen twice:
// at air.back, behind every trunk and leaf (each leaf hides it, as in 03; drawn again over the lowest leaves too, the
// beams laid broad, even bands across the whole canopy), and at far, over the far rows, a few wide far beams in the far
// woods' air (`raysFar`): deeper, so a pan moves them less, and part of the slice's background, so they shine on
// through a journey while the near ones fade with their forest (user, 2 Dec). Nothing is built: the beams are made of
// the climate's sun (its lean, strength and warmth: env.glsl) and the canopy, baked into the shade map's two SHADE_RAYS
// tiles (slice.ts) either side of the sun's lean (uRays, the slice's), blended as the sun moves. None without a sun: thick cloud puts them out; by night they are the moon's,
// faint and cool.
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import type { Climate } from '../climate';
import { smoothstep } from '../ease';

const WIRE: RGBA = [1, 0.85, 0.5, 0.9];

// how much fainter the shafts are (user, 2 Dec): from dusk on and by night (they stood out too bright against the dark
// air), in rain all of it (the falling drops and the grey take the light), in snow a little less
const RAY_DUSK = 0.25;
const RAY_RAIN = 1;
const RAY_SNOW = 0.7;

/** the shafts' share of their light, 0 … 1, in this climate */
export function rayLight(c: Climate): number {
  const dusk = 1 - RAY_DUSK * smoothstep(0.2, 0.55, c.night);
  return Math.max(0, dusk * (1 - RAY_RAIN * c.rain) * (1 - RAY_SNOW * c.snow));
}

/** nothing to share: the beams are made of the sun and the canopy */
export class RaysKind implements LayerKind {
  readonly id = 'rays';
  readonly anchors: readonly Anchor[] = ['far', 'air.back'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new RaysLayer();
  }
}

class RaysLayer implements Layer {
  /** how many full-screen draws the last frame made (the legend, the wireframe) */
  private draws = 0;

  setup(): void {}
  build(): void {}
  dispose(): void {}

  frame(): void {
    this.draws = 0;
  }

  draw(at: Anchor, ctx: DrawCtx): void {
    const light = rayLight(ctx.climate);
    if (ctx.climate.sun.strength <= 0 || light <= 0) return;
    if (at === 'far') ctx.p.raysFar.use(ctx.common, { uRayLight: light });
    else ctx.p.rays.use(ctx.common, { uRayLight: light });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
    this.draws++;
  }

  legend(): WireMaterial[] {
    return [{ name: 'rays.frag · full-screen (far, behind the trees)', color: WIRE, tris: this.draws }];
  }

  /** the full-screen triangle's edges, as the rain's */
  wire(ctx: DrawCtx): void {
    if (!this.draws) return;
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
