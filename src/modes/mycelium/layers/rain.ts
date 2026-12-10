// Rain, as hard as the climate's rain: the full screen at three depths (shaders/rain.frag). Far
// streaks right after the sky, behind the far woods; behind every trunk and leaf (air.back) the streaks falling into
// the moss, drops dripping from the crowns, the rain's veil; in front of everything (air.front) the few streaks nearest
// the eye and the splashes on the front moss. The far streaks are the slice's background, drawn on through a journey;
// the rest would fade with its forest, so while a journey leaves no forest whole the renderer draws what is missing
// (journey()). The wetting itself is lit()'s (env.glsl: uWet, uSoak, which the climate steps). Nothing is built: it is
// made of the climate, the wind and the floor. With reduced motion it stands still, no drips, no splashes.
import { slantAt } from '../wind';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

const WIRE: RGBA = [0.7, 0.85, 1, 0.9];
/** how fast the rain falls against the wind, in the wind's own units (wind.ts: tuned for leaves and crowns): a calm
 * breeze slants it barely, a storm's gust about a quarter */
const FALL = 500;
/** how quickly the slant follows the wind (seconds): the streaks are sheared by it all the way up the view, so a
 * sudden change would slide them sideways */
const SLANT_TIME = 1.5;
/** the drops' clock wraps every this many seconds (uRainTime). The streaks move about 3000 view units a second: on a
 * clock of an hour, float32 rounds where they are to a view unit, and they stair-step. The wrap moves every drop
 * somewhere new at once, which reads as more rain; the curtains, slow noise that would jump, keep the whole clock
 * (uCurtainTime) */
const RAIN_WRAP = 600;
/** uPart: rain.frag's passes */
const BACK = 0;
const FRONT = 1;
const JOURNEY = 2;

/** nothing to share: the rain is made of the climate */
export class RainKind implements LayerKind {
  readonly id = 'rain';
  readonly anchors: readonly Anchor[] = ['sky', 'air.back', 'air.front'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new RainLayer();
  }
}

class RainLayer implements Layer {
  /** the wind's slant as the rain follows it; NaN until the first frame, which takes it as it is */
  private slant = NaN;
  /** how many full-screen draws the last frame made (the legend) */
  private draws = 0;

  setup(): void {}
  build(): void {}
  dispose(): void {}

  frame(): void {
    this.draws = 0;
  }

  /** the slant it has eased to (capture/) */
  save(): number {
    return this.slant;
  }

  load(slant: number): void {
    this.slant = slant;
  }

  draw(at: Anchor, ctx: DrawCtx): void {
    if (ctx.climate.rain <= 0) return;
    if (at === 'sky') this.pass(ctx, ctx.p.rainFar, -1);
    else this.pass(ctx, ctx.p.rain, at === 'air.back' ? BACK : FRONT);
  }

  /** what fell on the forest that the journey's frame shows none of: `share` of the rain, over everything, on no
   * floor (the far streaks are drawn on with the background) */
  journey(ctx: DrawCtx, share: number): void {
    if (ctx.climate.rain <= 0 || share <= 0) return;
    this.pass(ctx, ctx.p.rain, JOURNEY, share);
  }

  private pass(ctx: DrawCtx, program: DrawCtx['p']['rain'], part: number, share = 1): void {
    const c = ctx.climate;
    const clock = ctx.clock;
    if (!this.draws) {
      // once a frame, at its first draw: the wind where the camera looks
      const wind = slantAt(c, ctx.view.x, FALL);
      const k = Number.isNaN(this.slant) || clock.gentle ? 1 : 1 - Math.exp(-clock.dt / SLANT_TIME);
      this.slant = k === 1 ? wind : this.slant + (wind - this.slant) * k;
    }
    const time = clock.gentle ? 0 : clock.time;
    const own = {
      uRain: c.rain * share,
      uSlant: this.slant,
      uRainTime: time % RAIN_WRAP,
      uCurtainTime: time,
      uMoving: clock.gentle ? 0 : 1,
    };
    program.use(ctx.common, part < 0 ? own : { ...own, uPart: part });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.TRIANGLES, 0, 3);
    this.draws++;
  }

  legend(): WireMaterial[] {
    return [{ name: 'rain.frag · full-screen (far, behind the trees, in front)', color: WIRE, tris: this.draws }];
  }

  /** the full-screen triangle's edges, as the sky's (along the screen's left and bottom borders and off screen) */
  wire(ctx: DrawCtx): void {
    if (!this.draws) return;
    ctx.p.wireScreen.use(null, { uColor: WIRE });
    ctx.gl.bindVertexArray(ctx.empty);
    ctx.gl.drawArrays(ctx.gl.LINE_LOOP, 0, 3);
  }
}
