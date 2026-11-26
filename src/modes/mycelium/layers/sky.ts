// The air behind everything, full screen: the climate's air (env.glsl, air.glsl), a soft light, slow mist.
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

const WIRE: RGBA = [0.35, 0.8, 1, 0.9];

/** nothing to share: the sky is made of the climate */
export class SkyKind implements LayerKind {
  readonly id = 'sky';
  readonly anchors: readonly Anchor[] = ['sky'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new SkyLayer();
  }
}

class SkyLayer implements Layer {
  private aspect = [1, 1];

  setup(): void {}
  build(): void {}
  dispose(): void {}

  draw(_at: Anchor, ctx: DrawCtx): void {
    this.aspect[0] = ctx.view.aspect;
    ctx.p.sky.use(ctx.common, { uTime: ctx.clock.gentle ? 0 : ctx.clock.time, uAspect: this.aspect });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
  }

  legend(): WireMaterial[] {
    return [{ name: 'sky.frag · full-screen', color: WIRE, tris: 1 }];
  }

  /** the full-screen triangle's edges (the same one as post's: they run along the screen's left and bottom borders
   * and off screen) */
  wire(ctx: DrawCtx): void {
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
