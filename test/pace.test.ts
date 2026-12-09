import { expect, test } from 'bun:test';
import { mulberry32 } from '../src/lang/rng';
import { FramePace } from '../src/ui/pace';

const HZ60 = 1000 / 60;

/** the dts a pace hands out for frame timestamps `stamps` */
const paced = (stamps: number[]) => {
  const p = new FramePace();
  return stamps.map((t) => p.step(t));
};
const spread = (xs: number[]) => {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
};
/** n frames on a display of `frame` ms, each stamped through `stamp` */
const frames = (n: number, frame: number, stamp: (t: number, i: number) => number) =>
  Array.from({ length: n }, (_, i) => stamp(1000 + i * frame, i));

test("Chromium's vsync stamps stay as they are", () => {
  const dts = paced(frames(600, HZ60, (t) => t)).slice(1);
  for (const dt of dts) expect(dt).toBeCloseTo(HZ60, 6);
});

test("Safari's whole-ms stamps and Firefox's tick-time jitter become the display's frame", () => {
  const r = mulberry32(3);
  const safari = paced(frames(600, HZ60, (t) => Math.round(t))).slice(60);
  const firefox = paced(frames(600, HZ60, (t) => t + (r() - 0.5) * 2)).slice(60);
  // as they came: 0.47 and 0.58 ms apart (sd); paced: a hundredth of that
  expect(spread(safari)).toBeLessThan(0.05);
  expect(spread(firefox)).toBeLessThan(0.05);
  for (const dt of [...safari, ...firefox]) expect(Math.abs(dt - HZ60)).toBeLessThan(0.2);
});

test('the paced clock keeps to real time: no drift over ten minutes of jitter', () => {
  const r = mulberry32(5);
  const stamps = frames(36000, HZ60, (t) => Math.round(t + (r() - 0.5) * 2));
  const dts = paced(stamps);
  const real = stamps.at(-1)! - stamps[0]!;
  const sum = dts.reduce((s, x) => s + x, 0);
  expect(Math.abs(real - sum)).toBeLessThan(2);
});

test('a dropped frame counts as two; a long stall and a page away count as they came', () => {
  const stamps = frames(200, HZ60, (t) => Math.round(t));
  const p = new FramePace();
  for (const t of stamps) p.step(t);
  let t = stamps.at(-1)!;
  expect(p.step((t += 2 * HZ60 + 0.6))).toBeCloseTo(2 * HZ60, 0);
  // 3.5 frames: no whole number of them
  expect(p.step((t += 3.5 * HZ60))).toBeCloseTo(3.5 * HZ60, 0);
  // away: the rhythm starts again, the gap capped
  expect(p.step((t += 2000))).toBe(500);
  expect(p.interval).toBe(0);
});

test('a display that changes to 120 Hz is learnt again', () => {
  const p = new FramePace();
  let t = 0;
  for (let i = 0; i < 300; i++) p.step((t += HZ60));
  expect(p.interval).toBeCloseTo(HZ60, 3);
  for (let i = 0; i < 120; i++) {
    p.step((t += HZ60 / 2));
    expect(Number.isFinite(p.interval)).toBe(true);
  }
  expect(p.interval).toBeCloseTo(HZ60 / 2, 3);
  expect(p.dt).toBeCloseTo(HZ60 / 2, 3);
});
