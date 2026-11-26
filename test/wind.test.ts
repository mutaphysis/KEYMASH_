import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CALM, readClimate, settled, stepClimate, type Climate, type ClimateNow } from '../src/modes/mycelium/climate';
import { readWords } from '../src/modes/mycelium/lexicon';
import {
  BREEZE,
  CALM_WIND,
  GUST,
  GUST_SPEED,
  SWELL,
  WIND_DEFINES,
  gustAt,
  gustSpeed,
  slantAt,
  swayAt,
  swellAt,
  windAt,
  windOf,
  type WindNow,
  type WindUniforms,
} from '../src/modes/mycelium/wind';
import { hash, mulberry32 } from '../src/lang/rng';

const world = (src: string) => ({ words: readWords(src), stream: (name: string) => mulberry32(hash(src) ^ hash(name)) });
const now = (src: string) => settled(readClimate(world(src), 0));
/** the wind of `c` at a moment of its clock */
const at = (c: WindNow, windTime: number): WindNow => ({ wind: c.wind, windTime });

/**
 * wind.glsl's functions as JavaScript, read off the shader as written: comments and uniform declarations out, each
 * `float f(float a)` a function, each `float v =` a variable, the #defines from wind.ts (WIND_DEFINES, as
 * shaders/index.ts puts them ahead of every stage). bun can't run GLSL, and wind.glsl is plain floats on purpose, so
 * this reading is the shader's own formula: an edit to either side alone fails here. (Its run on a real GPU agrees:
 * the throwaway comparison in the A2 review media.)
 */
const glsl = readFileSync(new URL('../src/modes/mycelium/shaders/wind.glsl', import.meta.url), 'utf8');
const code = glsl.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const uniforms = [...code.matchAll(/uniform float (\w+);/g)].map((m) => m[1]!);
const js = code
  .replace(/uniform float \w+;/g, '')
  .replace(
    /\bfloat (\w+)\(([^)]*)\)\s*\{/g,
    (_, name: string, params: string) => `function ${name}(${params.replace(/\bfloat\s+/g, '')}) {`,
  )
  .replace(/\bfloat (\w+) =/g, 'let $1 =');
const defines = WIND_DEFINES.map((d) => /^#define (\w+) (\S+)$/.exec(d)!);
const shader = new Function(
  ...uniforms,
  [
    ...defines.map(([, k, v]) => `const ${k} = ${v};`),
    'const { sin, max, min } = Math;',
    js,
    'return { swellAt, gustAt, windAt, swayAt, slantAt };',
  ].join('\n'),
) as (...u: number[]) => {
  swellAt(x: number): number;
  gustAt(x: number): number;
  windAt(x: number): number;
  swayAt(x: number, phase: number): number;
  slantAt(x: number, fall: number): number;
};
/** the shader with its uniforms as the renderer fills them for `c` (windOf) */
function onGpu(c: ClimateNow) {
  const u = {} as WindUniforms;
  windOf(c, u);
  return shader(...uniforms.map((n) => u[n as keyof WindUniforms]));
}

test('wind.glsl is plain floats, reads exactly the uniforms windOf fills and every WIND_ #define, defines nothing itself', () => {
  expect(js).not.toMatch(/\b(vec[234]|mat[234]|int|bool|float|const|uniform)\b|#/);
  const u = {} as WindUniforms;
  windOf(now(''), u);
  expect([...uniforms].sort()).toEqual(Object.keys(u).sort());
  for (const [, k] of defines) expect(code).toContain(k!);
  for (const name of code.match(/\bWIND_\w+/g)!) expect(defines.some(([, k]) => k === name)).toBe(true);
  expect(Number(defines.find(([, k]) => k === 'WIND_GUST_SPEED')![2])).toBe(GUST_SPEED);
  expect(Number(defines.find(([, k]) => k === 'WIND_BREEZE')![2])).toBe(BREEZE);
});

test('the GLSL and the TS are one formula: the same field at every place, moment and climate', () => {
  for (const src of ['', 'storm', 'a winter storm storm storm', 'rain at night', 'fog']) {
    for (const dir of [1, -1, 0.3]) {
      const c = now(src);
      c.wind.dir = dir;
      for (let t = 0; t < 400; t += 3.7) {
        c.windTime = t;
        const gpu = onGpu(c);
        for (let x = -1200; x <= 1200; x += 97) {
          expect(gpu.swellAt(x)).toBeCloseTo(swellAt(c, x), 10);
          expect(gpu.gustAt(x)).toBeCloseTo(gustAt(c, x), 10);
          expect(gpu.windAt(x)).toBeCloseTo(windAt(c, x), 9);
          expect(gpu.swayAt(x, x * 0.37)).toBeCloseTo(swayAt(c, x, x * 0.37), 10);
          expect(gpu.slantAt(x, 80)).toBeCloseTo(slantAt(c, x, 80), 10);
        }
      }
    }
  }
});

/** a climate standing at its text's state, blowing to the right, and its goal */
function standing(src: string): { c: ClimateNow; goal: Climate } {
  const goal = readClimate(world(src), 0);
  goal.weather.dir = goal.wind.dir = 1;
  return { c: settled(goal), goal };
}

/** the field's range over `seconds` of real time and the whole world, and how many gusts (peaks over a quarter of a
 * calm one's strength) pass x = 0 */
function survey({ c, goal }: { c: ClimateNow; goal: Climate }, seconds: number) {
  const r = { gust: [Infinity, -Infinity], wind: [Infinity, -Infinity], sway: [Infinity, -Infinity], gusts: 0, mean: 0 };
  const run = structuredClone(c);
  let n = 0;
  let over = false;
  for (let t = 0; t < seconds; t += 0.1) {
    stepClimate(run, goal, 0.1, false);
    for (let x = -1200; x <= 1200; x += 150) {
      const g = gustAt(run, x);
      const w = windAt(run, x);
      const s = swayAt(run, x, x);
      r.gust = [Math.min(r.gust[0]!, g), Math.max(r.gust[1]!, g)];
      r.wind = [Math.min(r.wind[0]!, w), Math.max(r.wind[1]!, w)];
      r.sway = [Math.min(r.sway[0]!, s), Math.max(r.sway[1]!, s)];
      r.mean += g;
      n++;
    }
    const peak = gustAt(run, 0) > CALM_WIND.gust * 0.25;
    if (peak && !over) r.gusts++;
    over = peak;
  }
  r.mean /= n;
  return r;
}

test('calm wind is gentle and bounded; a storm blows harder and gustier', () => {
  const calm = survey(standing('under the spruces'), 900);
  const storm = survey(standing('storm storm storm'), 900);
  // calm: gusts up to half a storm's, the breeze swelling 0.7 … 1.3 of 9 view units a second, 55 more at a peak
  expect(calm.gust[0]).toBeGreaterThanOrEqual(0);
  expect(calm.gust[1]).toBeLessThanOrEqual(CALM_WIND.gust);
  expect(calm.gust[1]).toBeGreaterThan(0.3);
  expect(calm.wind[0]).toBeGreaterThanOrEqual(BREEZE * CALM_WIND.breeze * (1 - SWELL) - 1e-9);
  expect(calm.wind[1]).toBeLessThanOrEqual(BREEZE * CALM_WIND.breeze * (1 + SWELL) + GUST * CALM_WIND.gust);
  expect(Math.max(-calm.sway[0]!, calm.sway[1]!)).toBeLessThan(0.53);
  // a storm: stronger peaks, more of them in the same real time, a stronger wind, still bounded
  expect(storm.gust[1]).toBeGreaterThan(calm.gust[1]! * 1.5);
  expect(storm.gust[1]).toBeLessThanOrEqual(1);
  expect(storm.mean).toBeGreaterThan(calm.mean * 1.5);
  expect(storm.gusts).toBeGreaterThan(calm.gusts * 2);
  expect(calm.gusts).toBeGreaterThan(5);
  expect(storm.wind[1]).toBeGreaterThan(calm.wind[1]! * 1.5);
  expect(Math.max(-storm.sway[0]!, storm.sway[1]!)).toBeLessThan(1.05);
});

test('gusts travel downwind: what passes x reaches x + d later by d / speed, faster in a storm', () => {
  for (const src of ['under the spruces', 'storm storm']) {
    const { c, goal } = standing(src);
    for (const dir of [1, -1]) {
      const w = { wind: { ...c.wind, dir }, windTime: 0 };
      // on the wind's clock
      for (let t = 0; t < 200; t += 1.3) {
        for (const x of [-700, 0, 400]) {
          const d = 300;
          expect(gustAt(at(w, t + d / GUST_SPEED), x + dir * d)).toBeCloseTo(gustAt(at(w, t), x), 9);
        }
      }
    }
    // in real time: the peak's arrival at two places, frame by frame
    const run = structuredClone(c);
    const d = 500;
    const series: [number, number][] = [];
    for (let i = 0; i < 60 * 60; i++) {
      stepClimate(run, goal, 1 / 60, false);
      series.push([gustAt(run, 0), gustAt(run, d)]);
    }
    const peak = (k: 0 | 1, from: number, to: number) => {
      let best = from;
      for (let i = from; i < to; i++) if (series[i]![k] > series[best]![k]) best = i;
      return best;
    };
    const first = peak(0, 0, 40 * 60);
    const later = peak(1, first, first + 10 * 60);
    expect(series[first]![0]).toBeGreaterThan(0.1);
    expect((later - first) / 60).toBeCloseTo(d / gustSpeed(run), 1);
  }
  expect(gustSpeed(standing('storm storm').c)).toBeGreaterThan(gustSpeed(CALM) * 2);
});

test('deterministic: the same climate and steps give the same field; reading it changes nothing', () => {
  const run = () => {
    const c = now('a storm in the rain');
    const goal = readClimate(world('a storm in the rain'), 0);
    const r = mulberry32(3);
    const out: number[] = [];
    for (let i = 0; i < 2000; i++) {
      stepClimate(c, goal, 0.005 + r() * 0.05, false);
      out.push(gustAt(c, i - 1000), windAt(c, -i), swayAt(c, i, i * 0.1), slantAt(c, i, 120));
    }
    return { c, out };
  };
  const a = run();
  const before = structuredClone(a.c);
  gustAt(a.c, 3);
  windAt(a.c, 3);
  swayAt(a.c, 3, 1);
  expect(a.c).toEqual(before);
  expect(run().out).toEqual(a.out);
});

test('reduced motion: the field stands still', () => {
  for (const src of ['', 'storm', 'rain at night']) {
    const c = now(src);
    const goal = readClimate(world(src), 0);
    const field = () => Array.from({ length: 30 }, (_, i) => [gustAt(c, i * 80 - 1200), windAt(c, i * 80 - 1200), swayAt(c, i * 80, i)]);
    const still = field();
    for (let i = 0; i < 600; i++) stepClimate(c, goal, 1 / 60, true);
    expect(field()).toEqual(still);
    expect([c.windTime, c.windDrift]).toEqual([0, 0]);
  }
});

test('the direction: the text chooses it, the wind blows that way; a turn eases through a lull without jumping', () => {
  const dirs = new Set<number>();
  for (let i = 0; i < 40; i++) dirs.add(readClimate(world(`text ${i}`), 0).wind.dir);
  expect([...dirs].sort()).toEqual([-1, 1]);
  expect(CALM.wind.dir).toBe(1);

  // an edit from a storm blowing to the right to a foggy one blowing to the left (the same weather would be no
  // re-target: the direction is never a reason for one)
  const texts = Array.from({ length: 40 }, (_, i) => `storm ${i}`);
  const a = texts.find((s) => readClimate(world(s), 0).wind.dir === 1)!;
  const b = texts.find((s) => readClimate(world(`fog ${s}`), 0).wind.dir === -1)!;
  const c = now(a);
  const goal = readClimate(world(`fog ${b}`), 0);
  for (let x = -1000; x <= 1000; x += 100) expect(windAt(c, x)).toBeGreaterThan(0);
  let last = windAt(c, 0);
  let jump = 0;
  let lull = Infinity;
  for (let i = 0; i < 60 * 20; i++) {
    stepClimate(c, goal, 1 / 60, false);
    const w = windAt(c, 0);
    jump = Math.max(jump, Math.abs(w - last));
    lull = Math.min(lull, Math.abs(w));
    last = w;
  }
  expect(c.wind.dir).toBe(-1);
  for (let x = -1000; x <= 1000; x += 100) expect(windAt(c, x)).toBeLessThan(0);
  // it died down on the way: no jump from one side to the other, a frame changes it by a few view units a second
  expect(lull).toBeLessThan(1);
  expect(jump).toBeLessThan(4);
});

test('the slant of what falls: the wind over its fall speed, downwind', () => {
  const { c } = standing('storm');
  for (let t = 0; t < 100; t += 7) {
    const w = at(c, t);
    expect(slantAt(w, 50, 1000)).toBeCloseTo(windAt(w, 50) / 1000, 12);
    expect(slantAt(w, 50, 1000)).toBeGreaterThan(0);
    // a snowflake drifts more than a raindrop
    expect(slantAt(w, 50, 100)).toBeGreaterThan(slantAt(w, 50, 1500));
  }
});
