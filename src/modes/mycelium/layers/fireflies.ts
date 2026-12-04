// Fireflies (mycelium/11-night) at `air.front`, nearer than every leaf: by night, on warm nights only (late spring
// through summer, none in rain or snow), drifting between the trunks over the floor, each flashing on its own beat.
// Nothing is built: firefly.vert makes six vertices a fly from gl_VertexID, its home across the world from the
// forest's own seed, its height over the floor from the slice's floor (floorat.glsl). They come out with the night as
// the climate turns to it; with reduced motion they hang still, glowing evenly.
import type { ClimateNow, RGB } from '../climate';
import { WORLD } from '../ground';
import type { Ground } from '../ground';
import { smoothstep } from '../ease';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';

/** how many across the world (11's 48 along every 3,400 units: about 20 in view), and their light */
const FLIES = 52;
const LIGHT: RGB = [0.85, 1, 0.38];
/** out from this much night on (dusk is 0.55: a few), all by full night */
const DUSK = 0.4;
/** their season, by the year (climate.ts YEAR: 0 summer … 3 winter, spring at 3.75): coming out from late spring,
 * once the crowns are green again (3.5) and the air has left winter's, all through summer, gone as the leaves turn.
 * From 3.4 they were out at 3.5, where a journey from winter lands: a winter night still, its snow lying (user, 4 Dec) */
const SPRING = [3.55, 3.85] as const;
const TURN = [0.8, 1.3] as const;
/** rain this hard keeps every fly down: a few out in a drizzle, none once the streaks show (layers/rain.ts); and snow
 * lying this deep, as long as it lies (the last of winter's melting into spring) */
const RAIN_DOWN = 0.3;
const PACK_DOWN = 0.2;
const WIRE: RGBA = [1, 1, 0.3, 0.9];

/** how much the flies are out in `now`: by the night, the season, not in rain (a few in a drizzle), in snow falling or
 * on snow lying */
export function fliesOut(now: ClimateNow): number {
  const y = now.year;
  const season = y >= 3 ? smoothstep(SPRING[0], SPRING[1], y) : 1 - smoothstep(TURN[0], TURN[1], y);
  const weather = (1 - smoothstep(0, RAIN_DOWN, now.rain)) * (1 - now.snow) * (1 - smoothstep(0, PACK_DOWN, now.pack));
  return smoothstep(DUSK, 1, now.night) * season * weather;
}

/** nothing to share: they are made of the climate and the floor */
export class FireflyKind implements LayerKind {
  readonly id = 'fireflies';
  readonly anchors: readonly Anchor[] = ['air.front'];
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new FireflyLayer();
  }
}

class FireflyLayer implements Layer {
  /** where their homes and beats come from: the forest's own (its ground's drift), so each forest has its own flies */
  private seed = 0;
  /** how much they were out in the last frame drawn (the legend and the wireframe draw only then) */
  private shown = 0;
  private span = [WORLD.x0, WORLD.x1 - WORLD.x0];

  setup(): void {}
  dispose(): void {}

  build(g: Ground): void {
    this.seed = g.drift[0] / 100;
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    this.shown = fliesOut(ctx.climate);
    if (this.shown <= 0) return;
    const gl = ctx.gl;
    ctx.p.firefly.use(ctx.common, this.values(ctx, { uFly: LIGHT, uShow: this.shown }));
    gl.bindVertexArray(ctx.empty);
    gl.drawArrays(gl.TRIANGLES, 0, FLIES * 6);
  }

  /** what firefly.vert needs to place them, with `own` */
  private values<T extends object>(ctx: DrawCtx, own: T): T & { uTime: number; uSeed: number; uSpan: number[] } {
    return { ...own, uTime: ctx.clock.gentle ? 0 : ctx.clock.time, uSeed: this.seed, uSpan: this.span };
  }

  legend(): WireMaterial[] {
    return [{ name: 'firefly.frag · fireflies', color: WIRE, tris: this.shown > 0 ? FLIES * 2 : 0 }];
  }

  /** each fly's quad as lines: firefly.vert's six vertices taken in pairs, its bottom and right edges and a diagonal */
  wire(ctx: DrawCtx): void {
    if (this.shown <= 0) return;
    const gl = ctx.gl;
    ctx.p.wireFly.use(ctx.common, this.values(ctx, { uColor: WIRE }));
    gl.bindVertexArray(ctx.empty);
    gl.drawArrays(gl.LINES, 0, FLIES * 6);
  }
}
