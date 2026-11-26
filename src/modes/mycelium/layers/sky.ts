// The sky behind everything (shaders/sky.glsl): the climate's air, a soft glow where its light comes from, mist
// drifting with the wind on the far floors. Nothing in it is sharp, so it is worked out once a frame at a fraction of
// the screen's resolution, before the slice's pass (prepare), and shown full screen from there (skyshow.frag); what
// stands in it (the far woods) fades into the same texels, so into exactly the sky behind it. Nothing of its own
// moves: the light, the air and the drift are the climate's, so reduced motion (which stops the climate's clocks)
// stills it too.
import type { GL } from '../../../engine/gl';
import { freeTarget, target } from '../gl';
import type { Target } from '../gl';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

const WIRE: RGBA = [0.35, 0.8, 1, 0.9];
/** the sky is worked out at 1 / SKY_DOWN of the canvas across and down: its finest noise still spans several texels
 * zoomed all the way out, and the glow and the mist band are smooth */
const SKY_DOWN = 6;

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
  /** the sky as this slice sees it this frame (uSky): its own, since a slice's view may differ */
  private sky: Target | null = null;

  /** after a lost context the old target went with it; prepare makes a new one */
  setup(): void {
    this.sky = null;
  }
  build(): void {}

  dispose(gl: GL | null): void {
    if (this.sky && gl && !gl.isContextLost()) freeTarget(gl, this.sky);
    this.sky = null;
  }

  /** the sky into its target (a new one when the canvas changed size), and that into the shared uniforms */
  prepare(ctx: DrawCtx): void {
    const gl = ctx.gl;
    const w = Math.max(1, Math.ceil(gl.drawingBufferWidth / SKY_DOWN));
    const h = Math.max(1, Math.ceil(gl.drawingBufferHeight / SKY_DOWN));
    if (this.sky && (this.sky.w !== w || this.sky.h !== h)) {
      freeTarget(gl, this.sky);
      this.sky = null;
    }
    const sky = (this.sky ??= target(gl, w, h));
    gl.bindFramebuffer(gl.FRAMEBUFFER, sky.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.aspect[0] = ctx.view.aspect;
    ctx.p.sky.use(ctx.common, { uAspect: this.aspect });
    gl.bindVertexArray(ctx.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.common.uSky = sky.tex;
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    ctx.p.skyShow.use(ctx.common);
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
  }

  legend(): WireMaterial[] {
    return [{ name: 'sky.frag · full-screen (worked out small, shown by skyshow.frag)', color: WIRE, tris: 1 }];
  }

  /** the full-screen triangle's edges (the same one as post's: they run along the screen's left and bottom borders
   * and off screen) */
  wire(ctx: DrawCtx): void {
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
