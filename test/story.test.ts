import { expect, test } from 'bun:test';
import { heightAt, readGround, WORLD } from '../src/modes/mycelium/ground';
import { HYPHA_STRIDE } from '../src/modes/mycelium/hyphae';
import { BLOOM_FROM, BLOOM_LEAD, BLOOM_TILL, FOLLOW, Story, TOUR_EDGE, sightsOf } from '../src/modes/mycelium/story';
import type { Shot, ShotName } from '../src/modes/mycelium/story';
import { GROW } from '../src/modes/mycelium/undergrowth';
import { HYPHAE, MUSHROOMS, partOf } from '../src/modes/mycelium/world';

const TEXTS = ['under the spruces\nneedles and moss', 'a hill of moss 🌿\nstones below', 'jfkdlsöä asdfghjkl\nWOOF!!! 🐾', 'dusk in woods'];

/** the story's shots frame by frame over a slice's first minute */
function shots(src: string): { g: ReturnType<typeof readGround>; at: Shot[] } {
  const g = readGround(src);
  const s = new Story(sightsOf(g));
  const at: Shot[] = [];
  for (let t = 0; t < 60; t += 1 / 30) at.push(s.at(t));
  return { g, at };
}

test.each(TEXTS)('%s: the shots come in order, follow → net → bloom → tour, each once', (src) => {
  const { at } = shots(src);
  const order: ShotName[] = [];
  for (const s of at) if (order.at(-1) !== s.name) order.push(s.name);
  const names: ShotName[] = ['follow', 'net', 'bloom', 'tour'];
  // the story's own order, some shots left out where the forest has nothing for them
  expect(order.every((n, i) => i === 0 || names.indexOf(n) > names.indexOf(order[i - 1]!))).toBe(true);
  expect(order[0]).toBe('follow');
  expect(order.at(-1)).toBe('tour');
});

test.each(TEXTS)('%s: the follow shot starts at a spore under the floor and stays with the net as it grows', (src) => {
  const { g, at } = shots(src);
  const h = partOf(g, HYPHAE);
  const first = at[0]!;
  // the first point to grow: a spore, just under the moss
  let earliest = Infinity;
  for (let i = 0; i < h.pts.length; i += HYPHA_STRIDE) earliest = Math.min(earliest, h.pts[i + 3]!);
  expect(first.y).toBeLessThan(heightAt(g, first.x));
  const follow = at.filter((s) => s.name === 'follow');
  expect(follow.length).toBeGreaterThan(FOLLOW * 30 * 0.4);
  // it moves on with the threads, not standing still on the spore
  const last = follow.at(-1)!;
  expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeGreaterThan(20);
  expect(earliest).toBeLessThan(FOLLOW);
});

test.each(TEXTS)('%s: the bloom shot is on a mushroom from before it comes up until it has grown, above ground', (src) => {
  const { g, at } = shots(src);
  const shrooms = partOf(g, MUSHROOMS);
  const bloom = at.map((s, i) => ({ s, t: i / 30 })).filter((b) => b.s.name === 'bloom');
  if (!bloom.length) {
    // none: no mushroom comes up after the follow shot and before the journey
    expect(shrooms.every((m) => m.delay < FOLLOW + BLOOM_LEAD || m.delay > BLOOM_TILL)).toBe(true);
    return;
  }
  const m = shrooms.find((m) => m.x === bloom[0]!.s.x)!;
  expect(m).toBeDefined();
  expect(m.delay).toBeGreaterThanOrEqual(Math.min(BLOOM_FROM, FOLLOW + BLOOM_LEAD));
  expect(bloom[0]!.t).toBeLessThanOrEqual(m.delay - BLOOM_LEAD + 0.05);
  expect(bloom.at(-1)!.t).toBeGreaterThanOrEqual(m.delay + GROW - 0.05);
  expect(bloom[0]!.s.lift).toBeGreaterThan(0);
});

test.each(TEXTS)('%s: every shot looks into the world, the tour above ground at several stops', (src) => {
  const { g, at } = shots(src);
  for (const s of at) {
    expect(s.x).toBeGreaterThanOrEqual(WORLD.x0);
    expect(s.x).toBeLessThanOrEqual(WORLD.x1);
    expect(s.y).toBeGreaterThan(WORLD.bottom);
    expect(s.y).toBeLessThan(WORLD.top);
    expect(s.zoom).toBeGreaterThanOrEqual(0.5);
    expect(s.zoom).toBeLessThanOrEqual(4);
  }
  const tour = at.filter((s) => s.name === 'tour');
  expect(tour.every((s) => s.lift > 0 && Math.abs(s.y - heightAt(g, s.x)) < 1e-3)).toBe(true);
  expect(new Set(tour.map((s) => s.x)).size).toBeGreaterThan(1);
});

test('the same slice tells the same story', () => {
  const a = shots(TEXTS[0]!).at;
  const b = shots(TEXTS[0]!).at;
  expect(b).toEqual(a);
});

test.each(TEXTS)('%s: the tour keeps off the world sides and goes back and forth, never across the world in one go', (src) => {
  const { at } = shots(src);
  const tour = at.filter((s) => s.name === 'tour').map((s) => s.x);
  for (const x of tour) {
    expect(x).toBeGreaterThanOrEqual(WORLD.x0 + TOUR_EDGE);
    expect(x).toBeLessThanOrEqual(WORLD.x1 - TOUR_EDGE);
  }
  // each move is to a neighbouring stop along the floor
  const stops = [...new Set(tour)].sort((a, b) => a - b);
  const gap = Math.max(0, ...stops.slice(1).map((x, i) => x - stops[i]!));
  for (let i = 1; i < tour.length; i++) expect(Math.abs(tour[i]! - tour[i - 1]!)).toBeLessThanOrEqual(gap + 1e-6);
});

test('the story starts at the spore with the best dig, not always the leftmost', () => {
  const texts = [...TEXTS, 'fern', 'rain on the hill', 'Pilze im Herbst', '🍄🍄', 'a', 'b', 'c', 'd'];
  const firsts = texts.map((src) => {
    const g = readGround(src);
    const h = partOf(g, HYPHAE);
    const start = new Story(sightsOf(g)).at(0).x;
    let earliest = Infinity;
    for (let i = 0; i < h.pts.length; i += HYPHA_STRIDE) earliest = Math.min(earliest, h.pts[i + 3]!);
    return { start, earliest };
  });
  // the spore the story starts from lands first everywhere, and lies in either half of the world across the texts
  for (const f of firsts) expect(f.earliest).toBeLessThan(1);
  expect(firsts.some((f) => f.start > 0)).toBe(true);
  expect(firsts.some((f) => f.start < 0)).toBe(true);
});
