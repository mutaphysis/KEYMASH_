import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { LADDER, PixelBudget } from '../src/ui/budget';

// the budget reads performance.now(): a clock of the test's own, for this file only (every test file shares the
// process: the others keep the real one)
let now = 0;
const real = performance.now;
beforeAll(() => {
  performance.now = () => now;
});
afterAll(() => {
  performance.now = real;
});
beforeEach(() => {
  now = 0;
});

/** `n` frames `ms` apart */
const frames = (b: PixelBudget, n: number, ms: number) => {
  for (let i = 0; i < n; i++) {
    now += ms;
    b.frame(ms / 1000);
  }
};

test('a fast device keeps the top budget; a slow one steps down', () => {
  const fast = new PixelBudget();
  frames(fast, 90, 16.7);
  expect(fast.pixels).toBe(LADDER[0]!);
  const slow = new PixelBudget();
  frames(slow, 31, 40); // the first frame only sets the clock: 30 intervals
  expect(slow.pixels).toBe(LADDER[1]!);
});

test('a start: a frame drawn with no time passing, a boot pause, then the loop: the pause is no slow frame', () => {
  const b = new PixelBudget();
  now = 1000;
  b.frame(0); // the start's first frame (and the warm-up's)
  now += 420; // the boot text
  frames(b, 90, 16.7);
  expect(b.pixels).toBe(LADDER[0]!);
});
