import { expect, test } from 'bun:test';
import { hash, mulberry32 } from '../src/lang/rng';
import { readClimate, settled } from '../src/modes/mycelium/climate';
import { FALL_MAX, Fall, fallShare, type FallAir, type Spawn } from '../src/modes/mycelium/fall';
import { readWords } from '../src/modes/mycelium/lexicon';

const world = (src: string) => ({ words: readWords(src), stream: (name: string) => mulberry32(hash(src) ^ hash(name)) });
/** the climate a text settles to, in the forest's `season` */
const air = (src: string, season: number): FallAir => ({ ...settled(readClimate(world(src), season)), season });
const floor = (x: number) => 40 * Math.sin(x / 300);
const spawns: Spawn[] = [-1200, -400, 300, 1100].map((cx, i) => ({
  cx,
  cy: 900,
  left: 300,
  right: 340,
  ry: 160,
  round: 2,
  tree: i,
  kind: i,
  season: 2,
  depth: i / 3,
}));

/** how many leaves let go in a minute of `a` */
function shed(a: FallAir): number {
  const f = new Fall();
  f.reset(spawns, 7, a, floor, false);
  const before = f.shed;
  for (let t = 0; t < 60; t += 1 / 30) {
    a.windTime += 1 / 30;
    f.step(1 / 30, a, floor);
  }
  return f.shed - before;
}

test('the fall is the same for the same seed, and stays within FALL_MAX', () => {
  const run = () => {
    const f = new Fall();
    const a = air('autumn storm', 2);
    f.reset(spawns, 3, a, floor, false);
    for (let i = 0; i < 1800; i++) {
      a.windTime += 1 / 15;
      f.step(1 / 15, a, floor);
      expect(f.leaves.length).toBeLessThanOrEqual(FALL_MAX);
    }
    return f.leaves.map((l) => [l.x, l.y, l.alpha]);
  };
  expect(run()).toEqual(run());
});

test('a leaf lies where it landed, on the floor or down among the moss', () => {
  const f = new Fall();
  f.reset(spawns, 5, air('autumn', 2), floor, false);
  const lying = f.leaves.filter((l) => l.resting);
  expect(lying.length).toBeGreaterThan(20);
  for (const l of lying) {
    expect(l.y - floor(l.x)).toBeGreaterThanOrEqual(-30.001);
    expect(l.y - floor(l.x)).toBeLessThanOrEqual(4.001);
  }
});

test('autumn sheds more than summer, a storm more than calm air', () => {
  expect(shed(air('', 2))).toBeGreaterThan(shed(air('', 0)) * 3);
  expect(shed(air('storm', 0))).toBeGreaterThan(shed(air('', 0)) * 2.5);
});

test('with reduced motion leaves only lie, none fall', () => {
  const f = new Fall();
  f.reset(spawns, 9, air('autumn', 2), floor, true);
  expect(f.leaves.length).toBeGreaterThan(0);
  expect(f.leaves.every((l) => l.resting)).toBe(true);
});

test('no crowns, no leaves', () => {
  const f = new Fall();
  const a = air('autumn', 2);
  f.reset([], 1, a, floor, false);
  f.step(1, a, floor);
  expect(f.leaves.length).toBe(0);
});

test('no leaves let go while it snows or snow lies, neither near nor far; those lying lie on', () => {
  const winter = air('winter in the woods', 3);
  expect(winter.snow + winter.pack).toBe(0);
  expect(shed(winter)).toBeGreaterThan(0);
  expect(fallShare(winter)).toBeGreaterThan(0);
  const snowing = air('snow in the woods', 3);
  expect(snowing.snow).toBeGreaterThan(0);
  expect(shed(snowing)).toBe(0);
  expect(fallShare(snowing)).toBe(0);
  // snow lying from a fall that has stopped: still none
  expect(shed({ ...winter, pack: 0.6 })).toBe(0);
  // a dusting under SNOW_STOP: some, fewer
  const dusting = shed({ ...winter, pack: 0.05 });
  expect(dusting).toBeGreaterThan(0);
  expect(dusting).toBeLessThan(shed({ ...winter }));
});

test('a prewarm run later, a step at a time, ends as the one run at once', () => {
  for (const src of ['autumn storm', 'summer', 'autumn rain']) {
    const a = air(src, 2);
    const now = new Fall();
    now.reset(spawns, 11, { ...a }, floor, false);
    const later = new Fall();
    later.reset(spawns, 11, { ...a }, floor, false, true);
    expect(later.ready).toBe(false);
    expect(later.leaves.length).toBe(0);
    let calls = 0;
    while (!later.ready) {
      later.warm(0);
      calls++;
    }
    expect(calls).toBeGreaterThan(100);
    expect(later.shed).toBe(now.shed);
    expect(JSON.stringify(later.leaves)).toBe(JSON.stringify(now.leaves));
    // a step finishes what is left of a prewarm first
    const stepped = new Fall();
    stepped.reset(spawns, 11, { ...a }, floor, false, true);
    stepped.warm(0);
    stepped.step(1 / 30, { ...a }, floor);
    now.step(1 / 30, { ...a }, floor);
    expect(JSON.stringify(stepped.leaves)).toBe(JSON.stringify(now.leaves));
  }
});
