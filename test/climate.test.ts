import { expect, test } from 'bun:test';
import {
  AIR,
  FOG_AIR,
  FOG_THICK,
  airOf,
  OVERCAST_GREY,
  CALM,
  CLIMATE_RATES,
  climateOf,
  climateWith,
  JOURNEY_SEASON,
  passYear,
  SPELLS,
  DAY,
  enterSlice,
  litOf,
  readClimate,
  seasonOf,
  SEASON_AIR,
  setClock,
  settled,
  stepClimate,
  travelClimate,
  sunDir,
  TIMES,
  weathered,
  YEAR,
  type Air,
  type Climate,
  type ClimateNow,
  type ClimateRates,
} from '../src/modes/mycelium/climate';
import { readWords } from '../src/modes/mycelium/lexicon';
import { fliesOut } from '../src/modes/mycelium/layers/fireflies';
import { hash, mulberry32 } from '../src/lang/rng';

/** what readClimate reads of a world */
const world = (src: string) => ({ words: readWords(src), stream: (name: string) => mulberry32(hash(src) ^ hash(name)) });
const read = (src: string, season = 0) => readClimate(world(src), season);

const LIVELY: ClimateRates = { day: 1 / 600, year: 1 / 900, weather: 1 / 40, wet: 0.2, soak: 0.05, pack: 0.1 };

const air = (): Air => ({ skyHigh: [0, 0, 0], skyLow: [0, 0, 0], light: [0, 0, 0], tint: [0, 0, 0], deep: [0, 0, 0] });

/** the values every feature reads, finite and in range; never rain and snow together */
function sane(c: Climate | ClimateNow) {
  for (const v of [c.year, c.day, c.season, c.night, c.rain, c.snow, c.fog, c.cloud, c.sun.strength, c.sun.slant, c.sun.warmth]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  expect(c.year).toBeGreaterThanOrEqual(0);
  expect(c.year).toBeLessThan(4);
  expect(c.day).toBeGreaterThanOrEqual(0);
  expect(c.day).toBeLessThan(1);
  for (const v of [c.night, c.rain, c.snow, c.fog, c.cloud, c.sun.strength, c.sun.warmth, c.wind.breeze, c.wind.gust]) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  expect(c.rain * c.snow).toBe(0);
}

test('CALM is the still, dry summer day every forest had before the climate', () => {
  expect(CALM.season).toBe(0);
  expect(CALM.night).toBe(0);
  expect(CALM.sun).toEqual({ strength: 1, slant: 0.35, warmth: 0.3 });
  expect(CALM.wind).toEqual({ breeze: 0.3, gust: 0.5, dir: 1 });
  expect([CALM.rain, CALM.snow, CALM.fog, CALM.cloud]).toEqual([0, 0, 0, 0]);
});

test('a text naming no climate word is CALM in the crown season, exactly but for its wind direction, and settles dry', () => {
  const texts = [
    '',
    'a',
    'under the spruces\nneedles and moss',
    '🍄🐌🪲',
    '\ud800 lone \udfff',
    '\0\0\0',
    'x'.repeat(5000),
    'hello sunday',
  ];
  for (const src of texts) {
    expect(readWords(src).named.size).toBe(0);
    for (const season of [0, 0.13, 0.25, 0.8, 1.7, 2.3, 2.75, 2.9, 3]) {
      const c = read(src, season);
      // the seed and the way the wind blows are the text's own
      const dir = c.wind.dir;
      expect(Math.abs(dir)).toBe(1);
      const calm = { ...CALM, weather: { ...CALM.weather, dir }, wind: { ...CALM.wind, dir } };
      expect(c).toEqual({ ...calm, year: season, season, seed: c.seed });
      const now = settled(c);
      expect([now.wet, now.soak, now.pack]).toEqual([0, 0, 0]);
    }
  }
});

test('the time of day: the most named, a tie to the darker; night beats the sun', () => {
  expect(read('night').day).toBe(TIMES.night);
  expect(read('night').night).toBe(1);
  expect(read('at dusk').night).toBe(0.55);
  expect(read('noon').day).toBe(TIMES.noon);
  expect(read('from morning to night').day).toBe(TIMES.night);
  expect(read('morning, morning, and the night').day).toBe(TIMES.morning);
  const sunny = read('a sunny night');
  expect(sunny.night).toBe(1);
  expect(sunny.cloud).toBe(0);
  expect(sunny.fog).toBe(0);
  // the moon's light, not the sun's
  expect(sunny.sun.strength).toBeLessThan(0.3);
});

test('the morning brings mist unless clear, sun or noon is named; a fog word beats clear', () => {
  expect(read('morning').fog).toBeCloseTo(0.6);
  expect(read('a clear morning').fog).toBe(0);
  expect(read('a sunny morning').fog).toBe(0);
  expect(read('morning till noon').fog).toBe(0);
  const foggy = read('foggy clear morning');
  expect(foggy.day).toBe(TIMES.morning);
  expect(foggy.fog).toBeGreaterThanOrEqual(0.7);
  expect(foggy.cloud).toBeGreaterThanOrEqual(0.8);
  expect(read('clear').fog).toBe(0);
});

test('weather beats sun: named weather clouds the sky until the sun is all but out', () => {
  for (const src of ['sunny with showers', 'clouds and sunshine', 'fog in the sun', 'snow', 'a storm']) {
    const c = read(src);
    expect(c.cloud).toBeGreaterThanOrEqual(0.8);
    expect(c.sun.strength).toBeLessThan(0.3);
  }
  expect(read('sunny with showers').rain).toBeGreaterThan(0);
});

test('rain or snow: snow when snow is named or it is winter (which a chill brings unless a season is named), never both', () => {
  const rain = read('rain');
  expect(rain.rain).toBeGreaterThan(0);
  expect(rain.snow).toBe(0);
  expect(rain.season).toBe(0);
  const winterRain = read('rain', 3);
  expect(winterRain.snow).toBeGreaterThan(0);
  expect(winterRain.rain).toBe(0);
  const cold = read('a cold rain');
  expect(cold.snow).toBeGreaterThan(0);
  expect(cold.rain).toBe(0);
  expect(cold.season).toBe(3);
  // a chill doesn't snow outside winter
  const coldSummer = read('a cold summer rain');
  expect(coldSummer.season).toBe(0);
  expect(coldSummer.rain).toBeGreaterThan(0);
  expect(coldSummer.snow).toBe(0);
  const storm = read('winter storm');
  expect(storm.snow).toBeGreaterThanOrEqual(0.85);
  expect(storm.rain).toBe(0);
  expect(storm.wind.breeze).toBeGreaterThan(CALM.wind.breeze);
  expect(storm.wind.gust).toBeGreaterThan(CALM.wind.gust);
  const summerStorm = read('thunderstorm');
  expect(summerStorm.rain).toBeGreaterThanOrEqual(0.85);
  expect(summerStorm.snow).toBe(0);
  // named more often, it falls harder
  expect(read('rain rain rain').rain).toBeGreaterThan(rain.rain);
});

test('seasons: a season word sets it, a tie to the later one; snow, cold and Christmas bring winter unless one is named', () => {
  expect(read('christmas', 1.2).season).toBe(3);
  expect(read('Weihnachten im Sommer', 1.2).season).toBe(0);
  expect(read('autumn', 0).season).toBe(2);
  expect(read('winter', 0).season).toBe(3);
  expect(read('winter', 0).snow).toBe(0);
  expect(read('summer', 3).season).toBe(0);
  const spring = read('spring', 2);
  expect(spring.year).toBe(YEAR.spring);
  expect(spring.season).toBe(0);
  expect(read('summer and winter').season).toBe(3);
  expect(read('summer, summer and winter').season).toBe(0);
  expect(read('snow', 1.2).season).toBe(3);
  expect(read('frost', 1.2).season).toBe(3);
  const autumnSnow = read('autumn snow');
  expect(autumnSnow.season).toBe(2);
  expect(autumnSnow.snow).toBeGreaterThan(0);
});

test('with every rate 0 nothing evolves but the wind clocks, over many frames', () => {
  for (const src of ['', 'rain at dusk', 'winter storm', 'foggy morning', 'snow at night', 'spring']) {
    const goal = read(src, 1.4);
    const now = settled(goal);
    const before = structuredClone(now);
    let time = 0;
    for (let i = 0; i < 3000; i++) {
      stepClimate(now, goal, 1 / 60, false);
      time += 1 / 60;
    }
    expect({ ...now, windTime: 0, windDrift: 0 }).toEqual({ ...before, windTime: 0, windDrift: 0 });
    expect(now.windTime).toBeCloseTo(src === 'winter storm' ? time * (now.wind.breeze / CALM.wind.breeze) : time, 6);
    // the breeze carried the air downwind: 9 view units a second in a calm one
    expect(now.windDrift * now.wind.dir).toBeCloseTo(time * 30 * now.wind.breeze, 4);
  }
});

test('what the weather leaves gets there: a pack melting out of winter reaches 0, wet and soak dry out to 0', () => {
  const now = settled(read('snow and rain'));
  now.pack = 0.9;
  now.wet = 0.8;
  now.soak = 150;
  const summer = read('a dry summer afternoon');
  const rates = { day: 0, year: 0, weather: 0, wet: 0.2, soak: 0.05, pack: 0.1 };
  for (let i = 0; i < 60 * 600; i++) stepClimate(now, summer, 1 / 60, false, rates);
  expect(now.pack).toBe(0);
  expect(now.wet).toBe(0);
  expect(now.soak).toBe(0);
});

test("a year running at the debug menu's speeds: snow lies only from winter on, and is out of sight soon after it ends", () => {
  // a season in 3 min, a spell about every 40 s, wet, soak and snow building up
  const rates = { day: 1 / 300, year: 1 / 180, weather: 1 / 40, wet: 0.2, soak: 0.05, pack: 0.1 };
  const dt = 1 / 30;
  let winters = 0;
  for (const src of [
    'snow falls in the winter forest',
    'a winter storm',
    'under the spruces',
    'snowy night',
    'rain',
    'jfkdlsöä',
    'cold',
    'frost and ice',
  ]) {
    const goal = read(src, 3);
    const now = settled(goal);
    let ended = -1;
    let t = 0;
    let wasWinter = seasonOf(now.year) >= 2.5;
    for (let i = 0; i < (720 * 3) / dt; i++) {
      stepClimate(now, goal, dt, false, rates);
      t += dt;
      const winter = seasonOf(now.year) >= 2.5;
      if (wasWinter && !winter) ended = t;
      wasWinter = winter;
      // spring, summer and autumn: what lay melts within half a minute of winter's end (out of sight under 0.15,
      // snowpack.frag), and nothing piles up again before the next winter
      if (!winter && ended >= 0 && t - ended > 30) expect(now.pack).toBeLessThan(0.15);
      if (!winter && ended >= 0 && t - ended > 90) expect(now.pack).toBe(0);
      // and a text's chill snows in winter only
      if (!winter && ended >= 0 && t - ended > 90) expect(now.snow).toBe(0);
      if (winter && ended >= 0) {
        winters++;
        ended = -1;
      }
    }
  }
  expect(winters).toBeGreaterThan(6);
});

/** runs `now` through `n` seeded frames: rates on, an edit halfway, a push in and out */
function simulate(src: string, n: number) {
  const a = read(src, 0.5);
  const b = read(`${src} rain at night`, 0.5);
  const r = mulberry32(7);
  const now = settled(a);
  let fell = 0;
  let spells = 0;
  let last = now.spellLeft;
  for (let i = 0; i < n; i++) {
    const goal = i < n / 2 ? a : b;
    const push = i > n / 4 && i < n / 3 ? { weather: { fog: 1 }, weight: 1 } : undefined;
    stepClimate(now, goal, 0.005 + r() * 0.06, false, { ...LIVELY, weather: 1 / 5 }, push);
    if (now.spellLeft > last) spells++;
    last = now.spellLeft;
    if (now.rain + now.snow > 0) fell++;
    expect(now.rain * now.snow).toBe(0);
  }
  return { now, fell, spells };
}

test('the simulation is deterministic: the same goal, start and steps give the same climate', () => {
  const one = simulate('a summer day', 10000);
  const two = simulate('a summer day', 10000);
  expect(one.now).toEqual(two.now);
  // and it did move: spells came and went, something fell, the clocks ran
  expect(one.spells).toBeGreaterThan(5);
  expect(one.fell).toBeGreaterThan(0);
  sane(one.now);
  expect(simulate('another text', 10000).now).not.toEqual(one.now);
});

test('an edit re-targets: the state eases forward to the new goal, then is there exactly', () => {
  const a = read('noon');
  const b = read('night');
  const now = settled(a);
  let day = now.day;
  let forward = 0;
  for (let i = 0; i < 600; i++) {
    stepClimate(now, b, 1 / 60, false);
    forward += (now.day - day + 1) % 1;
    day = now.day;
    sane(now);
  }
  // noon to midnight goes on through dusk
  expect(forward).toBeCloseTo(0.5, 6);
  expect(now.easing).toBe(false);
  expect(climateOf(now)).toEqual(b);
  // an edit naming the same climate changes nothing
  const before = structuredClone(now);
  stepClimate(now, read('and the night'), 1 / 60, false);
  expect({ ...now, windTime: 0, windDrift: 0 }).toEqual({ ...before, windTime: 0, windDrift: 0 });
});

test('rain turning to snow: the rain stops before the snow starts', () => {
  const now = settled(read('rain'));
  const goal = read('snow');
  for (let i = 0; i < 600; i++) {
    stepClimate(now, goal, 1 / 60, false);
    expect(now.rain * now.snow).toBe(0);
  }
  expect(now.snow).toBe(goal.snow);
});

test('reduced motion: a new goal and a push are there at once, the clocks stand still', () => {
  const now = settled(read('noon'));
  const goal = read('a foggy night');
  stepClimate(now, goal, 1 / 60, true, LIVELY);
  expect(climateOf(now)).toEqual(goal);
  expect([now.windTime, now.windDrift]).toEqual([0, 0]);
  for (let i = 0; i < 1000; i++) stepClimate(now, goal, 1 / 60, true, LIVELY);
  expect(climateOf(now)).toEqual(goal);
  expect([now.windTime, now.windDrift]).toEqual([0, 0]);
  stepClimate(now, goal, 1 / 60, true, LIVELY, { weather: { fog: 1 }, weight: 1 });
  expect(now.fog).toBe(1);
  stepClimate(now, goal, 1 / 60, true, LIVELY);
  expect(now.fog).toBe(goal.fog);
});

test('a push bends the weather a while and leaves the goal and the sky underneath alone', () => {
  const goal = read('rain');
  const now = settled(goal);
  for (let i = 0; i < 900; i++)
    stepClimate(now, goal, 1 / 60, false, undefined, { weather: { fog: 1, fall: 0.9, snows: true }, weight: 1 });
  expect(now.fog).toBe(1);
  expect(now.snow).toBeCloseTo(0.9);
  expect(now.rain).toBe(0);
  expect(now.weather).toEqual(goal.weather);
  for (let i = 0; i < 900; i++) {
    stepClimate(now, goal, 1 / 60, false);
    expect(now.rain * now.snow).toBe(0);
  }
  expect(now.pushed).toBe(0);
  expect({ ...climateOf(now) }).toEqual(goal);
  expect(now.fog).toBe(goal.fog);
  expect(now.rain).toBe(goal.rain);
});

test('a new slice: the climate carries over, a re-target under way arrives', () => {
  const goal = read('snow at dusk');
  const now = settled(read('rain'));
  for (let i = 0; i < 300; i++) stepClimate(now, read('rain'), 1 / 60, false, LIVELY);
  const { wet, soak, pack } = now;
  stepClimate(now, goal, 1 / 60, false);
  expect(now.easing).toBe(true);
  enterSlice(now);
  expect(now.easing).toBe(false);
  expect([now.wet, now.soak, now.pack]).toEqual([wet, soak, pack]);
  expect(climateOf(now)).toEqual(goal);
});

/** the air at a point in the year, the rest of `now` as it is */
const airAt = (now: ClimateNow, year: number): Air => {
  const out = air();
  now.year = year;
  airOf(now, out);
  return out;
};
const AIR_KEYS = ['skyHigh', 'skyLow', 'light', 'tint', 'deep'] as const;
/** the largest difference between two airs, over every colour and channel */
const apart = (a: Air, b: Air) => Math.max(...AIR_KEYS.flatMap((k) => a[k].map((v, i) => Math.abs(v - b[k][i]!))));

test("the season's air: each key exactly at its point in the year, mixed between, round the turn of the year", () => {
  const now = settled(read(''));
  expect(SEASON_AIR.map((k) => k.at)).toEqual([YEAR.summer, 1, YEAR.autumn, YEAR.winter, YEAR.spring]);
  for (const k of SEASON_AIR) expect(airAt(now, k.at)).toEqual(k.air);
  // the deep soil is the same all year; summer is not the neutral daylight any more, and no two seasons alike
  for (const k of SEASON_AIR) expect(k.air.deep).toEqual(AIR.deep);
  expect(apart(SEASON_AIR[0]!.air, AIR)).toBeGreaterThan(0.05);
  for (const [i, a] of SEASON_AIR.entries()) for (const b of SEASON_AIR.slice(i + 1)) expect(apart(a.air, b.air)).toBeGreaterThan(0.03);
  // spring: summer's a third of the way back toward winter's
  const [summer, , , winter, spring] = SEASON_AIR.map((k) => k.air);
  for (const c of AIR_KEYS)
    for (let i = 0; i < 3; i++) expect(spring![c][i]!).toBeCloseTo(summer![c][i]! + (winter![c][i]! - summer![c][i]!) / 3, 12);
  // halfway between two keys, halfway between their airs; spring runs on into summer across the turn of the year
  const mid = airAt(now, 2.5);
  for (const c of AIR_KEYS)
    for (let i = 0; i < 3; i++) expect(mid[c][i]!).toBeCloseTo((SEASON_AIR[2]!.air[c][i]! + winter![c][i]!) / 2, 12);
  const late = airAt(now, (YEAR.spring + 4) / 2);
  for (const c of AIR_KEYS) for (let i = 0; i < 3; i++) expect(late[c][i]!).toBeCloseTo((spring![c][i]! + summer![c][i]!) / 2, 12);
  // continuous all round: no jump between neighbouring points, nor across the wrap
  const step = 1e-3;
  let last = airAt(now, 0);
  for (let y = step; y < 4; y += step) {
    const a = airAt(now, y);
    expect(apart(a, last)).toBeLessThan(2e-3);
    last = a;
  }
  expect(apart(airAt(now, 4 - 1e-9), summer!)).toBeLessThan(1e-8);
});

/** the time of day's air at `day` and how much of it mixes in: its two keys' airs and mixes, `f` of the way */
function dayAir(day: number): { air: Air; mix: number } {
  let i = DAY.length - 1;
  while (i > 0 && DAY[i]!.at > day) i--;
  const j = (i + 1) % DAY.length;
  const f = (day - DAY[i]!.at) / ((j === 0 ? 1 : DAY[j]!.at) - DAY[i]!.at);
  const a = DAY[i]!;
  const b = DAY[j]!;
  const out = air();
  for (const c of AIR_KEYS) for (let k = 0; k < 3; k++) out[c][k] = a.air[c][k]! + (b.air[c][k]! - a.air[c][k]!) * f;
  return { air: out, mix: a.mix + (b.mix - a.mix) * f };
}

test("the air is the season's turned by the time of day, paled by fog (under a clear sky, dry); live, in place", () => {
  const out = air();
  const arrays = Object.values(out);
  const r = mulberry32(3);
  const calm = settled(read(''));
  for (let i = 0; i < 500; i++) {
    const now = settled(read(['', 'night', 'winter storm at dusk', 'foggy morning', 'spring rain'][i % 5]!, r() * 3));
    now.year = r() * 4;
    now.day = r();
    stepClimate(now, now, 0, true, undefined, { weather: { fog: r(), cloud: 0 }, weight: r() });
    // cloud, rain and snow grey it (the next test)
    now.cloud = 0;
    now.rain = 0;
    now.snow = 0;
    airOf(now, out);
    // the season as the climate has it now, not as the text started it: the year turns while a forest stands; the
    // time of day's air mixed in by its key's mix; fog takes it FOG_THICK of the way toward FOG_AIR at most, as thick
    // as it lies now
    const season = airAt(calm, now.year);
    const day = dayAir(now.day);
    for (const c of AIR_KEYS)
      for (let k = 0; k < 3; k++) {
        const turned = season[c][k]! + (day.air[c][k]! - season[c][k]!) * day.mix;
        expect(out[c][k]!).toBeCloseTo(turned + (FOG_AIR[c][k]! - turned) * FOG_THICK * now.fog, 12);
      }
    expect(Object.values(out)).toEqual(arrays);
    expect(Object.values(out).every((a, k) => a === arrays[k])).toBe(true);
  }
});

test('cloud, rain and snow grey the air whatever the time of day: rain dims it, snow pales it; a rainy dusk stays a dusk, a snowy night a night', () => {
  const at = (src: string, year = 0) => {
    const out = air();
    const now = settled(read(src));
    now.year = year;
    airOf(now, out);
    return out;
  };
  const luma = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  // how far from the grey an overcast drains toward
  const sat = (c: number[]) => {
    const g = c.map((v, i) => v / OVERCAST_GREY[i]!);
    return Math.max(...g) - Math.min(...g);
  };
  for (const year of [YEAR.summer, YEAR.autumn, YEAR.winter]) {
    const day = at('', year);
    const cloud = at('cloudy', year);
    const rain = at('rain', year);
    for (const k of ['skyHigh', 'skyLow', 'light', 'tint'] as const) {
      // greyer than clear, and no brighter the more weather: clear, cloud, rain (which falls from cloud)
      expect(sat(cloud[k])).toBeLessThan(sat(day[k]));
      expect(sat(rain[k])).toBeLessThan(sat(day[k]));
      expect(luma(cloud[k])).toBeLessThanOrEqual(luma(day[k]) + 1e-9);
      expect(luma(rain[k])).toBeLessThanOrEqual(luma(cloud[k]) + 1e-9);
    }
    // the sun goes behind the cloud: its glow dims most
    expect(luma(rain.light)).toBeLessThan(0.7 * luma(day.light));
    // the soil's darkness stays
    expect(rain.deep).toEqual(day.deep);
  }
  // relative, not a daylight overcast mixed in: no rainy hour is brighter than its dry one
  for (const t of ['night', 'dusk', 'dawn', 'morning']) {
    const dry = at(t);
    const wet = at(`${t} rain`);
    for (const k of ['skyHigh', 'skyLow', 'light'] as const) expect(luma(wet[k])).toBeLessThanOrEqual(luma(dry[k]) + 1e-9);
  }
  // snow: greyer than clear too, its sky paler than cloud alone (low cloud lit by the white below), never past white
  const cloudy = at('cloudy', YEAR.winter);
  const snowy = at('snow', YEAR.winter);
  expect(sat(snowy.skyLow)).toBeLessThan(sat(at('', YEAR.winter).skyLow));
  expect(luma(snowy.skyLow)).toBeGreaterThan(luma(cloudy.skyLow));
  for (const k of ['skyHigh', 'skyLow', 'light', 'tint'] as const) for (const v of snowy[k]) expect(v).toBeLessThanOrEqual(1);
  // and a snowy night stays dark
  expect(luma(at('snowy night').skyLow)).toBeLessThan(0.2);
  // a dry, clear text keeps the season's air to the bit
  expect(at('')).toEqual(airAt(settled(read('')), 0));
});

test("the time of day's air: the afternoon is the season's to the bit, the night dark and blue, dusk and dawn between", () => {
  const at = (src: string) => {
    const out = air();
    airOf(settled(read(src)), out);
    return out;
  };
  const luma = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  // calm, noon: no mix at all, so the calm pictures stay as they were
  expect(at('')).toEqual(airAt(settled(read('')), 0));
  for (const k of DAY) if (k.at === TIMES.noon) expect(k.mix).toBe(0);
  const day = at('');
  const night = at('night');
  const dusk = at('dusk');
  // by night the sky is dark and blue, lighter high up than at the floor (the crowns stand against it), the soil darker
  expect(luma(night.skyLow)).toBeLessThan(0.1 * luma(day.skyLow));
  expect(night.skyHigh[2]!).toBeGreaterThan(night.skyHigh[0]!);
  expect(luma(night.skyHigh)).toBeGreaterThan(luma(night.skyLow));
  expect(luma(night.deep)).toBeLessThan(luma(day.deep));
  // the moonlight comes from MOON in lit(): the night's tint stays neutral
  expect(night.tint).toEqual(AIR.tint);
  // dusk lies between, its low sky warm
  expect(luma(dusk.skyLow)).toBeLessThan(luma(day.skyLow));
  expect(luma(dusk.skyLow)).toBeGreaterThan(luma(night.skyLow));
  expect(dusk.skyLow[0]!).toBeGreaterThan(dusk.skyLow[2]!);
  // round the clock without a jump
  const now = settled(read(''));
  const out = air();
  let last: Air | null = null;
  for (let d = 0; d < 1; d += 1e-3) {
    now.day = d;
    airOf(now, out);
    if (last) expect(apart(out, last)).toBeLessThan(2e-2);
    last = structuredClone(out);
  }
});

test('lit(): calm leaves every surface as it was; night, rain and snow reach it from the climate', () => {
  const lit = {
    uNight: -1,
    uWet: -1,
    uSoak: -1,
    uPack: -1,
    uSunStrength: -1,
    uSunDir: [0, 0] as [number, number],
    uSunWarmth: -1,
    uFog: -1,
  };
  const calm = settled(read('under the spruces'));
  litOf(calm, lit);
  expect(lit).toMatchObject({ uNight: 0, uWet: 0, uSoak: 0, uPack: 0, uSunStrength: 1, uFog: 0 });
  expect(weathered(calm)).toBe(false);
  for (const [src, key] of [
    ['night', 'uNight'],
    ['rain', 'uWet'],
    ['rain', 'uSoak'],
    ['snow', 'uPack'],
    ['morning', 'uFog'],
  ] as const) {
    const now = settled(read(src));
    litOf(now, lit);
    expect(lit[key]).toBeGreaterThan(0);
    if (key !== 'uFog') expect(weathered(now)).toBe(true);
  }
});

test('one sun: the light comes from where it leans away from, a unit vector, up and left in the afternoon', () => {
  const dir: [number, number] = [0, 0];
  const lit = { uNight: 0, uWet: 0, uSoak: 0, uPack: 0, uSunStrength: 0, uSunDir: dir, uSunWarmth: 0, uFog: 0 };
  const at = (src: string) => {
    litOf(settled(read(src)), lit);
    expect(lit.uSunDir).toBe(dir);
    expect(Math.hypot(...dir)).toBeCloseTo(1, 12);
    expect(dir[1]).toBeGreaterThan(0);
    return dir[0];
  };
  // the afternoon's light leans right (slant 0.35): it comes from the upper left; the morning's from the right
  expect(at('')).toBeCloseTo(-0.35 / Math.hypot(0.35, 1), 12);
  expect(at('morning')).toBeGreaterThan(0);
  expect(at('dusk')).toBeLessThan(-0.7);
  // and turns golden toward evening: the flecks' colour
  expect(lit.uSunWarmth).toBeGreaterThan(0.8);
  sunDir(0, dir);
  expect([Math.abs(dir[0]), dir[1]]).toEqual([0, 1]);
});

test('any text reads and runs to a sane climate', () => {
  const rnd = (n: number) => String.fromCharCode(...Array.from({ length: n }, () => Math.floor(Math.random() * 0xffff)));
  const texts = [
    '',
    '\0',
    '\ud800',
    '❄️🌧️⛈️🌙🌅',
    'Schneesturm im Herbst',
    'NACHT, Nebel, Nässe',
    ...Array.from({ length: 200 }, (_, i) => rnd(i % 60)),
  ];
  for (const src of texts) {
    const goal = read(src, Math.random() * 3);
    sane(goal);
    const now = settled(goal);
    for (let i = 0; i < 200; i++) stepClimate(now, goal, 0.1, false, { ...LIVELY, weather: 1 });
    sane(now);
    for (const v of [now.wet, now.soak, now.pack, now.windTime, now.windDrift, now.wind.dir]) expect(Number.isFinite(v)).toBe(true);
  }
});

test('fireflies: out on warm nights only, a few at dusk, none by day, in winter, rain or snow', () => {
  const out = (src: string, year?: number) => {
    const now = settled(read(src));
    if (year !== undefined) now.year = year;
    return fliesOut(now);
  };
  expect(out('night')).toBe(1);
  expect(out('')).toBe(0);
  expect(out('dusk')).toBeGreaterThan(0);
  expect(out('dusk')).toBeLessThan(0.5);
  expect(out('night', YEAR.spring)).toBeGreaterThan(0.5);
  expect(out('night', YEAR.autumn)).toBe(0);
  expect(out('night', YEAR.winter)).toBe(0);
  expect(out('night rain')).toBe(0);
  expect(out('night snow')).toBe(0);
  // where a journey from winter lands (half a season on): the crowns just green, winter's air and snow still there
  expect(out('night', YEAR.winter + 0.5)).toBe(0);
  // winter's snow still lying into spring, melting: none until it has gone
  const melting = settled(read('night'));
  melting.year = YEAR.spring;
  melting.pack = 0.5;
  expect(fliesOut(melting)).toBe(0);
});

test('setClock: the clock goes straight there, backwards too, and runs on from it; nothing eases or re-targets', () => {
  const goal = read('');
  const now = settled(goal);
  const rates = { ...LIVELY, weather: 0 };
  stepClimate(now, goal, 1, false, rates);
  for (const day of [0.9, 0.2, 0.95]) {
    setClock(now, day, 1.5);
    expect(now.day).toBe(day);
    expect(now.year).toBe(1.5);
    stepClimate(now, goal, 1, false, rates);
    expect(now.easing).toBe(false);
    expect(now.day).toBeCloseTo((day + rates.day) % 1, 9);
    expect(now.year).toBeCloseTo(1.5 + rates.year, 9);
  }
  // under way to an edit's goal: it arrives first, so nothing eases the clock back
  stepClimate(now, read('rain at dusk'), 0.1, false, rates);
  expect(now.easing).toBe(true);
  setClock(now, 0.1);
  expect(now.easing).toBe(false);
  expect(now.day).toBe(0.1);
});

test('the year moves on with the journeys only: eight make a year, rain falling into winter turns to snow (the rain stopping first)', () => {
  expect(CLIMATE_RATES.year).toBe(0);
  expect(8 * JOURNEY_SEASON).toBe(4);
  const goal = climateWith(CALM, { year: 2.2, weather: { ...SPELLS.fall } });
  const now = settled(goal);
  expect(now.snow).toBe(0);
  const start = now.year;
  for (let i = 0; i < 8; i++) {
    // what the next slice reads is the season the journey arrives in
    expect(climateOf(now, JOURNEY_SEASON).year).toBeCloseTo((now.year + JOURNEY_SEASON) % 4, 9);
    for (let k = 0; k < 10; k++) passYear(now, JOURNEY_SEASON / 10);
    if (i === 0) {
      // 2.2 → 2.7: past winter's edge, what falls is snow now
      expect(now.spell.snows).toBe(true);
      // the rain stops before any snow starts, the text's goal (its season) never pulling the year back
      for (let s = 0; s < 60 * 5; s++) {
        stepClimate(now, goal, 1 / 60, false, CLIMATE_RATES);
        expect(now.rain === 0 || now.snow === 0).toBe(true);
      }
      expect(now.rain).toBeLessThan(0.4);
      expect(now.year).toBeCloseTo(2.7, 9);
    }
  }
  expect(now.year).toBeCloseTo(start, 6);
});

test("travelClimate: an edit's journey goes from where the climate was to where the text starts, the shorter way round, landing there exactly", () => {
  const from = settled(read('rain at noon in summer'));
  const to = settled(read('snow at night in winter'));
  const now = structuredClone(from);
  let lastDay = from.day;
  let lastYear = from.year;
  let day = 0;
  let year = 0;
  // the signed step round a cycle, the shorter way
  const step = (d: number, p: number) => ((((d + p / 2) % p) + p) % p) - p / 2;
  for (let i = 0; i <= 100; i++) {
    travelClimate(now, from, to, i / 100);
    sane(now);
    // round the clock and the year, every step the same way
    day += step(now.day - lastDay, 1);
    year += step(now.year - lastYear, 4);
    [lastDay, lastYear] = [now.day, now.year];
    // rain and snow never fall together: the rain stops before the snow starts
    if (now.weather.fall > 0 && i < 50) expect(now.weather.snows).toBe(false);
    if (now.weather.fall > 0 && i > 50) expect(now.weather.snows).toBe(true);
  }
  // the shorter way: noon to midnight half a day, summer (0) to winter (3) back through spring, a season
  expect(Math.abs(day)).toBeLessThanOrEqual(0.5 + 1e-9);
  expect(day).toBeCloseTo(step(to.day - from.day, 1), 9);
  expect(year).toBeCloseTo(-1, 9);
  // there: the text's own start, what its weather leaves lying too, and nothing left to ease or re-target
  for (const k of ['day', 'year', 'cold', 'wet', 'soak', 'pack', 'night', 'snow', 'rain'] as const) expect(now[k]).toBeCloseTo(to[k], 9);
  expect(now.weather).toEqual(to.weather);
  stepClimate(now, read('snow at night in winter'), 1 / 60, false, LIVELY);
  expect(now.easing).toBe(false);
});
