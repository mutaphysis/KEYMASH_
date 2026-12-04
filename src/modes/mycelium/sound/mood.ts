// What the forest should sound like now, from what it is: the climate (season, time of day, weather, wind), what the
// director does (the camera's story through the slice, or a journey to the next) and where the camera is (in the
// soil, everything above is muffled). Pure and DOM-free: the sound module (sound.ts) eases its voices toward it.
import type { ClimateNow } from '../climate';
import type { Phase } from '../director';
import { smoothstep } from '../ease';
import { fliesOut } from '../layers/fireflies';
import { BREEZE, GUST, windAt } from '../wind';
import type { Season, Style } from './composer';
import type { CricketsNow } from './crickets';
import type { RainNow } from './rain';
import type { WindNow } from './wind';

/** what the sound reads of the forest, once a frame */
export interface Listening {
  climate: Readonly<ClimateNow>;
  /** the director's phase, and what its camera does while the forest grows (story.ts shot names, 'hand', 'still') */
  phase: Phase;
  shot: string;
  /** the mushrooms coming up in view: seconds from now to each (a few seconds either way), and who it is (a mushroom's
   * life: answered once) */
  blooms: readonly { id: string; in: number }[];
  /** the camera: the view's middle, its width (view units), and the floor's height under it */
  cam: { x: number; y: number };
  viewW: number;
  floorY: number;
  /** the text names Christmas (lexicon.ts): its carols play while the year is in winter */
  christmas?: boolean;
}

export interface SoundMood {
  season: Season;
  /** what the piano plays: the season's music, or Christmas's in a Christmas text's winter */
  style: Style;
  /** 0 day … 1 night */
  night: number;
  /** the music's level, 0 … 1 */
  music: number;
  /** the wind's (and what else is above ground) level: 1, more on a journey */
  nature: number;
  wind: WindNow;
  rain: RainNow;
  crickets: CricketsNow;
  /** 0 above ground … 1 deep in the soil: what is above comes through the earth, dull */
  muffle: number;
  /** 0 … 1: snow swallowing the highs of everything */
  hush: number;
}

/** the composer's season at a point in the year (climate.ts: 0 summer, 2 autumn's peak, 3 winter, from 3.5 spring's
 * fresh green): the turning (about 1) is autumn's already, the music changes before the leaves do */
export function seasonOfYear(year: number): Season {
  const y = ((year % 4) + 4) % 4;
  return y >= 3.5 ? 'spring' : y < 0.8 ? 'summer' : y < 2.7 ? 'autumn' : 'winter';
}

/** the crowns per season: how leafy (the rustle), how dry their leaves, how much bare twigs whistle */
const CROWNS: Record<Season, { leafy: number; dry: number; whistle: number }> = {
  summer: { leafy: 1, dry: 0, whistle: 0 },
  autumn: { leafy: 0.75, dry: 0.85, whistle: 0.15 },
  winter: { leafy: 0.12, dry: 1, whistle: 0.8 },
  spring: { leafy: 0.85, dry: 0, whistle: 0.05 },
};

/** the music's level per shot of the camera's story: close to the hyphae underground it plays softly, it opens up
 * when the mushroom comes up and above ground. On a journey a bridge plays (composer.ts), and the next forest's piece
 * comes in softly as it lands */
const SHOT_LEVEL: Record<string, number> = {
  follow: 0.6,
  net: 0.75,
  bloom: 1,
  tour: 1,
  trees: 1,
  treasure: 0.9,
  web: 1,
  hand: 1,
  still: 1,
};
const PHASE_LEVEL: Record<Phase, number> = { growing: 1, rising: 1, flying: 1, landing: 0.7 };
/** a mushroom coming up in view: the music leans in over the seconds before (LEAN louder at most) and settles after */
const LEAN = 0.2;
const LEAN_BEFORE = 3.5;
const LEAN_AFTER = 1.5;
/** on a journey the wind comes up a little: the camera flies through it (user, 3 Dec) */
const JOURNEY_WIND = 1.1;
/** how warm a night is by the year (0 the season's cool edge … 1 summer): the crickets sing slower as it cools */
const WARM_SPRING = [3.4, 3.9] as const;
const WARM_TURN = [0.5, 1.3] as const;
/** how far under the floor the camera's middle has to be for everything above to be muffled wholly (view units) */
const MUFFLE_DEPTH = 220;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function moodOf(l: Listening): SoundMood {
  const c = l.climate;
  const season = seasonOfYear(c.year);
  const crowns = CROWNS[season];
  const storm = c.weather.storm;
  // the wind where the view's edges are: a gust rolling through crosses the stereo field
  const strength = (x: number) => clamp01(Math.abs(windAt(c, x)) / (BREEZE + GUST));
  const wind: WindNow = {
    left: strength(l.cam.x - l.viewW / 2),
    right: strength(l.cam.x + l.viewW / 2),
    leafy: crowns.leafy,
    dry: crowns.dry,
    whistle: clamp01(crowns.whistle + 0.4 * storm),
    creak: clamp01(0.25 + 0.75 * storm),
  };
  const story = l.phase === 'growing' ? (SHOT_LEVEL[l.shot] ?? 1) : PHASE_LEVEL[l.phase];
  // the nearest mushroom's moment: rising to it (eased), dying away after
  let lean = 0;
  for (const b of l.blooms) {
    const u = b.in > 0 ? clamp01(1 - b.in / LEAN_BEFORE) : Math.exp(b.in / LEAN_AFTER);
    lean = Math.max(lean, b.in > 0 ? u * u * (3 - 2 * u) : u);
  }
  // rain and storms take the piano back, it never stops
  const weather = (1 - 0.35 * c.rain) * (1 - 0.4 * storm);
  return {
    season,
    style: l.christmas && season === 'winter' ? 'christmas' : season,
    night: clamp01(c.night),
    music: story * weather * (1 + LEAN * lean),
    rain: { rain: c.rain, wet: c.wet, leafy: crowns.leafy, gust: (wind.left + wind.right) / 2 },
    // the crickets sing when the fireflies are out
    crickets: {
      out: fliesOut(c),
      warm: c.year >= 3 ? smoothstep(WARM_SPRING[0], WARM_SPRING[1], c.year) : 1 - smoothstep(WARM_TURN[0], WARM_TURN[1], c.year),
      wind: (wind.left + wind.right) / 2,
    },
    nature: l.phase === 'growing' ? 1 : JOURNEY_WIND,
    wind,
    muffle: clamp01((l.floorY - l.cam.y) / MUFFLE_DEPTH),
    hush: clamp01(0.6 * c.snow + 0.25 * c.pack),
  };
}
