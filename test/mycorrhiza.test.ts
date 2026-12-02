import { expect, test } from 'bun:test';
import { readGround, WORLD } from '../src/modes/mycelium/ground';
import { coverage, HYPHA_STRIDE, HYPHAE_DEEPEST, HYPHAE_POINTS, HYPHAE_STRANDS } from '../src/modes/mycelium/hyphae';
import { ROOT_LINES, ROOT_POINTS, ROOT_STRIDE } from '../src/modes/mycelium/roots';
import { Ribbons } from '../src/modes/mycelium/ribbon';
import { HYPHAE, readWorld, ROOTS, TREES } from '../src/modes/mycelium/world';

const TEXTS = ['', 'under the spruces\nneedles and moss', '🍄🐌🪲', ...Array.from({ length: 12 }, (_, i) => `dig ${i}`)];
const BURIED = ['stone', 'treasure'] as const;

test('roots: from their tree, never through what lies buried, within their buffers', () => {
  for (const src of TEXTS) {
    const w = readWorld(src);
    const roots = w.get(ROOTS);
    const trees = w.get(TREES);
    expect(roots.length).toBeLessThanOrEqual(ROOT_LINES);
    expect(roots.reduce((s, r) => s + r.pts.length / ROOT_STRIDE, 0)).toBeLessThanOrEqual(ROOT_POINTS);
    // every tree has roots, its main ones leaving from under its trunk
    for (const [n, t] of trees.entries()) {
      const own = roots.filter((r) => r.tree === n && r.along0 === 0);
      expect(own.length).toBeGreaterThan(4);
      for (const r of own) expect(Math.abs(r.pts[0]! - t.x)).toBeLessThan(120);
    }
    for (const r of roots)
      for (let k = 0; k < r.pts.length; k += ROOT_STRIDE) {
        const [x, d, rad] = [r.pts[k]!, r.pts[k + 1]!, r.pts[k + 2]!];
        expect(Number.isFinite(x + d + rad)).toBe(true);
        const hit = w.soil.nearest(x, d, 40, BURIED);
        if (hit) expect(hit.dist).toBeGreaterThanOrEqual(-1e-6);
      }
  }
});

test('the net: under the moss, a few loose strands below it, around what lies buried, a link between every two neighbours', () => {
  let deepNets = 0;
  for (const src of TEXTS) {
    const w = readWorld(src);
    const h = w.get(HYPHAE);
    const trees = w.get(TREES);
    expect(h.pts.length / HYPHA_STRIDE).toBeLessThanOrEqual(HYPHAE_POINTS);
    expect(h.strands.length).toBeLessThanOrEqual(HYPHAE_STRANDS);
    // the net keeps above 820; a few loose strands wander on below it
    const below = new Set<number>();
    for (const [s, [f, n]] of h.strands.entries())
      for (let j = f; j < f + n; j++) {
        const v = j * HYPHA_STRIDE;
        const [x, d, r] = [h.pts[v]!, h.pts[v + 1]!, h.pts[v + 2]!];
        expect(Number.isFinite(x + d + r)).toBe(true);
        expect(d).toBeGreaterThan(w.soil.mossDepth(x) - 1);
        expect(d).toBeLessThanOrEqual(HYPHAE_DEEPEST);
        if (d > 820) below.add(s);
        // a thread may brush a stone, never run through it
        const hit = w.soil.nearest(x, d, 40, BURIED);
        if (hit) expect(hit.dist).toBeGreaterThan(-r - 0.5);
      }
    // (forks of the loose strands count too, so a few more than the 3–6 that set out)
    expect(below.size).toBeLessThan(40);
    if (below.size) deepNets++;
    // a link is two cords, one from each tree
    const cords = h.strands.filter(([f]) => h.pts[f * HYPHA_STRIDE + 6] === 1).length;
    expect(cords).toBeGreaterThanOrEqual(2 * (trees.length - 1) - 2);
    // where it comes up: apart, off the trunks (a trunk would hide the mushrooms)
    for (const [i, a] of h.rises.entries()) {
      for (const t of trees) expect(Math.abs(t.x - a.x)).toBeGreaterThan(130);
      for (const b of h.rises.slice(i + 1)) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(150);
    }
  }
  expect(deepNets).toBeGreaterThan(TEXTS.length / 2);
});

test('the net keeps off the world’s sides: hardly a strand runs on into one', () => {
  let strands = 0;
  let atSide = 0;
  for (let i = 0; i < 40; i++) {
    const h = readWorld(`moss ${i}`).get(HYPHAE);
    for (const [first, count] of h.strands) {
      const x = h.pts[(first + count - 1) * HYPHA_STRIDE]!;
      strands++;
      if (x < WORLD.x0 + 30 || x > WORLD.x1 - 30) atSide++;
    }
  }
  // was about 3 % (a thousand of 31,000) before the net kept off them
  expect(atSide / strands).toBeLessThan(1e-3);
});

test('the net grows after the roots it lives on, and its coverage runs from 0 to 1 with its slice’s age', () => {
  for (const src of TEXTS) {
    const h = readWorld(src).get(HYPHAE);
    expect(h.births[0]!).toBeGreaterThan(0);
    expect(coverage(h, 0)).toBe(0);
    expect(coverage(h, h.grown)).toBe(1);
    let last = 0;
    for (let age = 0; age <= h.grown + 1; age += 0.25) {
      const c = coverage(h, age);
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
    // it takes a while: a slice is watched growing, not shown full
    expect(h.grown).toBeGreaterThan(8);
    expect(coverage(h, 2)).toBeLessThan(0.2);
  }
});

test('the net starts from a few spores under the moss: it digs down first, and comes up only once it has reached the roots', () => {
  for (const src of TEXTS) {
    const w = readWorld(src);
    const h = w.get(HYPHAE);
    const at = (j: number, k: number) => h.pts[j * HYPHA_STRIDE + k]!;
    const count = h.pts.length / HYPHA_STRIDE;
    // what grows first lies just under the moss, and in the first seconds nothing has dug deep
    let first = 0;
    for (let j = 1; j < count; j++) if (at(j, 3) < at(first, 3)) first = j;
    expect(at(first, 1) - w.soil.mossDepth(at(first, 0))).toBeLessThan(30);
    for (let j = 0; j < count; j++) if (at(j, 3) < 2) expect(at(j, 1) - w.soil.mossDepth(at(j, 0))).toBeLessThan(120);
    // only a few spots to start with: little of the net by 5 s (it was half before the spores)
    expect(coverage(h, 5)).toBeLessThan(0.15);
    // nothing comes up before the spores' strands have reached a root
    for (const rise of h.rises) expect(rise.birth).toBeGreaterThan(2.5);
  }
});

test('where the net comes up: a cord thickening to just under the moss, fine threads climbing off its top stretch', () => {
  let knots = 0;
  for (const src of TEXTS) {
    const h = readWorld(src).get(HYPHAE);
    const at = (j: number, k: number) => h.pts[j * HYPHA_STRIDE + k]!;
    h.rises.forEach((rise, i) => {
      // every strand leading to it, each point marked with it
      const own = h.strands.filter(([f, n]) => Array.from({ length: n }, (_, k) => at(f + k, 9)).every((m) => m === i + 1));
      if (!own.length) return;
      // the cord: a strand ending at the rise as a cord (none where the net only reached up on its own: too few rose);
      // a knot's thread fusing back into its top ends there too, thin
      const cord = own.find(([f, n]) => Math.abs(at(f + n - 1, 0) - rise.x) <= 1 && at(f + n - 1, 2) > 1.3);
      if (!cord) return;
      const top = cord[0] + cord[1] - 1;
      expect(at(top, 2)).toBeGreaterThan(at(cord[0], 2) * 1.5);
      // the knot: short threads off the cord's top stretch, climbing up toward the moss
      const onCord = (j: number) =>
        Array.from({ length: cord[1] }, (_, k) => cord[0] + k).some((c) => Math.hypot(at(c, 0) - at(j, 0), at(c, 1) - at(j, 1)) < 1);
      const knot = own.filter(([f, n]) => f !== cord[0] && n < 30 && onCord(f) && at(f, 1) - at(top, 1) < 70);
      expect(knot.length).toBeGreaterThanOrEqual(4);
      const climbing = knot.filter(([f, n]) => at(f + n - 1, 1) < at(f, 1) - 5);
      expect(climbing.length).toBeGreaterThanOrEqual(knot.length * 0.7);
      knots++;
    });
  }
  expect(knots).toBeGreaterThan(TEXTS.length * 4);
});

test('roots and net: the same for a text and slice, another forest in the next slice', () => {
  const src = 'under the spruces';
  const a = readWorld(src);
  const b = readWorld(src);
  const c = readWorld(src, { slice: 1 });
  expect(b.get(ROOTS)).toEqual(a.get(ROOTS));
  expect(b.get(HYPHAE).pts).toEqual(a.get(HYPHAE).pts);
  expect(c.get(HYPHAE).pts).not.toEqual(a.get(HYPHAE).pts);
});

test('every root and strand fits the layers’ ribbon buffers: none is left out of the picture', () => {
  for (const src of TEXTS) {
    const g = readGround(src);
    const w = readWorld(src);
    const roots = new Ribbons(ROOT_POINTS, ROOT_LINES, { extra: ROOT_STRIDE - 3, caps: true });
    for (const r of w.get(ROOTS))
      expect(roots.add(g, r.pts, 0, r.pts.length / ROOT_STRIDE, { widen: 3, pad: 4 }, undefined, r.along0)).toBeGreaterThanOrEqual(0);
    const h = w.get(HYPHAE);
    const net = new Ribbons(HYPHAE_POINTS, HYPHAE_STRANDS, { extra: HYPHA_STRIDE - 3, caps: true });
    for (const [f, n] of h.strands) expect(net.add(g, h.pts, f, n, { widen: 1, pad: 7 })).toBeGreaterThanOrEqual(0);
  }
});
