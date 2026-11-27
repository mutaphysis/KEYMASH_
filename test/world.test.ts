import { expect, test } from 'bun:test';
import { hash, mulberry32 } from '../src/lang/rng';
import { readGround, WORLD } from '../src/modes/mycelium/ground';
import { treeSeason } from '../src/modes/mycelium/crown';
import { FAR_MAX, FAR_RAG, FAR_REACH, FAR_ROWS, FAR_SWING, farBox, farFloorAt, readFar } from '../src/modes/mycelium/far';
import { BURIED, CLIMATE, CROWN, FAR, FEATURES, HYPHAE, partOf, readWorld, ROOTS, saltOf, TREES } from '../src/modes/mycelium/world';
import type { Feature, Stage } from '../src/modes/mycelium/world';

const feature = (id: string, stage: Stage, read: Feature['read'] = () => id, after?: string[]): Feature => ({ id, stage, after, read });

test('features run terrain first, then by stage, in their order within a stage', () => {
  const ran: string[] = [];
  const log = (id: string, stage: Stage, after?: string[]) =>
    feature(
      id,
      stage,
      (w) => {
        expect(w.terrain.bands.length).toBe(3);
        ran.push(id);
        return id;
      },
      after,
    );
  const w = readWorld('x', {
    features: [
      log('worm', 'fauna'),
      log('root', 'soil'),
      log('fern', 'surface'),
      log('pool', 'soil'),
      log('oak', 'flora'),
      log('rain', 'climate'),
      log('hypha', 'soil', ['root']),
    ],
  });
  expect(ran).toEqual(['oak', 'rain', 'root', 'pool', 'hypha', 'fern', 'worm']);
  expect(w.parts.get('hypha')).toBe('hypha');
  expect([...w.parts.keys()]).toEqual(ran);
});

test('after: unknown, later, cyclic or doubled features throw before anything is read', () => {
  let read = 0;
  const f = (id: string, stage: Stage, after?: string[]) =>
    feature(
      id,
      stage,
      () => {
        read++;
      },
      after,
    );
  expect(() => readWorld('x', { features: [f('a', 'soil', ['nope'])] })).toThrow("isn't a feature");
  expect(() => readWorld('x', { features: [f('a', 'flora', ['b']), f('b', 'soil')] })).toThrow('runs later');
  expect(() => readWorld('x', { features: [f('a', 'soil', ['b']), f('b', 'soil')] })).toThrow('runs later');
  expect(() => readWorld('x', { features: [f('a', 'soil', ['b']), f('b', 'soil', ['a'])] })).toThrow('runs later');
  expect(() => readWorld('x', { features: [f('a', 'soil', ['a'])] })).toThrow('runs later');
  expect(() => readWorld('x', { features: [f('a', 'soil'), f('a', 'fauna')] })).toThrow('two features');
  expect(read).toBe(0);
  // in order, it reads
  readWorld('x', { features: [f('b', 'soil'), f('a', 'soil', ['b']), f('c', 'fauna', ['a'])] });
  expect(read).toBe(3);
});

test('get: earlier stages and what is listed in after; nothing else', () => {
  const a = feature('a', 'flora');
  const b = feature('b', 'soil', (w) => w.get(a));
  expect(readWorld('x', { features: [a, b] }).get(b)).toBe('a');
  const sameStage = feature('c', 'flora', (w) => w.get(a));
  expect(() => readWorld('x', { features: [a, sameStage] })).toThrow('not in its after');
  const listed = feature('c', 'flora', (w) => w.get(a), ['a']);
  expect(readWorld('x', { features: [a, listed] }).get(listed)).toBe('a');
  const later = feature('d', 'fauna');
  const early = feature('e', 'flora', (w) => w.get(later));
  expect(() => readWorld('x', { features: [early, later] })).toThrow("hasn't run");
  // a finished world gives anything that ran, nothing that didn't
  const w = readWorld('x', { features: [a, later] });
  expect(w.get(later)).toBe('d');
  expect(() => w.get(feature('z', 'soil'))).toThrow("hasn't run");
  expect(partOf(w, a)).toBe('a');
  expect(() => partOf(w, feature('z', 'soil'))).toThrow("wasn't read");
});

test('the climate: read in its stage, there for every stage after it, never before', () => {
  expect(() => readWorld('x', { features: [...FEATURES, feature('f', 'flora', (w) => w.climate)] })).toThrow('climate stage');
  expect(() => readWorld('x', { features: [...FEATURES, feature('f', 'climate', (w) => w.climate)] })).toThrow('climate stage');
  const w = readWorld('x', { features: [...FEATURES, feature('s', 'soil', (w) => w.climate.season)] });
  expect(w.get(feature('s', 'soil'))).toBe(w.get(CROWN).season);
  expect(w.climate).toBe(w.get(CLIMATE));
  // a world without a climate feature is calm
  expect(readWorld('x', { features: [feature('s', 'soil', (w) => w.climate.rain)] }).climate.rain).toBe(0);
  // a crown's trees follow the forest's season (the climate may move it: the one place it does)
  for (const src of ['', 'under the spruces', 'grove 3'])
    expect(readWorld(src).get(CROWN).seasons.length).toBe(readWorld(src).get(TREES).length);
});

test("streams: main's salts kept, every other name its own, the same numbers whatever else reads", () => {
  const src = 'under the spruces';
  const take = (r: () => number) => Array.from({ length: 8 }, r);
  const w = readWorld(src);
  expect(take(w.stream('terrain'))).toEqual(take(mulberry32(hash(src))));
  expect(take(w.stream('buried'))).toEqual(take(mulberry32(hash(src) ^ 0x9e3779b9)));
  expect(take(w.stream('trees'))).toEqual(take(mulberry32(hash(src) ^ 0x27d4eb2f)));
  expect(take(w.stream('crown'))).toEqual(take(mulberry32(hash(src) ^ 0x85ebca6b)));
  // a fresh stream each time
  expect(take(w.stream('roots'))).toEqual(take(w.stream('roots')));
  expect(take(w.stream('roots'))).not.toEqual(take(w.stream('hyphae')));
  expect(saltOf('constructor')).toBe(hash('constructor'));

  // every feature's stream its own; and the ones the branches will bring
  const names = [
    ...FEATURES.map((f) => f.id),
    'terrain',
    'roots',
    'hyphae',
    'pools',
    'moles',
    'worms',
    'snails',
    'critters',
    'webs',
    'deadwood',
    'undergrowth',
    'fall',
    'fog',
    'rain',
    'snow',
    'night',
    'sun',
  ];
  const salts = names.map(saltOf);
  expect(new Set(salts).size).toBe(names.length);

  // adding features, and drawing from others' streams, changes no one else's numbers
  const greedy = (stage: Stage) =>
    feature(`greedy-${stage}`, stage, (w) => {
      for (const s of ['buried', 'trees', 'crown', 'terrain', `greedy-${stage}`]) take(w.stream(s));
      return null;
    });
  const more = readWorld(src, { features: [greedy('flora'), ...FEATURES, greedy('fauna'), greedy('terrain')] });
  for (const f of FEATURES) expect(more.get(f)).toEqual(w.get(f));
  expect(more.terrain).toEqual(w.terrain);
});

test('the features claim their space: buried things, roots and threads in the soil, trunks on the floor', () => {
  for (const src of ['', 'a', 'under the spruces', '🍄🐌🪲', ...Array.from({ length: 20 }, (_, i) => `dig ${i}`)]) {
    const w = readWorld(src);
    const buried = w.get(BURIED);
    const things = w.soil.claims.filter((c) => c.owner === 'buried');
    expect(things.length).toBe(buried.length);
    for (const [i, c] of things.entries()) {
      expect(c.shape).toMatchObject({ kind: 'disc', x: buried[i]!.x, depth: buried[i]!.depth });
      // nothing starts inside another
      if (c.shape.kind === 'disc') {
        const hit = w.soil.nearest(c.shape.x, c.shape.depth, 1e4, c.kind === 'stone' ? ['treasure'] : ['stone']);
        if (hit) expect(hit.dist).toBeGreaterThan(c.shape.r);
      }
    }
    // a capsule chain per root and per strand of the net, after what lies buried
    const roots = w.soil.claims.filter((c) => c.owner === 'roots');
    const threads = w.soil.claims.filter((c) => c.owner === 'hyphae');
    expect(roots.length).toBe(w.get(ROOTS).length);
    expect(threads.length).toBe(w.get(HYPHAE).strands.length);
    expect(roots.every((c) => c.kind === 'root' && c.shape.kind === 'capsules')).toBe(true);
    expect(threads.every((c) => c.kind === 'hypha' && c.shape.kind === 'capsules')).toBe(true);
    expect(w.soil.claims.length).toBe(things.length + roots.length + threads.length);
    const trees = w.get(TREES);
    const trunks = w.surface.claims.filter((c) => c.kind === 'trunk');
    expect(trunks.length).toBe(trees.length);
    for (const [i, c] of trunks.entries()) {
      expect(c.x0).toBeLessThan(trees[i]!.x);
      expect(c.x1).toBeGreaterThan(trees[i]!.x);
      expect(c.x1 - c.x0).toBeGreaterThan(100);
      expect(c.x1 - c.x0).toBeLessThan(400);
    }
  }
});

test("readGround keeps the world's parts and space, the same for the same text", () => {
  const g = readGround('under the spruces');
  expect([...g.parts.keys()].sort()).toEqual(FEATURES.map((f) => f.id).sort());
  expect(partOf(g, BURIED)).toBe(g.buried);
  expect(partOf(g, TREES)).toBe(g.trees);
  expect(partOf(g, CROWN)).toBe(g.crown);
  expect(partOf(g, CLIMATE)).toBe(g.climate);
  expect(readGround('under the spruces')).toEqual(g);
});

test('slices: the first is the ground the text always had, each later one another forest, each the same every time', () => {
  for (const src of ['', 'under the spruces', '🍄🐌🪲']) {
    const g = readGround(src);
    const first = readWorld(src, { slice: 0 });
    expect(first.terrain).toEqual({ waves: g.waves, bumps: g.bumps, bands: g.bands, drift: g.drift, moss: g.moss, ridge: g.ridge });
    for (const f of FEATURES) expect(first.get(f)).toEqual(partOf(g, f));
    expect(first.soil).toEqual(g.soil);
    expect(first.surface).toEqual(g.surface);
    const slices = [1, 2, 3, 40].map((slice) => readWorld(src, { slice }));
    for (const [i, s] of slices.entries()) {
      expect(s.slice).toBe([1, 2, 3, 40][i]!);
      const again = readWorld(src, { slice: s.slice });
      expect([again.terrain, again.parts, again.soil, again.surface]).toEqual([s.terrain, s.parts, s.soil, s.surface]);
      for (const o of [first, ...slices.slice(0, i)]) {
        expect(s.terrain).not.toEqual(o.terrain);
        expect(s.get(TREES)).not.toEqual(o.get(TREES));
        expect(s.get(BURIED)).not.toEqual(o.get(BURIED));
        expect(s.get(CROWN).pieces).not.toEqual(o.get(CROWN).pieces);
      }
      // every stream of its own in each slice
      for (const name of ['terrain', 'buried', 'roots']) expect(saltOf(name, s.slice)).not.toBe(saltOf(name, 0));
    }
  }
});

test('slices: the climate goes on across them, the crown turns to its season', () => {
  const ongoing = { ...readWorld('x').climate, season: 2.9, night: 0.7, rain: 0.4, sun: { strength: 0.2, slant: 0.3, warmth: 0.8 } };
  const w = readWorld('x', { slice: 5, ongoing });
  expect(w.ongoing).toBe(ongoing);
  expect(w.climate).toEqual(ongoing);
  // the world's own copy: the session goes on changing its climate
  expect(w.climate).not.toBe(ongoing);
  expect(w.climate.sun).not.toBe(ongoing.sun);
  const crown = w.get(CROWN);
  expect(crown.season).toBe(2.9);
  expect(crown.seasons).toEqual(w.get(TREES).map((t) => treeSeason(2.9, t)));
  // the first slice reads the text's
  expect(readWorld('x').ongoing).toBeNull();
  // without a climate feature, the one going on
  expect(readWorld('x', { slice: 1, ongoing, features: [] }).climate).toEqual(ongoing);
});

test('two slices read side by side are what each is alone', () => {
  const alone = [readWorld('under the spruces', { slice: 0 }), readWorld('under the spruces', { slice: 1 })];
  const a = readWorld('under the spruces', { slice: 0 });
  const b = readWorld('under the spruces', { slice: 1 });
  // interleaved queries on both
  for (let x = -1500; x <= 1500; x += 37) {
    a.soil.nearest(x, 600, 200);
    b.soil.steer(x, 600, 0.4, 5);
    expect(a.soil.nearest(x, 900, 300)).toEqual(alone[0]!.soil.nearest(x, 900, 300));
    expect(b.soil.nearest(x, 900, 300)).toEqual(alone[1]!.soil.nearest(x, 900, 300));
  }
  expect(a.surface.walks()).toEqual(alone[0]!.surface.walks());
  expect(b.surface.walks()).toEqual(alone[1]!.surface.walks());
});

test("the far woods: the forest's own trunks, row by row from the back, across all a row shows, from their own stream", () => {
  for (const src of [
    '',
    'a',
    'under the spruces\nneedles and moss',
    '🍄🐌🪲',
    '\ud800 lone \udfff',
    ...Array.from({ length: 20 }, (_, i) => `grove ${i}`),
  ]) {
    const w = readWorld(src);
    const woods = w.get(FAR);
    const far = woods.trees;
    const trees = w.get(TREES);
    // the stream named 'far', none other's
    expect(woods).toEqual(readFar(mulberry32(hash(src) ^ hash('far')), trees, WORLD.x0, WORLD.x1));
    expect(woods.floors.length).toBe(FAR_ROWS.length);
    expect(far.length).toBeGreaterThan(40);
    expect(far.length).toBeLessThanOrEqual(FAR_MAX);
    const trunks = new Set(trees.map((t) => t.trunk));
    for (const t of far) {
      expect(trunks.has(t.trunk)).toBe(true);
      expect(t.scale).toBeGreaterThanOrEqual(0.8);
      expect(t.scale).toBeLessThan(1.2);
      expect(t.stretch).toBeGreaterThanOrEqual(1.2);
    }
    // back to front; each row from its left end to its right, the gaps open but never wider than its widest
    expect(far.map((t) => t.row)).toEqual(far.map((t) => t.row).sort((a, b) => a - b));
    FAR_ROWS.forEach((row, r) => {
      const xs = far.filter((t) => t.row === r).map((t) => t.x);
      const d = row.depth;
      expect(xs[0]!).toBeLessThanOrEqual(WORLD.x0 - FAR_REACH * d + row.gap[1] * d);
      expect(xs[xs.length - 1]!).toBeGreaterThanOrEqual(WORLD.x1 + FAR_REACH * d - row.gap[1] * d);
      for (let i = 1; i < xs.length; i++) {
        expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(row.gap[0] * d);
        expect(xs[i]! - xs[i - 1]!).toBeLessThanOrEqual(row.gap[1] * d);
      }
    });
    // the same every time for a text and slice, other woods in another slice
    expect(readWorld(src).get(FAR)).toEqual(woods);
    const later = [1, 2].map((slice) => readWorld(src, { slice }).get(FAR));
    expect(readWorld(src, { slice: 1 }).get(FAR)).toEqual(later[0]!);
    expect(later[0]).not.toEqual(woods);
    expect(later[1]).not.toEqual(woods);
    expect(later[1]).not.toEqual(later[0]);
  }
  // a forest without trees stands no far trees, only their floors
  expect(readFar(mulberry32(1), [], WORLD.x0, WORLD.x1).trees).toEqual([]);
});

test('the far woods: no tree floats; its foot is under its floor’s ragged top all across its picture', () => {
  // in a row's own units a tree and its floor move together whatever the camera does (far.vert, farfloor.vert), so
  // buried here is buried in every view
  for (const src of ['', 'under the spruces\nneedles and moss', ...Array.from({ length: 40 }, (_, i) => `far ${i}`)]) {
    for (const slice of [0, 1]) {
      const { floors, trees } = readWorld(src, { slice }).get(FAR);
      for (const f of floors) {
        for (let x = -20000; x <= 20000; x += 97) expect(Math.abs(farFloorAt(f, x))).toBeLessThanOrEqual(FAR_SWING);
      }
      for (const t of trees) {
        const { left, right, height } = farBox(t);
        expect(right - left).toBeGreaterThan(200);
        expect(height).toBeGreaterThan(1000);
        for (let x = left; x <= right; x += 4) expect(farFloorAt(floors[t.row]!, x) - FAR_RAG - t.foot).toBeGreaterThanOrEqual(15);
        // and not much deeper than that: the trunk's flare still shows above the floor
        expect(farFloorAt(floors[t.row]!, t.x) - t.foot).toBeLessThan(FAR_RAG + 220);
      }
    }
  }
});
