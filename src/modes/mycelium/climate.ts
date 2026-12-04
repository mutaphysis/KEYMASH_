// MYCELIUM_'s climate: the season, the time of day, the sun, the wind and the weather, in one place. Features react
// to it, none owns a part of it: the air's colours are composed here (season, then time of day, then the weather,
// then fog), so a snowy night or a rainy autumn dusk is one sum instead of the last writer winning. Pure and DOM-free.
//
// The climate is a small simulation, and the session's, not a forest's:
// - A climate has a state (the year, the time of day, the weather, the text's chill, a seed) and values (the season,
//   night, sun, wind, rain, snow, fog, cloud: what features read). The values always come from the state (derive),
//   so a feature never sets one on its own.
// - The words set the state a text starts in (readClimate). A text naming no weather is CALM in the crown's season.
// - The renderer keeps a ClimateNow (settled) and steps it every frame (stepClimate) toward the goal, the climate its
//   text's words read. While the goal stays the same, the simulation runs on: the day turns, the year turns, the
//   weather moves from spell to spell, rain wets and soaks, snow piles up, each at its rate in ClimateRates. An edit
//   whose words read a different climate re-targets: the state eases to the new goal's (forward in time: from noon to
//   the morning goes on through the night), then the simulation runs on from there. An edit that changes no climate
//   word changes nothing, so typing never resets the sky.
// - The forest runs at CLIMATE_RATES (CLOCK: a day in five minutes, a spell of weather about every 40 s, what the
//   weather leaves building up and wearing off), but the year stands: it moves on with the forest instead, half a
//   season a journey (JOURNEY_SEASON, passYear), so eight journeys make a year. RATES, every rate 0, is a forest
//   standing still (the perf harness, tests).
// - A push (ClimatePush) bends the weather for a while over the sky's own, eased in and out (the transition director's
//   fog while travelling to a new slice of forest). The goal and the simulation underneath go on unchanged.
// - Moving to a new slice of forest keeps the climate running (enterSlice); the new slice's world reads the live
//   climate (climateOf).
// Deterministic: the same goal, start state and steps give the same climate, from the text's own seed.
import { mulberry32 } from '../../lang/rng';
import type { Effect } from './lexicon';
import { CALM_WIND, stepWind } from './wind';
import type { World } from './world';

export type RGB = [number, number, number];

/** the sky's weather: what a spell of it brings (the simulation turns from one spell to the next) */
export interface Weather {
  /** cloud cover, 0 clear … 1 overcast (the sun all but out) */
  cloud: number;
  /** how hard it falls, 0 … 1, and whether as snow (else rain): one kind of fall at a time */
  fall: number;
  snows: boolean;
  /** 0 … 1: a storm drives the fall harder and blows strong gusts */
  storm: number;
  /** ground fog that lies all day, 0 … 1 */
  fog: number;
  /** how much of the morning's mist (DAY) this weather lets form, 0 … 1: under a sky named clear or sunny none */
  mist: number;
  /** where the wind blows: 1 to the right (from the left) … -1 to the left. The text's own, like its seed, and kept
   * from spell to spell; a turn eases through 0: the wind dies down and comes back from the other side */
  dir: number;
}

/** a climate: its state, what the simulation moves, and its values, what features read (derived from the state) */
export interface Climate {
  /** where in the year, 0 … 4 around: 0 summer, 1 turning, 2 the peak of autumn, 3 winter, from 3.5 spring's fresh
   * green. The crown draws `season`, which follows it */
  year: number;
  /** the time of day, 0 … 1 around: 0 midnight, about 0.25 sunrise, 0.5 noon, about 0.75 sunset */
  day: number;
  weather: Weather;
  /** how cold the text says it is, 0 … 1: a chill brings winter when no season is named (readClimate). What falls is
   * snow in winter only (snowy): a cold text with the year running snowed all summer (user, 30 Nov) */
  cold: number;
  /** the simulation's seed: the text's own, so two texts naming the same weather part ways once it moves */
  seed: number;

  /** the forest's season, 0 summer … 3 winter (crown.ts), from `year` (seasonOf). The crown draws it; snow, cold and
   * winter words bring winter, season words choose it; everything after the climate stage reads it from here */
  season: number;
  /** 0 day … 1 night (dusk about 0.55) */
  night: number;
  /** the key light (the moon's at night): how strong (0 none … 1 a clear day), how far it leans right per unit down
   * (negative: left, the morning's), how warm (0 a white noon … 1 a golden evening) */
  sun: { strength: number; slant: number; warmth: number };
  /** the wind: a steady breeze and how strong its gusts get, 0 … 1, and where it blows (Weather.dir). wind.ts makes
   * the one field of it every feature reads */
  wind: { breeze: number; gust: number; dir: number };
  /** what falls, 0 … 1 each; at most one of the two is above 0 */
  rain: number;
  snow: number;
  /** ground fog, 0 none … 1 thick: the weather's, or the morning's mist */
  fog: number;
  /** cloud cover, 0 clear … 1 overcast */
  cloud: number;
}

/** what the forest has come to so far: the state stepped on, its values (pushed, if a push is on), and what the
 * weather leaves behind */
export interface ClimateNow extends Climate {
  /** how wet the surfaces are, how deep the rain has soaked into the soil (view units), how deep snow lies (0 … 1) */
  wet: number;
  soak: number;
  pack: number;
  /** the wind's clock (seconds): gusts roll through the forest on it, faster in a stronger wind; and how far its
   * breeze has carried what floats in the air (view units, + right). wind.ts steps both (stepWind) and reads them */
  windTime: number;
  windDrift: number;
  /** the goal's state it last set out for, a copy: a goal that differs is an edit's, and re-targets */
  aim: { year: number; day: number; cold: number; weather: Weather };
  /** on its way to `aim` after a re-target; the clocks wait until it is there */
  easing: boolean;
  /** what the current spell of weather brings: the weather turns toward it */
  spell: Weather;
  /** seconds until the next spell; Infinity while the weather stands still */
  spellLeft: number;
  /** the simulation's random state (mulberry32's), from the seed */
  rng: number;
  /** the push: how far it is blended in (0 … 1), what it pushes toward and how fast it eases (ClimatePush) */
  pushed: number;
  pushWeather: Partial<Weather>;
  pushEase: number;
}

/** how fast the climate moves on its own, per second; 0 stands still. Accumulations approach the level the weather
 * leaves (wetLevel and the like) at their rate, exponentially */
export interface ClimateRates {
  /** days per second (1 / 600: a day in ten minutes) */
  day: number;
  /** seasons per second (four make a year) */
  year: number;
  /** spells of weather per second, on average */
  weather: number;
  /** surfaces wetting in rain and drying after it */
  wet: number;
  /** the rain soaking down into the soil and draining */
  soak: number;
  /** snow piling up while it snows and melting in rain or out of winter */
  pack: number;
}

/** a forest that stands still (the perf harness, tests) */
export const RATES: ClimateRates = { day: 0, year: 0, weather: 0, wet: 0, soak: 0, pack: 0 };

/** how long the climate's clocks take: a day and a season in minutes (a season only in the debug menu: the year moves
 * with the journeys), a spell of weather in seconds on average (user, 2 Dec: the debug clock's speeds, to be tuned) */
export const CLOCK = { day: 5, season: 3, spell: 40 } as const;

/** how fast the forest's climate moves on its own: the day, the weather's spells and what they leave; the year stands,
 * the journeys move it (JOURNEY_SEASON) */
export const CLIMATE_RATES: ClimateRates = {
  day: 1 / (CLOCK.day * 60),
  year: 0,
  weather: 1 / CLOCK.spell,
  wet: 0.2,
  soak: 0.05,
  pack: 0.1,
};

/** how far the year moves on with each journey to the next slice, in seasons: half a season, so eight journeys make a
 * year (user, 2 Dec). An edit's journey moves none: its words say the season */
export const JOURNEY_SEASON = 0.5;

/** a push on the weather over the sky's own, for a while (fog rising thick while travelling, then clearing). Pass it
 * to stepClimate every frame it should hold; its weight eases in and out, and with no push it eases out. Its weather
 * is kept by reference until the next push, so it has something to ease out of */
export interface ClimatePush {
  /** what it pushes toward; what it leaves out follows the sky */
  weather: Partial<Weather>;
  /** how far in, 0 … 1: 1 all the way, 0 released */
  weight: number;
  /** seconds, above 0: the blend's time constant both ways (PUSH_EASE if omitted) */
  ease?: number;
}

/** the time of day each time word starts the day at; with none named, the afternoon */
export const TIMES = { night: 0, dusk: 0.76, morning: 0.3, noon: 0.5 } as const;
export const AFTERNOON = 0.58;
/** where in the year each season word starts it. Spring has no crown of its own: late spring, fresh summer green */
export const YEAR = { spring: 3.75, summer: 0, autumn: 2, winter: 3 } as const;
/** from here on in the year the crown is fresh green again (seasonOf) */
const SPRING_GREEN = 3.5;
/** from this crown season on it is winter: rain falls as snow */
const WINTER_FROM = 2.5;
/** a named weather's strength: this much named once, more the more often (lexicon: Words.strength) */
const NAMED = 0.4;
/** named weather covers the sky at least this much, and full cover takes this share of the sun: "weather beats sun" */
const CLOUDED = 0.8;
const OVERCAST = 0.9;
/** a storm falls at least this hard */
const STORM_FALL = 0.85;
/** the calm wind (wind.ts tunes its field at it), and what a full storm adds */
const WIND = CALM_WIND;
const STORM_WIND = { breeze: 0.6, gust: 0.5 };
/** snow falling at least this hard keeps the pack from melting */
const HOLD = 0.15;
/** how deep full rain soaks into the soil, in view units (about a quarter metre) */
const SOAK_DEPTH = 240;
/** seconds: a re-target's time constant (it is there in about five), and a push's if it names none */
const EASE = 0.7;
export const PUSH_EASE = 1.5;
/** closer than this, an ease is there and snaps (a thousandth of a day, of a season, of a weather's range) */
const SETTLE = 1e-3;
/** the share of an average spell the weather takes to turn into the next one (its time constant) */
const TURN = 0.15;

/** the air's colours every shader shares (env.glsl): the sky high up and at the floor, the key light, its tint on
 * everything lit, the soil's darkness deep down. Straight colour, 0 … 1. The tint is the day's light (its season, its
 * weather, its fog) at night too: lit() turns the key light to MOON by `night` itself, so no table holds the moon */
export interface Air {
  skyHigh: RGB;
  skyLow: RGB;
  light: RGB;
  tint: RGB;
  deep: RGB;
}

/** an Air's colours, by name: what lerpAir and mixAir step through (here, before the tables read with them) */
const AIR_PARTS = ['skyHigh', 'skyLow', 'light', 'tint', 'deep'] as const;

/** neutral daylight, the air before the climate had seasons: what the renderer's air holds before its first frame,
 * and the soil's darkness deep down, which every season keeps (the assets carry no mood of their own) */
export const AIR: Air = {
  skyHigh: [0.33, 0.37, 0.3],
  skyLow: [0.7, 0.71, 0.6],
  light: [1, 0.93, 0.78],
  tint: [1, 0.98, 0.94],
  deep: [0.035, 0.03, 0.025],
};

/** the moon's light against the day's (11's night tint over the day's): by night lit() (env.glsl) turns the key
 * light to it, dim and blue-grey */
export const MOON: RGB = [0.34, 0.42, 0.6];

/** what env.glsl takes from the climate besides the air and the wind, by the shared uniforms' names: lit()'s, and
 * where the key light comes from and how warm it is (the sun's flecks: shaders/fleck.glsl) and the fog, which the
 * sky's glow and mist read (shaders/sky.glsl) */
export interface LitUniforms {
  uNight: number;
  uWet: number;
  uSoak: number;
  uPack: number;
  uSunStrength: number;
  uSunDir: [number, number];
  uSunWarmth: number;
  uFog: number;
}

/** env.glsl's uniforms for `now`, into `out` (the renderer's shared uniforms; uSunDir in place). Calm, they leave
 * every surface as it always was: no night, dry, bare. The wind's clock, which its drops and sheen move on, comes with
 * the wind's (wind.ts windOf) */
export function litOf(now: ClimateNow, out: LitUniforms): void {
  out.uNight = now.night;
  out.uWet = now.wet;
  out.uSoak = now.soak;
  out.uPack = now.pack;
  out.uSunStrength = now.sun.strength;
  sunDir(now.sun.slant, out.uSunDir);
  out.uSunWarmth = now.sun.warmth;
  out.uFog = now.fog;
}

/** where the key light comes from, a unit vector toward it, into `out`: light leaning right by `slant` per unit down
 * comes from up and to the left (the afternoon's), a negative slant from the right (the morning's) */
export function sunDir(slant: number, out: [number, number]): void {
  const l = Math.hypot(slant, 1);
  out[0] = -slant / l;
  out[1] = 1 / l;
}

/** whether `now` brings any weather to the surfaces (night, wet, snow): the frame then draws with the lit programs'
 * weather variants (shaders/index.ts, withWeather), else with the plain ones, which cost nothing extra */
export function weathered(now: ClimateNow): boolean {
  return now.night > 0 || now.wet > 0 || now.pack > 0;
}

/** a moment of the day: how dark, the key light, the morning's mist, and the air it mixes in (by `mix`) */
export interface DayKey {
  at: number;
  night: number;
  strength: number;
  slant: number;
  warmth: number;
  mist: number;
  air: Air;
  mix: number;
}

/** the time of day's airs (mycelium/11-night's night, the hours between after it). Night: the sky a deep blue, a
 * little lighter high up (through the canopy's gaps) than the dark air at the floor, so the crowns stand against it;
 * the soil's darkness a little deeper and bluer than by day (11's near black left the cut face all black: user, 29
 * Nov). Its tint stays neutral: lit() turns the key light to MOON by `night` itself, and a
 * neutral tint keeps the season's colour out of the moonlight (11's night tint is AIR's times MOON) */
const NIGHT_AIR: Air = {
  skyHigh: [0.1, 0.13, 0.2],
  skyLow: [0.035, 0.045, 0.075],
  light: [0.35, 0.45, 0.7],
  tint: AIR.tint,
  deep: [0.02, 0.024, 0.034],
};
/** before sunrise: still dark high up, a rose-grey glow low down where the sun will come */
const DAWN_AIR: Air = {
  skyHigh: [0.16, 0.17, 0.26],
  skyLow: [0.38, 0.32, 0.36],
  light: [0.95, 0.62, 0.5],
  tint: [1, 0.9, 0.86],
  deep: [0.012, 0.012, 0.016],
};
/** the morning: pale and a little cool */
const MORNING_AIR: Air = {
  skyHigh: [0.3, 0.36, 0.36],
  skyLow: [0.74, 0.77, 0.74],
  light: [1, 0.95, 0.86],
  tint: [0.98, 0.98, 1],
  deep: AIR.deep,
};
/** the late afternoon: the light lower, golden */
const LATE_AIR: Air = {
  skyHigh: [0.34, 0.32, 0.2],
  skyLow: [0.82, 0.7, 0.46],
  light: [1, 0.82, 0.5],
  tint: [1.05, 0.95, 0.8],
  deep: AIR.deep,
};
/** dusk: an orange glow low down under a sky going blue, the light warm and dim */
const DUSK_AIR: Air = {
  skyHigh: [0.16, 0.15, 0.22],
  skyLow: [0.62, 0.4, 0.28],
  light: [1, 0.6, 0.32],
  tint: [1.05, 0.82, 0.65],
  deep: [0.02, 0.016, 0.014],
};
/** the blue hour after sunset, almost night */
const BLUE_AIR: Air = {
  skyHigh: [0.08, 0.1, 0.18],
  skyLow: [0.12, 0.13, 0.2],
  light: [0.4, 0.45, 0.7],
  tint: AIR.tint,
  deep: [0.006, 0.006, 0.01],
};

/** the day, keyed around from midnight; between keys it mixes neighbours, each key's air in by its `mix` over the
 * season's. At night the light is the moon's. Noon and the afternoon mix in none, so the afternoon is today's calm
 * day exactly (CALM): its air, and its pictures, are the season's to the bit */
export const DAY: readonly DayKey[] = [
  { at: 0, night: 1, strength: 0.25, slant: 0.2, warmth: 0, mist: 0, air: NIGHT_AIR, mix: 1 },
  { at: 0.21, night: 0.75, strength: 0.2, slant: -1.2, warmth: 0.6, mist: 0.5, air: DAWN_AIR, mix: 0.9 },
  { at: TIMES.morning, night: 0.12, strength: 0.7, slant: -0.8, warmth: 0.15, mist: 0.6, air: MORNING_AIR, mix: 0.4 },
  { at: 0.4, night: 0, strength: 0.95, slant: -0.35, warmth: 0.1, mist: 0, air: AIR, mix: 0.1 },
  { at: TIMES.noon, night: 0, strength: 1, slant: 0.1, warmth: 0, mist: 0, air: AIR, mix: 0 },
  { at: AFTERNOON, night: 0, strength: 1, slant: 0.35, warmth: 0.3, mist: 0, air: AIR, mix: 0 },
  { at: 0.7, night: 0.1, strength: 0.85, slant: 0.8, warmth: 0.6, mist: 0, air: LATE_AIR, mix: 0.3 },
  { at: TIMES.dusk, night: 0.55, strength: 0.5, slant: 1.2, warmth: 1, mist: 0, air: DUSK_AIR, mix: 0.8 },
  { at: 0.86, night: 0.9, strength: 0.3, slant: 0.6, warmth: 0.3, mist: 0, air: BLUE_AIR, mix: 1 },
];

/** the season's air (mycelium/09-farwoods-v2, after the research prototype's themes): summer green-gold, the turn
 * amber, autumn's peak rust, winter a cool grey. The sky, the far woods and the haze of every tree further back fade
 * into it; its tint is the key light on everything lit. The soil's darkness stays AIR's */
const SUMMER_AIR: Air = {
  skyHigh: [0.2, 0.26, 0.14],
  skyLow: [0.62, 0.69, 0.43],
  light: [0.92, 0.95, 0.64],
  tint: [1, 1, 0.9],
  deep: AIR.deep,
};
const TURNING_AIR: Air = {
  skyHigh: [0.32, 0.29, 0.15],
  skyLow: [0.78, 0.68, 0.41],
  light: [0.98, 0.86, 0.54],
  tint: [1.03, 0.97, 0.84],
  deep: AIR.deep,
};
const AUTUMN_AIR: Air = {
  skyHigh: [0.4, 0.28, 0.16],
  skyLow: [0.8, 0.6, 0.37],
  light: [0.97, 0.76, 0.47],
  tint: [1.05, 0.95, 0.8],
  deep: AIR.deep,
};
const WINTER_AIR: Air = {
  skyHigh: [0.23, 0.25, 0.29],
  skyLow: [0.64, 0.67, 0.7],
  light: [0.92, 0.91, 0.86],
  tint: [0.96, 0.98, 1.02],
  deep: AIR.deep,
};
/** 09 had no spring (its seasons were the crown's, which has none). Late spring, where the crown is fresh green
 * again: summer's air a third of the way back toward winter's, so the green comes in under a light still cool and
 * pale, and the year runs winter → spring → summer without a jump */
const SPRING_CHILL = 1 / 3;

/** a from a to b, f of the way, as a new Air */
function between(a: Air, b: Air, f: number): Air {
  const out: Air = { skyHigh: [0, 0, 0], skyLow: [0, 0, 0], light: [0, 0, 0], tint: [0, 0, 0], deep: [0, 0, 0] };
  lerpAir(out, a, b, f);
  return out;
}

/** the season's air, keyed around the year (Climate.year): between keys it mixes neighbours, spring back into summer
 * across the turn of the year. The year turns while a forest stands, so the air is read every frame (airOf), never
 * baked into a forest */
export const SEASON_AIR: readonly { at: number; air: Air }[] = [
  { at: YEAR.summer, air: SUMMER_AIR },
  { at: 1, air: TURNING_AIR },
  { at: YEAR.autumn, air: AUTUMN_AIR },
  { at: YEAR.winter, air: WINTER_AIR },
  { at: YEAR.spring, air: between(SUMMER_AIR, WINTER_AIR, SPRING_CHILL) },
];

/** what a cover of cloud, rain or snow falling does to the air at full strength (mycelium/12-rain's overcast,
 * 17-snow's pale air): `grey` how far its colours drain toward a cool grey as bright as they are (OVERCAST_GREY), then
 * each part scaled: the sky (`sky`), the light's glow (`light`: the sun is behind the cloud), the key light on
 * everything (`tint`). Rain dims them; snow lights the sky (low cloud, lit from below by the white ground and the
 * flakes in the air), up to white at most. Relative, not an air to mix toward: a rainy dusk stays a dusk and a snowy
 * night a night, where a daylight overcast mixed in would light them up. Cloud and what falls from it stack; the
 * soil's darkness stays */
export interface Overcast {
  grey: number;
  sky: number;
  light: number;
  tint: number;
}
export const OVERCAST_AIR: { cloud: Overcast; rain: Overcast; snow: Overcast } = {
  cloud: { grey: 0.55, sky: 0.94, light: 0.65, tint: 0.9 },
  rain: { grey: 0.5, sky: 0.92, light: 0.85, tint: 0.94 },
  snow: { grey: 0.6, sky: 1.35, light: 0.95, tint: 1.03 },
};
/** the grey an overcast drains toward, against plain grey: a little blue (the light through cloud) */
export const OVERCAST_GREY: RGB = [0.94, 0.98, 1.04];

/** `air` under overcast `o` at strength w (0 none … 1 full): its colours drained toward OVERCAST_GREY, scaled, never
 * past white. None: as it is, to the bit */
function overcast(air: Air, o: Overcast, w: number): void {
  if (w <= 0) return;
  const parts = [
    ['skyHigh', o.sky],
    ['skyLow', o.sky],
    ['light', o.light],
    ['tint', o.tint],
  ] as const;
  for (const [k, dim] of parts) {
    const c = air[k];
    const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const f = 1 - (1 - dim) * w;
    for (let i = 0; i < 3; i++) {
      const v = (c[i]! + (l * OVERCAST_GREY[i]! - c[i]!) * o.grey * w) * f;
      // brightened (snow) never past white; dimmed as it comes (a warm tint over 1 stays)
      c[i] = f > 1 ? Math.min(1, v) : v;
    }
  }
}

/** the air in a thick fog (mycelium/20-groundfog, which paled the sky alone): the light scattered all through it, so
 * the sky high up and at the floor turn pale, the light's glow and the key light softer, whiter and a little cooler.
 * The soil's darkness stays AIR's. Mixed in by how thick the fog lies, FOG_THICK of the way at most: a white morning
 * still keeps something of its season */
export const FOG_AIR: Air = {
  skyHigh: [0.6, 0.62, 0.56],
  skyLow: [0.82, 0.81, 0.72],
  light: [0.93, 0.92, 0.86],
  tint: [0.94, 0.95, 0.95],
  deep: AIR.deep,
};
export const FOG_THICK = 0.35;

/** the kinds of weather the simulation moves between */
export type Spell = 'clear' | 'cloud' | 'fog' | 'fall' | 'storm';

/** what each spell brings; whether a fall is snow is decided when it starts (in winter), and again as the year crosses
 * winter's edge (run). The wind keeps blowing
 * where it blew: a spell brings no direction of its own */
export const SPELLS: Record<Spell, Omit<Weather, 'dir'>> = {
  clear: { cloud: 0, fall: 0, snows: false, storm: 0, fog: 0, mist: 1 },
  cloud: { cloud: 0.85, fall: 0, snows: false, storm: 0, fog: 0, mist: 0.5 },
  fog: { cloud: 0.8, fall: 0, snows: false, storm: 0, fog: 0.75, mist: 1 },
  fall: { cloud: 0.9, fall: 0.6, snows: false, storm: 0, fog: 0, mist: 0.3 },
  storm: { cloud: 1, fall: 0.95, snows: false, storm: 0.9, fog: 0, mist: 0 },
};

/** how long each spell lasts against the average (storms blow over quickly) */
const SPELL_LENGTH: Record<Spell, number> = { clear: 1.4, cloud: 1, fog: 0.6, fall: 0.8, storm: 0.35 };

/** from each spell, how likely each next one is (weights): fog lifts into clear or cloud, a storm calms into rain */
export const NEXT: Record<Spell, Record<Spell, number>> = {
  clear: { clear: 0, cloud: 5, fog: 2, fall: 1, storm: 0.3 },
  cloud: { clear: 4, cloud: 0, fog: 1, fall: 4, storm: 1 },
  fog: { clear: 4, cloud: 3, fog: 0, fall: 1, storm: 0 },
  fall: { clear: 1, cloud: 4, fog: 1, fall: 0, storm: 1.5 },
  storm: { clear: 1, cloud: 3, fog: 0, fall: 3, storm: 0 },
};

/** the segment of a keyed table around x: keys i and j, f of the way from i to j. Keys ascend from 0, around `period` */
const SEG = { i: 0, j: 0, f: 0 };

/** the crown's season at a point in the year: summer to winter as it is, spring winter's until it turns fresh green */
export function seasonOf(year: number): number {
  return year < SPRING_GREEN ? Math.min(year, 3) : 0;
}

/** whether what falls is snow: in winter, and only then (a text's chill brings winter instead, readClimate) */
function snowy(year: number): boolean {
  return seasonOf(year) >= WINTER_FROM;
}

/** what a climate's state may be changed to (the debug menu's overrides): the time, the season, the chill, the weather */
export interface ClimateChange {
  year?: number;
  day?: number;
  cold?: number;
  weather?: Partial<Weather>;
}

/** `c` with `change` in its state, as a new climate, its values derived */
export function climateWith(c: Climate, change: ClimateChange): Climate {
  return climate(change.year ?? c.year, change.day ?? c.day, { ...c.weather, ...change.weather }, change.cold ?? c.cold, c.seed);
}

/** a climate standing in this state, its values derived */
function climate(year: number, day: number, weather: Weather, cold: number, seed: number): Climate {
  const c: Climate = {
    year,
    day,
    weather,
    cold,
    seed,
    season: 0,
    night: 0,
    sun: { strength: 0, slant: 0, warmth: 0 },
    wind: { breeze: 0, gust: 0, dir: 0 },
    rain: 0,
    snow: 0,
    fog: 0,
    cloud: 0,
  };
  derive(c, weather);
  return c;
}

/** a still, dry summer afternoon: the climate every forest had before the climate existed */
export const CALM: Climate = climate(YEAR.summer, AFTERNOON, { ...SPELLS.clear, dir: 1 }, 0, 0);

const TIME_WORDS = ['night', 'dusk', 'morning', 'noon'] as const;
const SEASON_WORDS = ['spring', 'summer', 'autumn', 'winter'] as const;
const WEATHER_WORDS: readonly Effect[] = ['cloud', 'fog', 'rain', 'storm', 'snow'];

/** the climate a text starts in, `season` the crown's (crown.ts). Its words decide (lexicon.ts, and the rules
 * there):
 * - the time of day: the time word named most often, a tie to the darker one (night, dusk, morning, noon); none, the
 *   afternoon;
 * - the season: the season word named most often, a tie to the later one in the year; none, winter if snow, cold or
 *   Christmas is named, else the crown's;
 * - the weather: rain, snow or a storm fall (snow if snow is named or it is winter, which a chill brings unless a
 *   season is named: one kind at a time, so a
 *   winter storm snows); a storm falls harder and blows gusts; any weather word clouds the sky until the sun is all
 *   but out ("sunny with showers" is a showery day); a fog word lies fog, whatever else ("klar" mostly means
 *   "obviously");
 * - the sun's words, clear and noon only keep the morning's mist away (DAY: the morning alone brings mist), so by
 *   night the sun words keep the sky clear and the moon gives the light.
 * Nothing unnamed is drawn at random: a text that names nothing here is CALM in the crown's season, but for its
 * seed, which only the simulation reads */
export function readClimate(w: Pick<World, 'words' | 'stream'>, season: number): Climate {
  const words = w.words;
  const count = (e: Effect) => words.named.get(e) ?? 0;
  const level = (e: Effect) => (words.has(e) ? NAMED + (1 - NAMED) * words.strength(e) : 0);

  let day = AFTERNOON;
  let most = 0;
  for (const t of TIME_WORDS) {
    if (count(t) > most) {
      most = count(t);
      day = TIMES[t];
    }
  }
  let year = season;
  most = 0;
  for (const s of SEASON_WORDS) {
    if (count(s) > 0 && count(s) >= most) {
      most = count(s);
      year = YEAR[s];
    }
  }
  if (!most && (words.has('snow') || words.has('cold') || words.has('christmas'))) year = YEAR.winter;

  const cold = level('cold');
  const storm = level('storm');
  const fall = Math.max(level('rain'), level('snow'), storm && STORM_FALL + (1 - STORM_FALL) * words.strength('storm'));
  let named = -1;
  for (const e of WEATHER_WORDS) if (words.has(e)) named = Math.max(named, words.strength(e));
  const seed = Math.floor(w.stream('climate')() * 2 ** 32);
  const weather: Weather = {
    cloud: named < 0 ? 0 : CLOUDED + (1 - CLOUDED) * named,
    fall,
    snows: fall > 0 && (words.has('snow') || snowy(year)),
    storm,
    fog: level('fog'),
    mist: words.has('clear') || words.has('sun') || words.has('noon') ? 0 : 1,
    // no word names a direction: half the texts blow from the right
    dir: seed & 1 ? -1 : 1,
  };
  return climate(year, day, weather, cold, seed);
}

/** the values of `c` from its state, the weather `w` (its own, or as a push bends it) */
function derive(c: Climate, w: Weather): void {
  c.season = seasonOf(c.year);
  seek(DAY, 1, c.day);
  const a = DAY[SEG.i]!;
  const b = DAY[SEG.j]!;
  const f = SEG.f;
  c.night = lerp(a.night, b.night, f);
  c.sun.strength = lerp(a.strength, b.strength, f) * (1 - OVERCAST * w.cloud);
  c.sun.slant = lerp(a.slant, b.slant, f);
  c.sun.warmth = lerp(a.warmth, b.warmth, f) * (1 - w.cloud);
  c.wind.breeze = WIND.breeze + STORM_WIND.breeze * w.storm;
  c.wind.gust = Math.min(1, WIND.gust + STORM_WIND.gust * w.storm);
  c.wind.dir = w.dir;
  c.rain = w.snows ? 0 : w.fall;
  c.snow = w.snows ? w.fall : 0;
  c.fog = Math.max(w.fog, lerp(a.mist, b.mist, f) * w.mist);
  c.cloud = w.cloud;
}

/** how wet surfaces get in the rain falling now; how deep it soaks */
function wetLevel(c: Climate): number {
  return c.rain > 0 ? 0.5 + 0.5 * c.rain : 0;
}

/** how deep snow comes to lie: piling up while it snows (never less than lies), melting in rain or out of winter,
 * else staying. The last flakes of a snowfall easing out (under HOLD) no longer hold it up: they kept a full pack
 * lying for half a minute into spring */
function packLevel(now: ClimateNow): number {
  if (now.snow > HOLD) return Math.max(now.pack, 0.5 + 0.5 * now.snow);
  return now.rain > 0 || !snowy(now.year) ? 0 : now.pack;
}

/** a ClimateNow standing at `c` already (a first forest, or reduced motion): what its weather leaves lies already,
 * as if it had rained or snowed a while */
export function settled(c: Climate): ClimateNow {
  const now: ClimateNow = {
    ...c,
    sun: { ...c.sun },
    wind: { ...c.wind },
    weather: { ...c.weather },
    wet: wetLevel(c),
    soak: c.rain * SOAK_DEPTH,
    pack: c.snow > 0 ? 0.5 + 0.5 * c.snow : 0,
    windTime: 0,
    windDrift: 0,
    aim: { year: c.year, day: c.day, cold: c.cold, weather: { ...c.weather } },
    easing: false,
    spell: { ...c.weather },
    spellLeft: Infinity,
    rng: c.seed,
    pushed: 0,
    pushWeather: {},
    pushEase: PUSH_EASE,
  };
  derive(now, now.weather);
  return now;
}

/** `now` dt seconds on: toward `goal` if it is a new one (an edit's), else the simulation runs on at `rates`; then
 * the push (if any) is eased, the values derived, the accumulations and the wind's clocks stepped (wind.ts stepWind).
 * With reduced motion a new goal and a push are there at once, the clocks (day, year, weather, wind) stand still and
 * the accumulations that move at all lie as the weather leaves them */
export function stepClimate(
  now: ClimateNow,
  goal: Climate,
  dt: number,
  gentle: boolean,
  rates: ClimateRates = RATES,
  push?: ClimatePush,
): void {
  if (!sameAim(now.aim, goal)) retarget(now, goal);
  if (push) {
    now.pushWeather = push.weather;
    now.pushEase = push.ease ?? PUSH_EASE;
  }
  const weight = push ? push.weight : 0;
  if (gentle) {
    if (now.easing) arrive(now);
    now.pushed = weight;
    felt(now);
    if (rates.wet > 0) now.wet = wetLevel(now);
    if (rates.soak > 0) now.soak = now.rain * SOAK_DEPTH;
    if (rates.pack > 0) now.pack = packLevel(now);
    return;
  }
  if (now.easing) ease(now, dt);
  else run(now, dt, rates);
  now.pushed = approach(now.pushed, weight, 1 - Math.exp(-dt / now.pushEase));
  felt(now);
  // there once close (approach): eased exponentially alone they never got there, and a melted pack went on drawing a
  // trace of snow all summer
  now.wet = approach(now.wet, wetLevel(now), 1 - Math.exp(-rates.wet * dt));
  now.soak = approach(now.soak, now.rain * SOAK_DEPTH, 1 - Math.exp(-rates.soak * dt));
  now.pack = approach(now.pack, packLevel(now), 1 - Math.exp(-rates.pack * dt));
  stepWind(now, dt);
}

/** on to a new slice of forest: the climate is the session's, so it all carries over. The day, the year and the
 * weather run on, and so do wet, soak and pack: the same sky rained and snowed on the whole forest, so the new slice
 * is as wet and as deep in snow as the last (what differs per place, a pool's halo or shelter under a crown, is the
 * slice's own: SoilSpace.wetAt, surface claims). A re-target under way arrives, so the new slice is read from where
 * the climate is going (climateOf), not from halfway. A push holds: it is the director's. Call it before reading the
 * new slice's world */
export function enterSlice(now: ClimateNow): void {
  if (now.easing) arrive(now);
  felt(now);
}

/** the clock set straight to `day` and or `year` (the debug menu, while the clock runs): a re-target under way
 * arrives first, so nothing eases it back; the goal stays, so nothing re-targets, and the clock runs on from there */
export function setClock(now: ClimateNow, day?: number, year?: number): void {
  if (now.easing) arrive(now);
  if (day !== undefined) now.day = wrap(day, 1);
  if (year !== undefined) now.year = wrap(year, 4);
  felt(now);
}

/** the year `seasons` on (a journey's share of JOURNEY_SEASON, director.ts): a re-target under way arrives first, as
 * setClock's; the goal stays, so nothing re-targets. Moves with reduced motion too: it is the forest moving on, not a
 * clock */
export function passYear(now: ClimateNow, seasons: number): void {
  if (now.easing) arrive(now);
  toYear(now, now.year + seasons);
  felt(now);
}

/** an edit's journey (director.ts): the climate `share` of the way from where it was as the journey set out (`from`, a
 * copy) to where the edited text starts (`to`: settled, what its weather leaves lying already), so the journey lands in
 * the text's own time, season and weather, as a first forest of it starts (user, 4 Dec: it went on in the session's).
 * The day and the year take the shorter way round to it (user, 4 Dec: forward only, noon to the morning ran through
 * a whole night, summer to spring through autumn and winter); the weather and what it left in between, a fall of the
 * other kind stopping by halfway before the new one starts. It aims at `to` all the way: nothing re-targets, and at
 * 1 nothing is left to ease. The wind's clocks run on (stepClimate) */
export function travelClimate(now: ClimateNow, from: ClimateNow, to: ClimateNow, share: number): void {
  const k = Math.max(0, Math.min(1, share));
  now.day = wrap(from.day + shortest(to.day - from.day, 1) * k, 1);
  now.year = wrap(from.year + shortest(to.year - from.year, 4) * k, 4);
  now.cold = lerp(from.cold, to.cold, k);
  const w = now.weather;
  const [a, b] = [from.weather, to.weather];
  if (a.snows === b.snows) [w.fall, w.snows] = [lerp(a.fall, b.fall, k), b.snows];
  else [w.fall, w.snows] = k < 0.5 ? [a.fall * (1 - 2 * k), a.snows] : [b.fall * (2 * k - 1), b.snows];
  w.cloud = lerp(a.cloud, b.cloud, k);
  w.storm = lerp(a.storm, b.storm, k);
  w.fog = lerp(a.fog, b.fog, k);
  w.mist = lerp(a.mist, b.mist, k);
  w.dir = lerp(a.dir, b.dir, k);
  now.wet = lerp(from.wet, to.wet, k);
  now.soak = lerp(from.soak, to.soak, k);
  now.pack = lerp(from.pack, to.pack, k);
  now.aim = { year: to.aim.year, day: to.aim.day, cold: to.aim.cold, weather: { ...to.aim.weather } };
  now.spell = { ...to.spell };
  now.spellLeft = Infinity;
  now.seed = to.seed;
  now.rng = to.rng;
  now.easing = false;
  felt(now);
}

/** the live climate as a new slice's world reads it: a copy of its state and values, the sky's own (without a push,
 * which only bends the travel); `seasons` on, the season it will arrive in */
export function climateOf(now: ClimateNow, seasons = 0): Climate {
  return climate(wrap(now.year + seasons, 4), now.day, { ...now.weather }, now.cold, now.seed);
}

/** whether `aim` is the state `goal` starts in. The wind's direction is the text's own, like its seed: taken on a
 * re-target, never a reason for one */
function sameAim(aim: ClimateNow['aim'], goal: Climate): boolean {
  const a = aim.weather;
  const b = goal.weather;
  return (
    aim.year === goal.year &&
    aim.day === goal.day &&
    aim.cold === goal.cold &&
    a.cloud === b.cloud &&
    a.fall === b.fall &&
    a.snows === b.snows &&
    a.storm === b.storm &&
    a.fog === b.fog &&
    a.mist === b.mist
  );
}

/** a new goal: ease toward its state, its weather the spell until the weather moves on, its seed the simulation's */
function retarget(now: ClimateNow, goal: Climate): void {
  now.aim = { year: goal.year, day: goal.day, cold: goal.cold, weather: { ...goal.weather } };
  now.spell = { ...goal.weather };
  now.spellLeft = Infinity;
  now.seed = goal.seed;
  now.rng = goal.seed;
  now.easing = true;
}

/** the re-target is there: the state is the goal's exactly */
function arrive(now: ClimateNow): void {
  now.year = now.aim.year;
  now.day = now.aim.day;
  now.cold = now.aim.cold;
  Object.assign(now.weather, now.spell);
  now.easing = false;
}

/** dt on toward the aim; time only runs forward, so the day and the year go round to it */
function ease(now: ClimateNow, dt: number): void {
  const k = 1 - Math.exp(-dt / EASE);
  const day = wrap(now.aim.day - now.day, 1);
  const year = wrap(now.aim.year - now.year, 4);
  now.day = wrap(now.day + day * k, 1);
  now.year = wrap(now.year + year * k, 4);
  now.cold = approach(now.cold, now.aim.cold, k);
  const left = turn(now.weather, now.spell, k);
  const there = (d: number, period: number) => d < SETTLE || d > period - SETTLE;
  if (there(day * (1 - k), 1) && there(year * (1 - k), 4) && now.cold === now.aim.cold && left < SETTLE) arrive(now);
}

/** the simulation: the day and the year turn, the weather moves from spell to spell */
function run(now: ClimateNow, dt: number, rates: ClimateRates): void {
  now.day = wrap(now.day + rates.day * dt, 1);
  toYear(now, now.year + rates.year * dt);
  if (rates.weather <= 0) return;
  if (now.spellLeft === Infinity) now.spellLeft = spellLength(now, rates);
  now.spellLeft -= dt;
  if (now.spellLeft <= 0) {
    const next = pick(NEXT[spellOf(now.spell)], rand(now));
    Object.assign(now.spell, SPELLS[next]);
    now.spell.snows = now.spell.fall > 0 && snowy(now.year);
    now.spellLeft = spellLength(now, rates);
  }
  turn(now.weather, now.spell, 1 - Math.exp((-dt * rates.weather) / TURN));
}

/** the year set to `year` (wrapped). Crossing into or out of winter turns what is falling (turn() lets the one stop
 * before the other starts): a snowfall begun late in winter went on deep into spring, the pack lying full on fresh
 * green crowns. Only on the crossing, so a text asking for snow out of winter keeps it */
function toYear(now: ClimateNow, year: number): void {
  const wintry = snowy(now.year);
  now.year = wrap(year, 4);
  if (now.spell.fall > 0 && snowy(now.year) !== wintry) now.spell.snows = !wintry;
}

/** how long the spell now starting lasts: random, about 1 / rate on average */
function spellLength(now: ClimateNow, rates: ClimateRates): number {
  return (-Math.log(1 - rand(now)) / rates.weather) * SPELL_LENGTH[spellOf(now.spell)];
}

/** which kind of spell a weather is (the words' weather has none of its own) */
function spellOf(w: Weather): Spell {
  return w.storm > 0 ? 'storm' : w.fall > 0 ? 'fall' : w.fog > 0 ? 'fog' : w.cloud > 0 ? 'cloud' : 'clear';
}

function pick(weights: Record<Spell, number>, u: number): Spell {
  const kinds = Object.keys(weights) as Spell[];
  let sum = 0;
  for (const k of kinds) sum += weights[k];
  let at = u * sum;
  for (const k of kinds) {
    at -= weights[k];
    if (at < 0) return k;
  }
  return kinds[kinds.length - 1]!;
}

/** the simulation's next random number, its state kept in `now` (plain data, so a ClimateNow copies and compares) */
function rand(now: ClimateNow): number {
  const u = mulberry32(now.rng)();
  now.rng = (now.rng + 0x6d2b79f5) | 0;
  return u;
}

/** weather `w` a share k on toward `to`; returns how far it still is. A fall of the other kind stops first, then
 * the new one starts: rain and snow never fall together */
function turn(w: Weather, to: Weather, k: number): number {
  let left = 0;
  if (w.snows !== to.snows) {
    if (w.fall > 0) {
      w.fall = approach(w.fall, 0, k);
      left = 1;
    }
    if (w.fall === 0) w.snows = to.snows;
  }
  if (w.snows === to.snows) w.fall = approach(w.fall, to.fall, k);
  w.cloud = approach(w.cloud, to.cloud, k);
  w.storm = approach(w.storm, to.storm, k);
  w.fog = approach(w.fog, to.fog, k);
  w.mist = approach(w.mist, to.mist, k);
  w.dir = approach(w.dir, to.dir, k);
  return Math.max(
    left,
    Math.abs(to.fall - w.fall),
    Math.abs(to.cloud - w.cloud),
    Math.abs(to.storm - w.storm),
    Math.abs(to.fog - w.fog),
    Math.abs(to.mist - w.mist),
    Math.abs(to.dir - w.dir),
  );
}

/** x a share k on toward y, there once closer than SETTLE */
function approach(x: number, y: number, k: number): number {
  const v = x + (y - x) * k;
  return Math.abs(y - v) < SETTLE ? y : v;
}

/** the weather a push bends the sky's into; scratch, read by derive at once */
const FELT: Weather = { ...SPELLS.clear, dir: 1 };

/** the values from the state, bent by the push while it is in */
function felt(now: ClimateNow): void {
  const p = now.pushed;
  if (p <= 0) {
    derive(now, now.weather);
    return;
  }
  const w = now.weather;
  const to = now.pushWeather;
  FELT.cloud = lerp(w.cloud, to.cloud ?? w.cloud, p);
  FELT.storm = lerp(w.storm, to.storm ?? w.storm, p);
  FELT.fog = lerp(w.fog, to.fog ?? w.fog, p);
  FELT.mist = lerp(w.mist, to.mist ?? w.mist, p);
  FELT.dir = lerp(w.dir, to.dir ?? w.dir, p);
  const fall = to.fall ?? w.fall;
  const snows = to.snows ?? w.snows;
  // the other kind of fall: the sky's stops over the first half of the push, the push's starts over the second
  if (snows === w.snows) FELT.fall = lerp(w.fall, fall, p);
  else FELT.fall = p < 0.5 ? w.fall * (1 - 2 * p) : fall * (2 * p - 1);
  FELT.snows = snows === w.snows || p < 0.5 ? w.snows : snows;
  derive(now, FELT);
}

function seek(keys: readonly { at: number }[], period: number, x: number): void {
  let i = keys.length - 1;
  while (i > 0 && keys[i]!.at > x) i--;
  const j = (i + 1) % keys.length;
  const a = keys[i]!.at;
  const b = j === 0 ? period : keys[j]!.at;
  SEG.i = i;
  SEG.j = j;
  SEG.f = (x - a) / (b - a);
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/** x into 0 … period */
function wrap(x: number, period: number): number {
  return x - Math.floor(x / period) * period;
}

/** the shorter way round from one point of a cycle to another, signed: within half a period either way */
function shortest(d: number, period: number): number {
  return wrap(d + period / 2, period) - period / 2;
}

/** the day's air between two keys; scratch */
const DAY_AIR: Air = { skyHigh: [0, 0, 0], skyLow: [0, 0, 0], light: [0, 0, 0], tint: [0, 0, 0], deep: [0, 0, 0] };

/** `out` from a to b, f of the way */
function lerpAir(out: Air, a: Air, b: Air, f: number): void {
  for (const k of AIR_PARTS) for (let i = 0; i < 3; i++) out[k][i] = lerp(a[k][i]!, b[k][i]!, f);
}

/** `out` a share w on toward `to`; none, or none of it: as it is, to the bit (a table its port hasn't filled yet; the
 * afternoon) */
function mixAir(out: Air, to: Air | null, w: number): void {
  if (!to || w <= 0) return;
  for (const k of AIR_PARTS) for (let i = 0; i < 3; i++) out[k][i] += (to[k][i]! - out[k][i]!) * w;
}

/** the air's stages in order, each moving the air so far toward what its part of the climate makes of it: the
 * season's air, mixed toward the time of day's, greyer and dimmer under cloud and rain, paler under snow (overcast), paler by fog (FOG_THICK
 * of the way at most). A Phase 1 port fills its table (until then its stage leaves the air alone: the weather's); a
 * stage that needs more than a mix is a new function here */
export const AIR_STAGES: readonly ((air: Air, now: ClimateNow) => void)[] = [
  (air, now) => {
    seek(SEASON_AIR, 4, now.year);
    lerpAir(air, SEASON_AIR[SEG.i]!.air, SEASON_AIR[SEG.j]!.air, SEG.f);
  },
  (air, now) => {
    seek(DAY, 1, now.day);
    const a = DAY[SEG.i]!;
    const b = DAY[SEG.j]!;
    lerpAir(DAY_AIR, a.air, b.air, SEG.f);
    mixAir(air, DAY_AIR, lerp(a.mix, b.mix, SEG.f));
  },
  (air, now) => {
    overcast(air, OVERCAST_AIR.cloud, now.cloud);
    overcast(air, OVERCAST_AIR.rain, now.rain);
    overcast(air, OVERCAST_AIR.snow, now.snow);
  },
  (air, now) => mixAir(air, FOG_AIR, FOG_THICK * now.fog),
];

/** the air for `now`, copied into `out`'s arrays in place (the renderer's shared uniforms hold them): the season's,
 * turned by the time of day, greyed by cloud, rain and snow, paled by fog */
export function airOf(now: ClimateNow, out: Air): void {
  for (const stage of AIR_STAGES) stage(out, now);
}
