// MYCELIUM_'s wind: one field over the whole forest, the same here and in GLSL (shaders/wind.glsl), so a gust that
// shakes leaves loose on the CPU is the one that sways the crowns on the GPU, bends the ferns, quickens the flecks and
// slants the rain. Pure and DOM-free.
//
// The climate says how strong the wind is and where it blows (climate.ts: ClimateNow.wind.breeze, .gust, .dir; storm
// words raise them), and keeps the wind's clock with its other clocks (windTime, and windDrift, how far the breeze has
// carried what floats in the air; stepWind steps both, stepClimate calls it, reduced motion stops it). This file is
// the field's shape on that clock: gusts roll through the forest from upwind at GUST_SPEED, a few seconds of sharp
// peak every so often (mycelium/02-falling-leaves' gusts, made to look right with falling leaves and swaying crowns),
// riding a slow swell that also lifts and lulls the breeze. The clock runs faster in a stronger breeze, so in a storm
// the gusts come more often and roll through faster.
//
// The GLSL reads the same climate from uniforms filled once a frame (windOf), and the tuning below as #defines
// (WIND_DEFINES, put ahead of every stage by shaders/index.ts). The formula's shape is written out on both sides;
// test/wind.test.ts reads wind.glsl's functions and holds them to these.
import type { ClimateNow } from './climate';

/** what the field reads of the climate */
export type WindNow = Pick<ClimateNow, 'wind' | 'windTime'>;

/** the wind a calm climate blows (climate.ts): the clock runs at real time in its breeze, BREEZE and GUST are tuned
 * at it */
export const CALM_WIND = { breeze: 0.3, gust: 0.5 } as const;
/** view units a second the air moves at per unit of breeze: 9 in the calm one, as 02's falling leaves were tuned */
export const BREEZE = 30;
/** what a gust adds at its peak per unit of gustAt: 55 at the calm one's peak (gustAt 0.5) */
export const GUST = 110;
/** how fast gusts roll through the forest: view units per second of the wind's clock (a second in a calm breeze) */
export const GUST_SPEED = 260;
/** how far the slow swell lifts and lulls the breeze, either way: 0.7 … 1.3 of it */
export const SWELL = 0.3;
/** how fast something standing in the wind rocks (radians per second of the wind's clock), and its quicker
 * overtone, which takes over in a gust */
export const ROCK = 1.5;
export const OVERTONE = 2.3;
/** swayAt: how far the breeze and a full gust lean something over, and how wide it rocks about that, in a lull and
 * more in a full gust */
export const SWAY = { breeze: 0.25, gust: 0.55, rock: 0.1, rockGust: 0.15 } as const;

/** a number as a GLSL float literal */
const glslFloat = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** the tuning above as the GLSL's #defines (shaders/index.ts puts them ahead of every stage) */
export const WIND_DEFINES: readonly string[] = Object.entries({
  WIND_BREEZE: BREEZE,
  WIND_GUST: GUST,
  WIND_GUST_SPEED: GUST_SPEED,
  WIND_SWELL: SWELL,
  WIND_ROCK: ROCK,
  WIND_OVERTONE: OVERTONE,
  WIND_SWAY_BREEZE: SWAY.breeze,
  WIND_SWAY_GUST: SWAY.gust,
  WIND_SWAY_ROCK: SWAY.rock,
  WIND_SWAY_ROCK_GUST: SWAY.rockGust,
}).map(([k, v]) => `#define ${k} ${glslFloat(v)}`);

/** how fast the wind's clock runs: 1 in a calm breeze, three times that in a full storm's */
export function windRate(now: Pick<ClimateNow, 'wind'>): number {
  return now.wind.breeze / CALM_WIND.breeze;
}

/** how fast gusts roll through the forest now, view units a real second, downwind (while it blows one way) */
export function gustSpeed(now: Pick<ClimateNow, 'wind'>): number {
  return GUST_SPEED * windRate(now);
}

/** the wind's clock dt seconds on, and how far its breeze carried the air. Only the climate calls it (stepClimate),
 * never with reduced motion: then the field stands still */
export function stepWind(now: Pick<ClimateNow, 'wind' | 'windTime' | 'windDrift'>, dt: number): void {
  now.windTime += dt * windRate(now);
  now.windDrift += dt * now.wind.dir * BREEZE * now.wind.breeze;
}

/** the wind's clock as it reaches x: what passes x = 0 now reaches x a while later downwind, was there a while ago
 * upwind */
function clockAt(now: WindNow, x: number): number {
  return now.windTime - (now.wind.dir * x) / GUST_SPEED;
}

/** the slow swell at x, 0 … 1 (0.5 on average): gusts peak higher on it, the breeze blows harder */
export function swellAt(now: WindNow, x: number): number {
  const t = clockAt(now, x);
  return 0.5 + 0.5 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1.3);
}

/** how strong the gust at x is now, 0 … wind.gust (0.5 at a calm gust's peak, 1 at a full storm's) */
export function gustAt(now: WindNow, x: number): number {
  const t = clockAt(now, x);
  const g = Math.max(0, Math.sin(t * 0.61 + 2 * Math.sin(t * 0.17))) * swellAt(now, x);
  return now.wind.gust * g * g;
}

/** the wind at x now: view units a second, + to the right; what carries a falling leaf or a snowflake */
export function windAt(now: WindNow, x: number): number {
  const breeze = BREEZE * now.wind.breeze * (1 - SWELL + 2 * SWELL * swellAt(now, x));
  return now.wind.dir * (breeze + GUST * gustAt(now, x));
}

/**
 * How far something standing in the wind at x leans now, + to the right: about -1 … 1 (calm within about ±0.5). The
 * breeze and the gust push it downwind, and it rocks about that, wider and quicker in a gust. `phase` is its own
 * (a hash of its place or its id), so neighbours don't rock in step; a consumer scales it to its own reach.
 */
export function swayAt(now: WindNow, x: number, phase: number): number {
  const t = clockAt(now, x);
  const g = gustAt(now, x);
  const rock = (0.75 - 0.35 * g) * Math.sin(t * ROCK + phase) + (0.25 + 0.35 * g) * Math.sin(t * ROCK * OVERTONE + 1.7 * phase);
  return now.wind.dir * (SWAY.breeze * now.wind.breeze + SWAY.gust * g) + (SWAY.rock + SWAY.rockGust * g) * rock;
}

/** the slant of something falling at `fall` view units a second through the wind at x: view units sideways (+ right)
 * per unit down. In the wind's own units: rain falls fast and slants little, a snowflake drifts */
export function slantAt(now: WindNow, x: number, fall: number): number {
  return windAt(now, x) / fall;
}

/** the wind's uniforms (shaders/wind.glsl), by name */
export interface WindUniforms {
  uWindTime: number;
  uWindDir: number;
  uWindBreeze: number;
  uWindGust: number;
  uWindDrift: number;
}

/** the wind's uniforms for `now`, into `out` (the renderer's shared uniforms), once a frame */
export function windOf(now: ClimateNow, out: WindUniforms): void {
  out.uWindTime = now.windTime;
  out.uWindDir = now.wind.dir;
  out.uWindBreeze = now.wind.breeze;
  out.uWindGust = now.wind.gust;
  out.uWindDrift = now.windDrift;
}
