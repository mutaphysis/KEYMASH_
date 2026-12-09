import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { mulberry32 } from '../src/lang/rng';
import { heightAt, mossAt, SOIL_TILE, STRIP_H, WORLD } from '../src/modes/mycelium/ground';
import type { Terrain } from '../src/modes/mycelium/ground';
import { createSoil, createSurface, HORIZON, soilHorizon, STEER_AHEAD } from '../src/modes/mycelium/space';
import type { Shape, SoilSpace } from '../src/modes/mycelium/space';
import { readWorld, TREES } from '../src/modes/mycelium/world';

/** a text's terrain and its soil's claims (a Ground leaves the claims behind in the world) */
const soiled = (src: string) => {
  const w = readWorld(src);
  return { ...w.terrain, soil: w.soil };
};

const flat: Terrain = {
  waves: [],
  bumps: [],
  bands: [220, 360, 540],
  drift: [12, -40],
  moss: [],
  ridge: [],
};

/** the exact distance from a point to a disc's or a capsule chain's edge (capsules of one radius), by brute force */
function exact(s: Shape, x: number, d: number): number {
  if (s.kind === 'disc') return Math.hypot(x - s.x, d - s.depth) - s.r;
  if (s.kind !== 'capsules') throw new Error('exact: discs and capsules only');
  let best = Infinity;
  const p = s.pts;
  const n = p.length / 3;
  for (let i = 0; i < Math.max(1, n - 1); i++) {
    const j = Math.min(i + 1, n - 1);
    const [ax, ad, bx, bd] = [p[i * 3]!, p[i * 3 + 1]!, p[j * 3]!, p[j * 3 + 1]!];
    const l2 = (bx - ax) ** 2 + (bd - ad) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (d - ad) * (bd - ad)) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, d - ad - (bd - ad) * t) - p[i * 3 + 2]!);
  }
  return best;
}

/** a soil full of random discs and capsule chains (one radius per chain), and the shapes */
function field(seed: number, n: number): { soil: SoilSpace; shapes: Shape[] } {
  const r = mulberry32(seed);
  const soil = createSoil(flat);
  const shapes: Shape[] = [];
  for (let i = 0; i < n; i++) {
    let s: Shape;
    if (r() < 0.6) s = { kind: 'disc', x: -600 + r() * 1200, depth: 100 + r() * 900, r: 6 + r() * 50 };
    else {
      const k = 2 + Math.floor(r() * 5);
      const rad = 2 + r() * 10;
      const pts = new Float32Array(k * 3);
      let x = -600 + r() * 1200;
      let d = 100 + r() * 900;
      for (let j = 0; j < k; j++) {
        pts.set([x, d, rad], j * 3);
        x += -60 + r() * 120;
        d += -60 + r() * 120;
      }
      s = { kind: 'capsules', pts };
    }
    soil.claim(r() < 0.5 ? 'stone' : 'root', `f${i % 3}`, s);
    shapes.push(s);
  }
  return { soil, shapes };
}

test('soil: nearest, free and kinds on plain shapes', () => {
  const soil = createSoil(flat);
  const disc = soil.claim('stone', 'buried', { kind: 'disc', x: 0, depth: 500, r: 20 });
  const pts = new Float32Array([200, 300, 5, 300, 300, 5, 300, 400, 10]);
  const chain = soil.claim('root', 'roots', { kind: 'capsules', pts });
  const pool = soil.claim('pool', 'pools', { kind: 'hollow', x: -600, depth: 1000, halfWidth: 300, up: 100, down: 200, seed: 1 });
  expect([disc, chain, pool]).toEqual([0, 1, 2]);
  expect(soil.claims.map((c) => c.kind)).toEqual(['stone', 'root', 'pool']);

  const h = soil.nearest(50, 500, 100)!;
  expect(h.id).toBe(disc);
  expect(h.dist).toBeCloseTo(30);
  expect(h.nx).toBeCloseTo(1);
  expect(h.nd).toBeCloseTo(0);
  expect(h.owner).toBe('buried');
  expect(soil.nearest(50, 500, 29)).toBeNull();
  expect(soil.free(45, 500, 25)).toBe(false);
  expect(soil.free(45.01, 500, 25)).toBe(true);
  expect(soil.free(30, 500, 25, ['root'])).toBe(true);
  // inside: negative, the way out
  const inside = soil.nearest(5, 500, 10)!;
  expect(inside.dist).toBeCloseTo(-15);
  expect(inside.nx).toBeCloseTo(1);

  // a chain: over its first link, then by its second, whose radius runs from 5 to 10
  const above = soil.nearest(250, 290, 50, ['root'])!;
  expect(above.id).toBe(chain);
  expect(above.dist).toBeCloseTo(5);
  expect(above.nd).toBeCloseTo(-1);
  expect(soil.nearest(310, 350, 50, ['root'])!.dist).toBeCloseTo(10 - 7.5);
  expect(soil.nearest(310, 350, 50, ['stone'])).toBeNull();

  // a hollow: exact on its axes' ends, never more than the true distance elsewhere, negative inside
  expect(soil.nearest(-600, 850, 100, ['pool'])!.dist).toBeCloseTo(50);
  expect(soil.nearest(-600, 850, 100, ['pool'])!.nd).toBeCloseTo(-1);
  expect(soil.nearest(-600, 1000, 1000, ['pool'])!.dist).toBeLessThan(0);
  for (const [x, d] of [
    [-200, 1000],
    [-300, 800],
    [-950, 1300],
  ] as const) {
    let truth = Infinity;
    for (let a = 0; a < Math.PI * 2; a += 0.001) {
      const ex = -600 + 300 * Math.cos(a);
      const ed = 1000 + Math.sin(a) * (Math.sin(a) < 0 ? 100 : 200);
      truth = Math.min(truth, Math.hypot(x - ex, d - ed));
    }
    const got = soil.nearest(x, d, 2000, ['pool'])!.dist;
    expect(got).toBeGreaterThan(0);
    expect(got).toBeLessThanOrEqual(truth + 1e-9);
  }
});

test('soil: the grid finds what a look at every claim finds', () => {
  const { soil, shapes } = field(7, 400);
  const r = mulberry32(99);
  for (let i = 0; i < 2000; i++) {
    const x = -700 + r() * 1400;
    const d = r() * 1100;
    const reach = r() * 80;
    let truth = Infinity;
    for (const s of shapes) truth = Math.min(truth, exact(s, x, d));
    const hit = soil.nearest(x, d, reach);
    if (truth > reach) expect(hit).toBeNull();
    else expect(hit!.dist).toBeCloseTo(truth, 9);
    const rad = r() * 30;
    expect(soil.free(x, d, rad)).toBe(truth > rad);
  }
});

test('soil: a claim made after its kinds were asked for is found, whatever array asks for them', () => {
  const soil = createSoil(flat);
  const shapes: { kind: 'stone' | 'root' | 'hypha'; s: Shape }[] = [];
  const r = mulberry32(5);
  // arrays of the same kinds in another order, with a repeat, made anew: one grid, the same answers
  const asks = () => [['stone', 'root'], ['root', 'stone', 'root'], ['hypha'], undefined] as const;
  for (let i = 0; i < 300; i++) {
    const kind = (['stone', 'root', 'hypha'] as const)[i % 3]!;
    const x = -600 + r() * 1200;
    const d = r() * 1000;
    const s: Shape =
      kind === 'stone'
        ? { kind: 'disc', x, depth: d, r: 5 + r() * 30 }
        : { kind: 'capsules', pts: new Float32Array([x, d, 4, x + 40, d + 30, 4]) };
    soil.claim(kind, 'test', s);
    shapes.push({ kind, s });
    // after every few claims, asked anew: what was claimed since must be there
    if (i % 7) continue;
    for (let q = 0; q < 20; q++) {
      const qx = -700 + r() * 1400;
      const qd = r() * 1100;
      const rad = r() * 40;
      for (const kinds of asks()) {
        let truth = Infinity;
        for (const c of shapes) if (!kinds || (kinds as readonly string[]).includes(c.kind)) truth = Math.min(truth, exact(c.s, qx, qd));
        expect(soil.free(qx, qd, rad, kinds && [...kinds])).toBe(truth > rad);
      }
    }
  }
});

test('soil: steer keeps a heading that is clear, slides along what is in the way, turns out of what it is in', () => {
  const soil = createSoil(flat);
  soil.claim('stone', 'buried', { kind: 'disc', x: 0, depth: 500, r: 50 });
  // nothing near: the heading as it was
  expect(soil.steer(-200, 500, 0.3, 4)).toBe(0.3);
  // heading away from it, near it: as it was
  expect(soil.steer(-56, 500, Math.PI, 4)).toBe(Math.PI);
  // straight at it, a little above its middle: along it, over the top (the side nearer the heading)
  const a = soil.steer(-56, 499, 0, 4);
  expect(Math.cos(a)).toBeCloseTo(0, 1);
  expect(Math.sin(a)).toBeLessThan(0);
  // a little below, or heading a little down: under it
  expect(Math.sin(soil.steer(-56, 501, 0, 4))).toBeGreaterThan(0);
  expect(Math.sin(soil.steer(-56, 499, 0.05, 4))).toBeGreaterThan(0);
  // inside: out of it
  const out = soil.steer(-30, 500, 0, 4);
  expect(Math.cos(out)).toBeLessThan(0);
  // only the kinds asked about
  expect(soil.steer(-56, 499, 0.05, 4, ['root'])).toBe(0.05);
});

test('soil: a walk steered every step never goes into anything', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { soil } = field(seed, 220);
    const r = mulberry32(seed * 31);
    for (const rad of [1.5, 4, 10]) {
      const step = Math.max(rad, STEER_AHEAD);
      // a free place to start
      let x = 0;
      let d = 0;
      do {
        x = -500 + r() * 1000;
        d = 150 + r() * 800;
      } while (!soil.free(x, d, rad + 1));
      let heading = r() * Math.PI * 2;
      let walls = 0;
      for (let i = 0; i < 3000; i++) {
        // wander, and turn back toward the middle when far out
        heading += (r() - 0.5) * 0.6;
        if (Math.hypot(x, d - 550) > 650) heading = Math.atan2(550 - d, -x) + (r() - 0.5);
        const h = soil.steer(x, d, heading, rad);
        if (h !== heading) walls++;
        heading = h;
        const go = step * (0.5 + 0.5 * r());
        x += Math.cos(h) * go;
        d += Math.sin(h) * go;
        const hit = soil.nearest(x, d, rad);
        if (hit) expect(hit.dist).toBeGreaterThan(rad - 1e-6);
      }
      // it did meet things on the way
      expect(walls).toBeGreaterThan(20);
    }
  }
});

test('soil: how deep the moss reaches, from the strip as render.ts lays it', () => {
  const g = soiled('under the spruces');
  for (let x = WORLD.x0; x <= WORLD.x1; x += 25) {
    const m = g.soil.mossDepth(x);
    expect(m).toBeCloseTo(STRIP_H * (0.57 * mossAt(g, x) - 0.1));
    expect(m).toBeGreaterThan(30);
    expect(m).toBeLessThan(110);
  }
});

/** soil.glsl's constants, read off the shader: the test follows it when it changes */
const glsl = readFileSync(new URL('../src/modes/mycelium/shaders/soil.glsl', import.meta.url), 'utf8');
const num = (name: string) => Number(new RegExp(`const float ${name} = ([\\d.]+);`).exec(glsl)![1]);

test('soil: the horizons port soil.glsl: its constants, and a reading of its formulas at sample points', () => {
  expect<number>(HORIZON.patch).toBe(num('PATCH'));
  expect<number>(HORIZON.swell).toBe(num('SWELL'));
  expect<number>(HORIZON.tongue).toBe(num('TONGUE'));
  expect<number>(HORIZON.pockets).toBe(num('POCKETS'));
  expect<number>(HORIZON.lens).toBe(num('LENS'));
  expect(glsl).toContain(`fbm(vw / vec2(${HORIZON.swellScale[0]}.0, ${HORIZON.swellScale[1]}.0) + uDrift)`);
  expect(glsl).toContain(`fbm(vw / vec2(${HORIZON.tongueScale[0]}.0, ${HORIZON.tongueScale[1]}.0) + uDrift + 17.0)`);
  expect(glsl).toContain(`(hash12(v + 91.0) - 0.5) * ${HORIZON.jitter}.0`);
  expect(glsl).toContain(`vec2 pw = vw / ${HORIZON.pocketScale}.0 + uDrift * 1.3 + 40.0;`);
  expect(glsl).toContain('return d < uBands.x ? 3.0 : d < uBands.y ? 2.0 : d < uBands.z ? 0.0 : 1.0;');

  // the shader's functions as written there, on two-vectors (the hash in 32-bit floats, as the GPU runs it)
  type V = [number, number];
  const f = Math.fround;
  const fr = (v: number) => v - Math.floor(v);
  const hash12 = ([px, py]: V) => {
    let p3 = [fr(f(f(px) * f(0.1031))), fr(f(f(py) * f(0.1031))), fr(f(f(px) * f(0.1031)))];
    const dot = f(f(f(p3[0]! * f(p3[1]! + f(33.33))) + f(p3[1]! * f(p3[2]! + f(33.33)))) + f(p3[2]! * f(p3[0]! + f(33.33))));
    p3 = p3.map((c) => f(c + dot));
    return fr(f(f(p3[0]! + p3[1]!) * p3[2]!));
  };
  const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;
  const vnoise = ([px, py]: V) => {
    const i: V = [Math.floor(px), Math.floor(py)];
    const s = [px - i[0], py - i[1]].map((t) => t * t * (3 - 2 * t)) as V;
    return mix(mix(hash12(i), hash12([i[0] + 1, i[1]]), s[0]), mix(hash12([i[0], i[1] + 1]), hash12([i[0] + 1, i[1] + 1]), s[0]), s[1]);
  };
  const add = (p: V, k: number): V => [p[0] + k, p[1] + k];
  const mul = (p: V, k: number): V => [p[0] * k, p[1] * k];
  const fbm = (p: V) => 0.55 * vnoise(p) + 0.3 * vnoise(add(mul(p, 2.03), 7.1)) + 0.15 * vnoise(add(mul(p, 4.1), 3.3));
  const horizon = (d: number, b: number[]) => (d < b[0]! ? 3 : d < b[1]! ? 2 : d < b[2]! ? 0 : 1);
  const HEX_K = 3.4641016;
  /** soil(): the hex grid around the pixel; soilTap's bent depth per vertex; the horizon of the vertex weighted most */
  const reading = (world: V, depth: number, bands: number[], uDrift: V) => {
    const uv: V = [world[0] / SOIL_TILE, -world[1] / SOIL_TILE];
    const st = mul(uv, HEX_K / num('PATCH'));
    const sk: V = [st[0] - 0.57735027 * st[1], 1.15470054 * st[1]];
    const b: V = [Math.floor(sk[0]), Math.floor(sk[1])];
    const fv: V = [sk[0] - b[0], sk[1] - b[1]];
    const z = 1 - fv[0] - fv[1];
    const [w, vs]: [number[], V[]] =
      z > 0
        ? [
            [z, fv[1], fv[0]],
            [b, [b[0], b[1] + 1], [b[0] + 1, b[1]]],
          ]
        : [
            [-z, 1 - fv[1], 1 - fv[0]],
            [
              [b[0] + 1, b[1] + 1],
              [b[0] + 1, b[1]],
              [b[0], b[1] + 1],
            ],
          ];
    const tap = (v: V) => {
      const stv = mul([v[0] + 0.5 * v[1], 0.8660254 * v[1]], (num('PATCH') / HEX_K) * SOIL_TILE);
      const vw: V = [stv[0], -stv[1]];
      let d = depth + world[1] - vw[1];
      d += (fbm([vw[0] / 620 + uDrift[0], vw[1] / 380 + uDrift[1]]) - 0.5) * num('SWELL');
      d += (fbm(add([vw[0] / 150 + uDrift[0], vw[1] / 110 + uDrift[1]], 17)) - 0.5) * num('TONGUE');
      d += (hash12(add(v, 91)) - 0.5) * 40;
      const pw = add([vw[0] / 170 + uDrift[0] * 1.3, vw[1] / 170 + uDrift[1] * 1.3], 40);
      if (vnoise(pw) > num('POCKETS')) d += vnoise(add(mul(pw, 0.37), 9)) < 0.5 ? -num('LENS') : num('LENS');
      return horizon(d, bands);
    };
    const top = w[0]! >= w[1]! && w[0]! >= w[2]! ? 0 : w[1]! >= w[2]! ? 1 : 2;
    // soil.glsl's texture layers (3 leafy, 2 dark, 0 plain, 1 stony) as horizons, 0 leafy … 3 stony
    return [2, 3, 1, 0][tap(vs[top]!)]!;
  };

  for (const src of ['under the spruces', 'a', '🍄🐌🪲']) {
    const g = soiled(src);
    for (let i = 0; i < 1500; i++) {
      const x = WORLD.x0 + ((i * 7919) % 3750);
      const depth = (i * 104729) % 1600;
      const y = heightAt(g, x) - depth;
      expect<number>(g.soil.horizonAt(x, depth)).toBe(reading([x, y], depth, g.bands, g.drift));
      expect(soilHorizon(x, y, depth, g.bands, g.drift)).toBe(g.soil.horizonAt(x, depth));
    }
  }
});

test('soil: the horizons follow depth on average, the borders bent', () => {
  for (const src of ['', 'under the spruces', 'grove 12', '\0\0']) {
    const g = soiled(src);
    const mean: number[] = [];
    let bent = 0;
    for (let d = 0; d < 1400; d += 100) {
      let sum = 0;
      let n = 0;
      for (let x = WORLD.x0; x <= WORLD.x1; x += 11, n++) {
        const h = g.soil.horizonAt(x, d + 50);
        sum += h;
        const straight = d + 50 < g.bands[0] ? 0 : d + 50 < g.bands[1] ? 1 : d + 50 < g.bands[2] ? 2 : 3;
        if (h !== straight) bent++;
      }
      mean.push(sum / n);
    }
    // deeper on average (a pocket of humus down in the gravel may dip a bin a little)
    for (let i = 1; i < mean.length; i++) expect(mean[i]!).toBeGreaterThanOrEqual(mean[i - 1]! - 0.1);
    expect(mean[0]!).toBeLessThan(0.6);
    expect(mean.at(-1)!).toBeGreaterThan(2.6);
    expect(bent).toBeGreaterThan(100);
  }
});

test('surface: claims, free, what is at a place, the top', () => {
  const s = createSurface(flat);
  const a = s.claim('trunk', 'trees', 100, 200);
  const b = s.claim('molehill', 'moles', 180, 260, (x) => 30 * Math.max(0, 1 - Math.abs(x - 220) / 40));
  expect(s.claims.map((c) => c.id)).toEqual([a, b]);
  expect(s.free(0, 100)).toBe(true);
  expect(s.free(0, 101)).toBe(false);
  expect(s.free(201, 179)).toBe(false);
  expect(s.free(201, 260, ['trunk'])).toBe(true);
  expect(s.free(201, 260, ['molehill'])).toBe(false);
  expect(s.at(190).map((c) => c.owner)).toEqual(['moles', 'trees']);
  expect(s.at(50)).toEqual([]);
  expect(s.topAt(150)).toBe(0);
  expect(s.topAt(220)).toBeCloseTo(30);
  expect(s.topAt(250)).toBeCloseTo(7.5);
  expect(s.topAt(300)).toBe(0);
});

test("surface: the walks: the floor over the whole world, the front trunks' bark joined at their feet, all connected", () => {
  for (const src of ['', 'under the spruces', '🍄🐌🪲', ...Array.from({ length: 30 }, (_, i) => `grove ${i}`)]) {
    const w = readWorld(src);
    const g = { surface: w.surface, trees: w.get(TREES) };
    const walks = g.surface.walks();
    expect(g.surface.walks()).toBe(walks);
    const floor = walks.filter((w) => w.kind === 'floor');
    const bark = walks.filter((w) => w.kind === 'bark');
    // the floor, end to end, along its top
    expect(floor[0]!.pts[0]).toBe(WORLD.x0);
    expect(floor.at(-1)!.pts.at(-2)).toBe(WORLD.x1);
    for (let i = 1; i < floor.length; i++) expect(floor[i]!.pts[0]).toBe(floor[i - 1]!.pts.at(-2)!);
    for (const w of floor) for (let i = 0; i < w.pts.length; i += 2) expect(w.pts[i + 1]).toBeCloseTo(g.surface.topAt(w.pts[i]!), 3);
    // one bark per front tree, from inside its foot up toward its crown
    const front = g.trees.filter((t) => t.depth < 0.5);
    expect(bark.length).toBe(front.length);
    for (const w of bark) {
      const foot = g.surface.claims[w.on]!;
      expect(foot.kind).toBe('trunk');
      expect(w.pts[0]).toBeGreaterThan(foot.x0);
      expect(w.pts[0]).toBeLessThan(foot.x1);
      expect(w.pts.at(-1)! - w.pts[1]!).toBeGreaterThan(300);
      // joined to the floor at its foot, both ways
      const ends = w.joins.map((j) => walks[j.to]!);
      expect(ends.length).toBe(2);
      for (const j of w.joins) {
        expect(j.at).toBe(0);
        const o = walks[j.to]!;
        expect(o.kind).toBe('floor');
        expect(o.pts[j.toAt === 0 ? 0 : o.pts.length - 2]).toBeCloseTo(w.pts[0]!, 3);
        expect(o.joins).toContainEqual({ at: j.toAt, to: walks.indexOf(w), toAt: 0 });
      }
    }
    // everything reachable from the floor's first stretch
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length)
      for (const j of walks[todo.pop()!]!.joins)
        if (!seen.has(j.to)) {
          seen.add(j.to);
          todo.push(j.to);
        }
    expect(seen.size).toBe(walks.length);
  }
});

test('surface: a way up at the very edge of the world meets the floor there', () => {
  const s = createSurface(flat);
  const id = s.claim('log', 'deadwood', WORLD.x0 - 50, WORLD.x0 + 50);
  s.walk(id, new Float32Array([WORLD.x0 - 10, 0, WORLD.x0 + 40, 30]));
  const walks = s.walks();
  expect(walks.map((w) => w.kind)).toEqual(['floor', 'log']);
  expect(walks[1]!.joins).toEqual([{ at: 0, to: 0, toAt: 0 }]);
  expect(walks[0]!.joins).toEqual([{ at: 0, to: 1, toAt: 0 }]);
});
