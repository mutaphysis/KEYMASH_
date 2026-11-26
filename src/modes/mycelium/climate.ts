// MYCELIUM_'s climate: the season, the time of day, the sun, the wind and the weather of a text, in one place.
// Features react to it, none owns a part of it: the air's colours are composed here (season, then time of day, then
// rain or snow, then fog), so a snowy night or a rainy autumn dusk is one sum instead of the last writer winning.
// Pure and DOM-free. readClimate gives the text's targets; the renderer keeps a ClimateNow and eases it toward them
// (stepClimate), and fills every shader's shared uniforms from it (airOf, env.glsl).
import type { World } from './world';

export type RGB = [number, number, number];

/** what a text asks for: targets, the renderer eases toward them */
export interface Climate {
  /** the forest's season, 0 summer … 3 winter (crown.ts). The crown draws it; readClimate may move it (snow brings
   * winter), and only readClimate: everything after the climate stage reads it from here */
  season: number;
  /** 0 day … 1 night (dusk about 0.55) */
  night: number;
  /** the sun: how strong (0 overcast … 1 a clear day), how far its light leans right per unit down, how warm (0 a
   * white noon … 1 a golden evening) */
  sun: { strength: number; slant: number; warmth: number };
  /** the wind: a steady breeze and how strong its gusts get, 0 … 1 */
  wind: { breeze: number; gust: number };
  /** what falls, 0 … 1 each; at most one of the two is above 0 */
  rain: number;
  snow: number;
  /** ground fog, 0 none … 1 thick */
  fog: number;
}

/** what the forest has come to so far: the targets eased, and what weather leaves behind */
export interface ClimateNow extends Climate {
  /** how wet the surfaces are, how deep the rain has soaked into the soil (view units), how deep snow lies (0 … 1) */
  wet: number;
  soak: number;
  pack: number;
  /** the wind's clock (seconds): gusts roll through the forest on it, faster in a gust (env.glsl gustAt) */
  windTime: number;
}

/** a still, dry summer day: the climate every forest had before the climate existed */
export const CALM: Climate = {
  season: 0,
  night: 0,
  sun: { strength: 1, slant: 0.35, warmth: 0.3 },
  wind: { breeze: 0.3, gust: 0.5 },
  rain: 0,
  snow: 0,
  fog: 0,
};

/** the climate of a text. Phase 0: calm, in the crown's season */
export function readClimate(w: World, season: number): Climate {
  void w;
  return { ...CALM, sun: { ...CALM.sun }, wind: { ...CALM.wind }, season };
}

/** a ClimateNow standing at `c` already (a first forest, or reduced motion) */
export function settled(c: Climate): ClimateNow {
  return { ...c, sun: { ...c.sun }, wind: { ...c.wind }, wet: 0, soak: 0, pack: 0, windTime: 0 };
}

/** `now` dt seconds on toward `goal`; with reduced motion it is there at once and the wind's clock stands still.
 * Phase 0: it jumps */
export function stepClimate(now: ClimateNow, goal: Climate, dt: number, gentle: boolean): void {
  Object.assign(now, { ...goal, sun: { ...goal.sun }, wind: { ...goal.wind } });
  if (!gentle) now.windTime += dt;
}

/** the air's colours every shader shares (env.glsl): the sky high up and at the floor, the key light, its tint on
 * everything lit, the soil's darkness deep down. Straight colour, 0 … 1 */
export interface Air {
  skyHigh: RGB;
  skyLow: RGB;
  light: RGB;
  tint: RGB;
  deep: RGB;
}

/** neutral daylight; the assets carry no mood of their own, so this is where it changes */
export const AIR: Air = {
  skyHigh: [0.33, 0.37, 0.3],
  skyLow: [0.7, 0.71, 0.6],
  light: [1, 0.93, 0.78],
  tint: [1, 0.98, 0.94],
  deep: [0.035, 0.03, 0.025],
};

/** the air for `now`, copied into `out`'s arrays in place (the renderer's shared uniforms hold them). Phase 0:
 * daylight whatever the climate */
export function airOf(now: ClimateNow, out: Air): void {
  void now;
  for (const k of ['skyHigh', 'skyLow', 'light', 'tint', 'deep'] as const) for (let i = 0; i < 3; i++) out[k][i] = AIR[k][i]!;
}
