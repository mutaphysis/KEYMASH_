import { expect, test } from 'bun:test';
import { hash, mulberry32 } from '../src/lang/rng';
import { heightAt, readGround, readTerrain, WORLD } from '../src/modes/mycelium/ground';
import { treeSeason } from '../src/modes/mycelium/crown';
import { climateOf, settled as settledClimate } from '../src/modes/mycelium/climate';
import {
  FAR_BACK,
  FAR_FRESH,
  FAR_FRONT,
  FAR_MAX,
  FAR_ROWS,
  FAR_STEP,
  ahead,
  farReach,
  freshTrunks,
  frontOf,
  onward,
  readFar,
  settled,
} from '../src/modes/mycelium/far';
import { TREES_MAX, TREES_MIN, TRUNKS } from '../src/modes/mycelium/trees';
import {
  BURIED,
  CLIMATE,
  CROWN,
  FAR,
  FEATURES,
  HYPHAE,
  partOf,
  readWorld,
  ROOTS,
  saltOf,
  TREES,
  trunksOf,
} from '../src/modes/mycelium/world';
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

  // every feature's stream its own, and a few names features to come might take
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

test("readGround keeps the world's parts, the same for the same text", () => {
  const g = readGround('under the spruces');
  expect([...g.parts.keys()].sort()).toEqual(FEATURES.map((f) => f.id).sort());
  expect(partOf(g, BURIED)).toBe(g.buried);
  expect(partOf(g, TREES)).toBe(g.trees);
  expect(partOf(g, CROWN)).toBe(g.crown);
  expect(partOf(g, CLIMATE)).toBe(g.climate);
  expect(readGround('under the spruces')).toEqual(g);
});

test('a ground is plain data: a structured clone (what the worker sends) is the same ground, its shared parts still shared', () => {
  const r = mulberry32(7);
  const noise = () => String.fromCodePoint(...Array.from({ length: 1 + Math.floor(r() * 60) }, () => Math.floor(r() * 0x1fff)));
  for (const src of ['', 'under the spruces\nneedles and moss', '🍄🐌🪲 snow night', ...Array.from({ length: 12 }, noise)]) {
    const first = readGround(src);
    const stand = frontOf(partOf(first, FAR), WORLD.x0, WORLD.x1);
    const ongoing = climateOf(settledClimate(first.climate), 0.5);
    for (const g of [first, readGround(src, { slice: 1, stand, ongoing })]) {
      const c = structuredClone(g);
      expect(c).toEqual(g);
      expect(partOf(c, TREES)).toBe(c.trees);
      expect(partOf(c, CLIMATE)).toBe(c.climate);
    }
  }
});

test('slices: the first is the ground the text always had, each later one another forest, each the same every time', () => {
  for (const src of ['', 'under the spruces', '🍄🐌🪲']) {
    const g = readGround(src);
    const first = readWorld(src, { slice: 0 });
    expect(first.terrain).toEqual({ waves: g.waves, bumps: g.bumps, bands: g.bands, drift: g.drift, moss: g.moss, ridge: g.ridge });
    for (const f of FEATURES) expect(first.get(f)).toEqual(partOf(g, f));
    const plain = readWorld(src);
    expect([first.soil, first.surface]).toEqual([plain.soil, plain.surface]);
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

test('the far woods: row by row from the back, each the forest of a slice still to come, on its terrain, of the trunks shown and a few fresh at the back', () => {
  for (const src of [
    '',
    'a',
    'under the spruces\nneedles and moss',
    '🍄🐌🪲',
    '\ud800 lone \udfff',
    ...Array.from({ length: 12 }, (_, i) => `grove ${i}`),
  ]) {
    for (const slice of [0, 3]) {
      const w = readWorld(src, { slice });
      const woods = w.get(FAR);
      const trees = w.get(TREES);
      // the stream named 'far', the back row's fresh trunks from 'far.fresh'; each row on the terrain of the slice it
      // will be
      const terrainOf = (k: number) => readTerrain(mulberry32(hash(src) ^ saltOf('terrain', slice + k)));
      const fresh = freshTrunks(mulberry32(hash(src) ^ saltOf('far.fresh', slice)), trees);
      expect(woods).toEqual(readFar(mulberry32(hash(src) ^ saltOf('far', slice)), trees, WORLD.x0, WORLD.x1, terrainOf, fresh));
      // trunks the forest doesn't stand, as many as the library has left
      expect(fresh.length).toBe(Math.min(FAR_FRESH, TRUNKS.length - new Set(trees.map((t) => t.trunk)).size));
      for (const k of fresh) expect(trees.some((t) => t.trunk === k)).toBe(false);
      // the rows in front read as they would without them (the trunk picked takes one draw whatever the choice)
      const plain = readFar(mulberry32(hash(src) ^ saltOf('far', slice)), trees, WORLD.x0, WORLD.x1, terrainOf);
      expect(woods.rows.slice(1)).toEqual(plain.rows.slice(1));
      // what is fetched before the woods show: every far tree's trunk
      for (const row of woods.rows) for (const t of row.trees) expect(trunksOf({ trees, parts: w.parts })).toContain(t.trunk);
      // back to front, a step apart, the front one a step behind the forest
      expect(woods.rows.map((r) => r.depth)).toEqual([...FAR_ROWS]);
      FAR_ROWS.forEach((d, i) => i && expect(FAR_ROWS[i - 1]! - d).toBe(FAR_STEP));
      expect(FAR_FRONT).toBe(1 + FAR_STEP);
      expect(woods.rows.flatMap((r) => r.trees).length).toBeLessThanOrEqual(FAR_MAX);
      const trunks = new Set(trees.map((t) => t.trunk));
      for (const row of woods.rows) {
        expect(row.terrain).toEqual(terrainOf((row.depth - 1) / FAR_STEP));
        // a forest over the world's width, as any forest is
        const forest = frontOf({ rows: [{ ...row, depth: FAR_FRONT }] }, WORLD.x0, WORLD.x1)!.trees;
        expect(forest.length).toBeGreaterThanOrEqual(TREES_MIN);
        expect(forest.length).toBeLessThanOrEqual(TREES_MAX);
        // the same forest on either side, as far as the row shows even a step closer (the last tree within a forest's
        // widest slot, jitter and all, of its end); only the trunks shown now, at the back the fresh ones too
        const reach = farReach(row.depth);
        const slot = ((WORLD.x1 - WORLD.x0) / TREES_MIN) * 1.44;
        expect(row.trees[0]!.x).toBeLessThan(WORLD.x0 - reach + slot);
        expect(row.trees[row.trees.length - 1]!.x).toBeGreaterThan(WORLD.x1 + reach - slot);
        for (const t of row.trees) {
          expect(trunks.has(t.trunk) || (row.depth === FAR_BACK && fresh.includes(t.trunk))).toBe(true);
          expect(t.x).toBeGreaterThan(WORLD.x0 - reach);
          expect(t.x).toBeLessThan(WORLD.x1 + reach);
        }
        row.trees.forEach((t, i) => i && expect(t.x).toBeGreaterThanOrEqual(row.trees[i - 1]!.x));
      }
      // the same every time for a text and slice
      expect(readWorld(src, { slice }).get(FAR)).toEqual(woods);
    }
  }
  // a forest without trees stands no far trees, only their floors
  expect(readFar(mulberry32(1), [], WORLD.x0, WORLD.x1, () => readTerrain(mulberry32(2))).rows.flatMap((r) => r.trees)).toEqual([]);
});

test('the next slice stands on the front far row: its trees, where they stood, on the floor they stood on', () => {
  for (const src of ['', 'under the spruces\nneedles and moss', ...Array.from({ length: 12 }, (_, i) => `far ${i}`)]) {
    const stand = frontOf(readWorld(src).get(FAR), WORLD.x0, WORLD.x1)!;
    const next = readGround(src, { slice: 1, stand });
    expect(next.trees).toEqual(stand.trees);
    for (let x = WORLD.x0; x <= WORLD.x1; x += 53) expect(heightAt(next, x)).toBe(heightAt(stand.terrain, x));
    // the text gives the rest: the slice's own, not the first's
    expect(next.parts.get('roots')).not.toEqual(readGround(src).parts.get('roots'));
    // and it is what it is however often it is read
    expect(readGround(src, { slice: 1, stand })).toEqual(next);
  }
});

test('journey after journey, fresh trunks come into the forests: the woods never narrow to a few trees', () => {
  for (const src of ['', 'under the spruces\nneedles and moss', 'grove 3']) {
    let woods = readWorld(src).get(FAR);
    const stood = new Set<number>();
    for (let slice = 1; slice <= 24; slice++) {
      // the next slice stands on the front row and takes the woods over a step closer, its own back row behind
      const w = readWorld(src, { slice, stand: frontOf(woods, WORLD.x0, WORLD.x1)! });
      woods = settled(onward(woods, w.get(FAR)));
      if (slice > 12) for (const t of w.get(TREES)) stood.add(t.trunk);
    }
    // the last twelve forests stood well over a forest’s worth of different trunks (without fresh ones 5 to 8, for good)
    expect(stood.size).toBeGreaterThanOrEqual(10);
  }
});

test('the far woods move on: an edit’s forest in front, then every row a step closer behind a new back row', () => {
  const a = readWorld('a').get(FAR);
  const b = readWorld('a', { slice: 1 }).get(FAR);
  const g = readGround('edited');
  const forest = { depth: 0, terrain: readTerrain(mulberry32(7)), trees: g.trees };
  // an edit's forest takes the front row; the rows behind stay as they stood
  const shown = ahead(a, forest);
  expect(shown.rows.map((r) => r.depth)).toEqual([...FAR_ROWS]);
  expect(shown.rows.slice(0, -1)).toEqual(a.rows.slice(0, -1));
  expect(frontOf(shown, WORLD.x0, WORLD.x1)).toEqual({ trees: g.trees, terrain: forest.terrain });
  // a step on: the same rows a step closer (the front one where the forest stands), the next slice's back row behind
  const on = onward(shown, b);
  expect(on.rows.map((r) => r.depth)).toEqual([...FAR_ROWS, FAR_FRONT - FAR_STEP]);
  expect(on.rows[0]).toEqual(b.rows.find((r) => r.depth === FAR_BACK)!);
  on.rows.slice(1).forEach((r, i) => expect({ ...r, depth: r.depth + FAR_STEP }).toEqual(shown.rows[i]!));
  // the journey over: the row standing where the forest stands goes
  expect(settled(on).rows.map((r) => r.depth)).toEqual([...FAR_ROWS]);
  expect(settled(on).rows).toEqual(on.rows.slice(0, -1));
});

test('a later slice carries the climate going on, a text’s own forest reads its words: the renderer keeps the text’s goal across journeys', () => {
  const first = readGround('night rain');
  expect(first.carried).toBe(false);
  const next = readGround('night rain', { slice: 1, ongoing: climateOf(settledClimate(first.climate)) });
  expect(next.carried).toBe(true);
  expect(readGround('a sunny edit').carried).toBe(false);
});
