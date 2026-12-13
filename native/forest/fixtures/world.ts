// What the TS world reads up to its climate, and how the climate then moves, for a few texts: the Rust port must give
// the same (forest/tests/world.rs). Each text: its words, trees, crown, flecks and climate; then its climate settled and
// stepped five minutes at the forest's rates (spells of weather come and go), an edit to the next text's goal halfway,
// a snapshot every STEPS_EVERY steps with the shared uniforms the climate fills. And the trunks' meshes
// (layers/trunks.ts build).
// `bun native/forest/fixtures/world.ts` → native/forest/fixtures/world.json
import { writeFileSync } from 'node:fs';
import { readGround } from '../../../src/modes/mycelium/ground';
import { airOf, AIR, CLIMATE_RATES, litOf, settled, stepClimate } from '../../../src/modes/mycelium/climate';
import type { Air, ClimateNow, LitUniforms } from '../../../src/modes/mycelium/climate';
import { windOf } from '../../../src/modes/mycelium/wind';
import type { WindUniforms } from '../../../src/modes/mycelium/wind';
import { readWords } from '../../../src/modes/mycelium/lexicon';
import { BURIED, FAR, FINALE, FLECKS, HYPHAE, MUSHROOMS, PLANTS, ROOTS, partOf } from '../../../src/modes/mycelium/world';
import { heightAt } from '../../../src/modes/mycelium/ground';
import { Ribbons } from '../../../src/modes/mycelium/ribbon';
import { frontOf } from '../../../src/modes/mycelium/far';
import { WORLD } from '../../../src/modes/mycelium/ground';
import { FINALES, Story, sightsOf } from '../../../src/modes/mycelium/story';
import type { Finale } from '../../../src/modes/mycelium/story';
import { HYPHA_STRIDE, HYPHAE_POINTS, HYPHAE_STRANDS } from '../../../src/modes/mycelium/hyphae';
import { ROOT_LINES, ROOT_POINTS, ROOT_STRIDE } from '../../../src/modes/mycelium/roots';

const TEXTS = [
  '',
  'summer',
  'night winter christmas',
  'storm rain thunder',
  'morning fog autumn mist',
  'snow snow cold',
  'Schneeflocke Weihnacht 🎄 Donnerstag Nachtisch',
  'dusk clear sunny spring 🌷',
  'asdf jklö 🐸 qwert\nzzzz 777 la la la',
  '\u0000\ud800 ∑ 你好 Mondlicht',
];
const DT = 0.5;
const STEPS = 600;
const STEPS_EVERY = 50;

const units = (t: string) => Array.from({ length: t.length }, (_, i) => t.charCodeAt(i));
const snapshot = (now: ClimateNow) => {
  const air: Air = structuredClone(AIR);
  airOf(now, air);
  const lit = { uSunDir: [0, 0] } as unknown as LitUniforms;
  litOf(now, lit);
  const wind = {} as WindUniforms;
  windOf(now, wind);
  const { year, day, season, night, weather, sun, rain, snow, fog, cloud, wet, soak, pack, spell, rng, easing } = now;
  // copies: the live objects go on changing
  return structuredClone({
    year,
    day,
    season,
    night,
    weather,
    sun,
    rain,
    snow,
    fog,
    cloud,
    wet,
    soak,
    pack,
    spell,
    rng,
    easing,
    air,
    lit,
    wind,
  });
};

// layers/trunks.ts reads its pages through assets.ts, whose import.meta.glob is Vite's: the URLs aren't needed here
Bun.plugin({
  name: 'no-glob',
  setup(build) {
    build.onLoad({ filter: /mycelium\/assets\.ts$/ }, async (args) => ({
      contents: (await Bun.file(args.path).text()).replace(/import\.meta\.glob(<[^>]*>)?\(/g, '((..._: unknown[]) => ({}))('),
      loader: 'ts',
    }));
  },
});
const { TrunkKind } = await import('../../../src/modes/mycelium/layers/trunks');
const { FarLayer } = await import('../../../src/modes/mycelium/layers/far');

const grounds = TEXTS.map((t) => readGround(t));
/** the roots' and the net's ribbons as layers/roots.ts and layers/hyphae.ts build them: every SAMPLE-th float and index */
function ribbons(g: ReturnType<typeof readGround>) {
  const roots = new Ribbons(ROOT_POINTS, ROOT_LINES, { extra: ROOT_STRIDE - 3, caps: true });
  for (const root of partOf(g, ROOTS))
    if (roots.add(g, root.pts, 0, root.pts.length / ROOT_STRIDE, { widen: 3, pad: 4 }, undefined, root.along0) < 0) break;
  const net = partOf(g, HYPHAE);
  const hyphae = new Ribbons(HYPHAE_POINTS, HYPHAE_STRANDS, { extra: HYPHA_STRIDE - 3, caps: true });
  for (const [first, count] of net.strands) if (hyphae.add(g, net.pts, first, count, { widen: 1, pad: 7 }) < 0) break;
  const of = (r: Ribbons) => ({
    verts: r.vertexCount,
    tris: r.triCount,
    v: Array.from(r.verts.subarray(0, r.vertexCount * r.stride).filter((_, i) => i % SAMPLE === 0)),
    t: Array.from(r.tris.subarray(0, r.triCount).filter((_, i) => i % 7 === 0)),
  });
  return { roots: of(roots), hyphae: of(hyphae) };
}
function trunkVerts(g: ReturnType<typeof readGround>): number[] {
  const layer = new TrunkKind().slice();
  layer.build(g, null);
  return Array.from(layer.verts.subarray(0, g.trees.length * 51 * 4));
}
/** the far woods' rows (their terrain as heights at a few x), and every SAMPLE-th float of their meshes: whole they
 * would be megabytes, and a sample finds any float laid out wrong */
const SAMPLE = 17;
const HEIGHTS_AT = [-6000, -2500, -700, 0, 300, 1800, 5000];
function far(g: ReturnType<typeof readGround>) {
  const layer = new FarLayer(new TrunkKind()) as unknown as { verts: Float32Array; floorVerts: Float32Array; count: number };
  (layer as unknown as { build(g: unknown, gl: null): void }).build(g, null);
  const sample = (a: Float32Array) => Array.from(a.filter((_, i) => i % SAMPLE === 0));
  return {
    rows: partOf(g, FAR).rows.map((r) => ({ depth: r.depth, heights: HEIGHTS_AT.map((x) => heightAt(r.terrain, x)), trees: r.trees })),
    verts: sample(layer.verts.subarray(0, layer.count * 51 * 7)),
    floor: sample(layer.floorVerts),
    sample: SAMPLE,
    heightsAt: HEIGHTS_AT,
  };
}
const out = TEXTS.map((text, k) => {
  const g = grounds[k]!;
  const now = settled(g.climate);
  const steps = [];
  for (let i = 0; i <= STEPS; i++) {
    if (i % STEPS_EVERY === 0) steps.push(snapshot(now));
    const goal = i < STEPS / 2 ? g.climate : grounds[(k + 1) % TEXTS.length]!.climate;
    stepClimate(now, goal, DT, false, CLIMATE_RATES);
  }
  return {
    units: units(text),
    words: Object.fromEntries(readWords(text).named),
    trees: g.trees,
    crown: g.crown,
    flecks: partOf(g, FLECKS),
    trunkVerts: trunkVerts(g),
    far: far(g),
    buried: partOf(g, BURIED),
    ribbons: ribbons(g),
    plants: partOf(g, PLANTS),
    shrooms: partOf(g, MUSHROOMS),
    finale: partOf(g, FINALE),
    // the next slice, standing on this one's front far row, in its climate a season on
    next: ((ongoing) => {
      const stand = frontOf(partOf(g, FAR), WORLD.x0, WORLD.x1)!;
      const n = readGround(text, { slice: 1, ongoing, stand });
      const h = partOf(n, HYPHAE);
      return {
        ongoing,
        stand: stand.trees.map((t) => t.x),
        trees: n.trees.map((t) => t.x),
        pieces: n.crown.pieces.map((p) => p.dx),
        season: n.crown.season,
        buried: partOf(n, BURIED).map((b) => b.x),
        hyphae: [h.pts.length, h.strands.length, h.grown],
        plants: partOf(n, PLANTS).map((p) => p.x),
        shrooms: partOf(n, MUSHROOMS).map((m) => m.x),
        far: partOf(n, FAR).rows.map((r) => [r.depth, r.trees.length, r.trees[0]?.x ?? 0]),
        finale: partOf(n, FINALE),
      };
    })({ ...structuredClone(g.climate), season: (g.climate.season + 1) % 4 }),
    // the story's shots every half second for 160 s: its own finale, then each one asked for
    story: [undefined, ...FINALES].map((ask?: Finale) => {
      const s = new Story(sightsOf(g), ask);
      const shots = [];
      for (let age = 0; age <= 160; age += 0.5) {
        const { name, x, y, zoom, lift } = s.at(age);
        shots.push([name, x, y, zoom, lift, s.done(age)]);
      }
      return { ask: ask ?? null, finale: s.finale, shots };
    }),
    hyphae: ((h) => ({
      strands: h.strands,
      grown: h.grown,
      rises: h.rises,
      n: h.pts.length,
      pts: Array.from(h.pts.filter((_, i) => i % SAMPLE === 0)),
      births: Array.from(h.births.filter((_, i) => i % SAMPLE === 0)),
    }))(partOf(g, HYPHAE)),
    roots: partOf(g, ROOTS).map((root) => ({
      tree: root.tree,
      along0: root.along0,
      n: root.pts.length,
      pts: Array.from(root.pts.filter((_, i) => i % SAMPLE === 0)),
    })),
    climate: g.climate,
    dt: DT,
    every: STEPS_EVERY,
    steps,
  };
});
const file = new URL('world.json', import.meta.url).pathname;
writeFileSync(file, JSON.stringify(out));
console.log(file, out.length, 'texts');
