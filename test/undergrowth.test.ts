import { expect, test } from 'bun:test';
import { WORLD } from '../src/modes/mycelium/ground';
import {
  DECAY,
  GROW,
  PLANTS_MAX,
  SHROOM_EDGE,
  SHROOMS,
  SHROOMS_MAX,
  fruited,
  lifeAt,
  readShrooms,
} from '../src/modes/mycelium/undergrowth';
import { RISE_EDGE } from '../src/modes/mycelium/hyphae';
import { createSurface } from '../src/modes/mycelium/space';
import { mulberry32 } from '../src/lang/rng';
import { HYPHAE, MUSHROOMS, PLANTS, readWorld, TREES } from '../src/modes/mycelium/world';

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
