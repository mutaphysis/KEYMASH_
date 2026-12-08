import { expect, test } from 'bun:test';
import { WORLD } from '../src/modes/mycelium/ground';
import {
  DECAY,
  FRUIT_LEAST,
  GROW,
  PLANTS_MAX,
  SHROOM_EDGE,
  SHROOMS,
  SHROOMS_MAX,
  fruited,
  lifeAt,
  lifeStarts,
  readShrooms,
} from '../src/modes/mycelium/undergrowth';
import type { GrowthFrame, Life, Shroom } from '../src/modes/mycelium/undergrowth';
import { ramp } from '../src/modes/mycelium/ease';
import { RISE_EDGE } from '../src/modes/mycelium/hyphae';
import { createSurface } from '../src/modes/mycelium/space';
import { mulberry32 } from '../src/lang/rng';
import { HYPHAE, MUSHROOMS, PLANTS, readWorld, TREES } from '../src/modes/mycelium/world';
import { frames } from '../src/modes/mycelium/assets/manifest.json';

const TEXTS = [
  '',
  'a',
  'under the spruces\nneedles and moss',
  '🍄🐌🪲',
  '\ud800 lone \udfff',
  ...Array.from({ length: 30 }, (_, i) => `moss ${i}`),
];

test('plants: inside the world, within the buffer, clear of the trunks, the floor’s taking their room', () => {
  for (const src of TEXTS) {
    const w = readWorld(src);
    const plants = w.get(PLANTS);
    const trees = w.get(TREES);
    expect(plants.length).toBeGreaterThan(20);
    expect(plants.length).toBeLessThanOrEqual(PLANTS_MAX);
    for (const p of plants) {
      expect(p.x).toBeGreaterThanOrEqual(WORLD.x0);
      expect(p.x).toBeLessThanOrEqual(WORLD.x1);
      expect(p.turns).toBeGreaterThanOrEqual(0);
      if (!p.hill) {
        for (const t of trees) expect(Math.abs(t.x - p.x)).toBeGreaterThan(40 * t.scale);
        expect(w.surface.at(p.x).some((c) => c.kind === 'plant')).toBe(true);
      }
    }
  }
});

test('every life whole on one of the mushroom pages (assets.ts GROWTH): a picture crosses over into the next in one texture', () => {
  for (const k of SHROOMS) {
    const pages = [...new Set([...k.grow, ...k.decay].map((f) => frames[f].atlas))];
    expect([k.name, pages]).toEqual([k.name, [expect.stringMatching(/^mushrooms-[01]$/)]]);
  }
});

test('mushrooms: only where the net comes up, after it has, clear of the trunks’ feet, within the buffer', () => {
  let fruiting = 0;
  for (const src of TEXTS) {
    const w = readWorld(src);
    const shrooms = w.get(MUSHROOMS);
    const rises = w.get(HYPHAE).rises;
    expect(shrooms.length).toBeLessThanOrEqual(SHROOMS_MAX);
    if (shrooms.length) fruiting++;
    for (const m of shrooms) {
      expect(SHROOMS[m.kind]).toBeDefined();
      // fruiting at its rise, within a troop's reach, coming up only after the net has reached the moss there
      const rise = rises[m.rise];
      expect(rise).toBeDefined();
      expect(Math.abs(rise!.x - m.x)).toBeLessThanOrEqual(100);
      expect(m.delay).toBeGreaterThan(rise!.birth);
      expect(w.surface.at(m.x).some((c) => c.kind === 'trunk')).toBe(false);
      expect(w.surface.at(m.x).some((c) => c.kind === 'mushroom')).toBe(true);
    }
  }
  // most forests fruit
  expect(fruiting).toBeGreaterThan(TEXTS.length * 0.6);
});

test('none at the world’s edges: the net comes up away from them, and no mushroom reaches into the margin in any of its lives', () => {
  for (const src of [...TEXTS, ...Array.from({ length: 60 }, (_, i) => `edge ${i} 🍄`)]) {
    const w = readWorld(src);
    for (const r of w.get(HYPHAE).rises) {
      expect(r.x).toBeGreaterThanOrEqual(WORLD.x0 + RISE_EDGE);
      expect(r.x).toBeLessThanOrEqual(WORLD.x1 - RISE_EDGE);
    }
    for (const m of w.get(MUSHROOMS)) {
      // its widest picture, wandered as far aside as a later life may
      const reach = SHROOMS[m.kind]!.reach * m.scale + 70;
      expect(m.x - reach).toBeGreaterThanOrEqual(WORLD.x0 + SHROOM_EDGE);
      expect(m.x + reach).toBeLessThanOrEqual(WORLD.x1 - SHROOM_EDGE);
      for (let n = 0; n < 6; n++) {
        const life = lifeAt(m, m.delay + n * 80 + 3, false);
        if (life) {
          expect(life.x - SHROOMS[m.kind]!.reach * m.scale).toBeGreaterThanOrEqual(WORLD.x0 + SHROOM_EDGE);
          expect(life.x + SHROOMS[m.kind]!.reach * m.scale).toBeLessThanOrEqual(WORLD.x1 - SHROOM_EDGE);
        }
      }
    }
  }
});

test('the season decides how much fruits: autumn more than winter', () => {
  const rises = Array.from({ length: 12 }, (_, i) => ({ x: -1500 + i * 260, birth: 3 + i * 0.5 }));
  const count = (season: number) => {
    let n = 0;
    for (let s = 1; s <= 40; s++)
      n += readShrooms(mulberry32(s), rises, season, createSurface(readWorld('').terrain), WORLD.x0, WORLD.x1).length;
    return n;
  };
  expect(count(2)).toBeGreaterThan(count(3) * 1.5);
  // in deep winter only the kinds that fruit then
  for (let s = 1; s <= 20; s++)
    for (const m of readShrooms(mulberry32(s), rises, 3, createSurface(readWorld('').terrain), WORLD.x0, WORLD.x1))
      expect(SHROOMS[m.kind]!.seasons[3]).toBeGreaterThan(0);
});

test('every forest fruits: FRUIT_LEAST troops at least, in any season, whatever chance says', () => {
  const troops = (src: string) =>
    new Set(
      readWorld(src)
        .get(MUSHROOMS)
        .map((m) => m.rise),
    ).size;
  for (let i = 0; i < 150; i++) expect(troops(`grove ${i} ${'snow winter'.slice(i % 11)}`)).toBeGreaterThanOrEqual(FRUIT_LEAST);
  // the sun card's text: a forest at the edge of winter, where chance alone fruits none of its eight places
  expect(troops('sunny glade ☀️')).toBeGreaterThanOrEqual(FRUIT_LEAST);
});

test('a mushroom’s lives play out: nothing before its delay, grows, stands, rots, is gone, comes back; reduced motion stands grown', () => {
  for (const src of TEXTS.slice(0, 12)) {
    const shrooms = readWorld(src).get(MUSHROOMS);
    for (const m of shrooms) {
      const k = SHROOMS[m.kind]!;
      expect(lifeAt(m, m.delay - 0.1, false)).toBeNull();
      expect(lifeAt(m, m.delay + 0.01, false)!.a).toBe(k.grow[0]!);
      expect(lifeAt(m, m.delay + GROW + 1, false)!.a).toBe(k.grow.at(-1)!);
      expect(lifeAt(m, m.delay + GROW + m.hold + DECAY - 0.01, false)!.sink).toBeGreaterThan(0.9);
      expect(lifeAt(m, m.delay + GROW + m.hold + DECAY + 1, false)).toBeNull();
      for (let t = 0; t < 300; t += 0.7) {
        const l = lifeAt(m, t, false);
        if (!l) continue;
        expect(l.k).toBeGreaterThanOrEqual(0);
        expect(l.k).toBeLessThanOrEqual(1);
        expect(Number.isFinite(l.x)).toBe(true);
      }
      expect(lifeAt(m, 0, true)!.a).toBe(k.grow.at(-1)!);
    }
    // the forest has fruited once every first mushroom has come up whole
    const last = Math.max(0, ...shrooms.map((m) => m.delay + GROW));
    expect(fruited(shrooms, 0)).toBe(shrooms.length ? 0 : 1);
    expect(fruited(shrooms, last)).toBe(1);
  }
});

// lifeAt and lifeStarts as they were before they walked on from the life last found: every past life from the first,
// each ask (the reference the new ones must match; GONE, CROSS, ROT, WANDER copied)
function hashedBefore(seed: number, n: number): number {
  let h = Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}
function lifeStartsBefore(m: Shroom, from: number, to: number): { n: number; t: number; x: number }[] {
  const out: { n: number; t: number; x: number }[] = [];
  let t = m.delay;
  for (let n = 0; t < to && n < 1000; n++) {
    if (t >= from) out.push({ n, t, x: n === 0 ? m.x : m.x + (hashedBefore(m.seed, n + 1000) * 2 - 1) * 70 });
    t += GROW + m.hold + DECAY + 6 + 10 * hashedBefore(m.seed, n);
  }
  return out;
}
function lifeAtBefore(m: Shroom, t: number): Life | null {
  const k = SHROOMS[m.kind]!;
  const grown = k.grow[k.grow.length - 1]!;
  let s = t - m.delay;
  if (s < 0) return null;
  let n = 0;
  for (;;) {
    const life = GROW + m.hold + DECAY + 6 + 10 * hashedBefore(m.seed, n);
    if (s < life) break;
    s -= life;
    n++;
  }
  const x = n === 0 ? m.x : m.x + (hashedBefore(m.seed, n + 1000) * 2 - 1) * 70;
  const play = (seq: GrowthFrame[], u: number) => {
    const f = Math.min(seq.length - 1, Math.max(0, u * (seq.length - 1)));
    const i = Math.min(seq.length - 2, Math.floor(f));
    return { a: seq[i]!, b: seq[i + 1]!, k: ramp(f - i, 0.6, 0.4) };
  };
  if (s < GROW) return { ...play(k.grow, s / GROW), x, sink: 0 };
  s -= GROW;
  if (s < m.hold) return { a: grown, b: grown, k: 0, x, sink: 0 };
  s -= m.hold;
  if (s < DECAY) {
    const u = s / DECAY;
    return { ...play(k.decay, Math.min(1, u / 0.75)), x, sink: Math.max(0, (u - 0.75) / 0.25) };
  }
  return null;
}

test('lifeAt and lifeStarts as before: frame by frame, jumping back and ahead, over hundreds of lives', () => {
  const r = mulberry32(7);
  let asked = 0;
  for (const src of TEXTS)
    for (const m of readWorld(src).get(MUSHROOMS)) {
      // the clock running on (a frame or a few seconds at a time), then asks anywhere in its first 600 lives
      const times: number[] = [];
      for (let t = 0; t < m.delay + 600; t += r() < 0.8 ? 1 / 60 + r() * 0.1 : r() * 5) times.push(t);
      for (let i = 0; i < 200; i++) times.push(m.delay + (r() - 0.1) * 30000);
      for (const t of times) {
        const now = lifeAt(m, t, false);
        const was = lifeAtBefore(m, t);
        asked++;
        // the start is summed now, the old loop took each life off t: the same to the last bits, so k and sink are
        // compared close, never which frames, where or whether
        expect(now === null).toBe(was === null);
        if (!now || !was) continue;
        expect([now.a, now.b, now.x]).toEqual([was.a, was.b, was.x]);
        expect(now.k).toBeCloseTo(was.k, 9);
        expect(now.sink).toBeCloseTo(was.sink, 9);
      }
      for (let i = 0; i < 40; i++) {
        const from = m.delay + (r() - 0.1) * 30000;
        const to = from + r() * (i % 4 ? 10 : 3000);
        expect(lifeStarts(m, from, to)).toEqual(lifeStartsBefore(m, from, to));
      }
      expect(lifeStarts(m, 0, 400)).toEqual(lifeStartsBefore(m, 0, 400));
      // into an array of the caller's (the player's, every frame): emptied first
      const out = [{ n: -1, t: -1, x: -1 }];
      expect(lifeStarts(m, 0, 400, out)).toBe(out);
      expect(out).toEqual(lifeStartsBefore(m, 0, 400));
      expect(lifeStarts(m, -Infinity, 400)).toEqual(lifeStartsBefore(m, -Infinity, 400));
    }
  expect(asked).toBeGreaterThan(30000);
});

test('lifeAt and lifeStarts on a time that isn’t finite, or a huge one: nothing, at once', () => {
  const m = readWorld('moss 3').get(MUSHROOMS)[0]!;
  const started = performance.now();
  for (const t of [NaN, Infinity, -Infinity, 1e12, 1e300, Number.MAX_VALUE]) {
    expect(lifeAt(m, t, false)).toBeNull();
    expect(lifeAt(m, t, true)).not.toBeNull();
    expect(lifeStarts(m, t, t + 10)).toEqual([]);
    expect(lifeStarts(m, NaN, t)).toEqual([]);
  }
  // no more than its lives (a thousand, past half a day): an endless window ends there
  const all = lifeStarts(m, 0, Infinity);
  expect(all.length).toBe(1000);
  expect(lifeAt(m, all.at(-1)!.t + 1, false)).not.toBeNull();
  expect(lifeAt(m, all.at(-1)!.t + 200, false)).toBeNull();
  // a mushroom read wrong (a delay or a hold that isn't finite) has no lives
  for (const bad of [{ delay: NaN }, { delay: Infinity }, { hold: NaN }, { hold: -Infinity }]) {
    const b = { ...m, ...bad };
    expect(lifeAt(b, 50, false)).toBeNull();
    expect(lifeStarts(b, 0, 400)).toEqual([]);
  }
  expect(performance.now() - started).toBeLessThan(200);
});
