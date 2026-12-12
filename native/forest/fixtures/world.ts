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
import { FLECKS, partOf } from '../../../src/modes/mycelium/world';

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

const grounds = TEXTS.map((t) => readGround(t));
function trunkVerts(g: ReturnType<typeof readGround>): number[] {
  const layer = new TrunkKind().slice();
  layer.build(g, null);
  return Array.from(layer.verts.subarray(0, g.trees.length * 51 * 4));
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
    climate: g.climate,
    dt: DT,
    every: STEPS_EVERY,
    steps,
  };
});
const file = new URL('world.json', import.meta.url).pathname;
writeFileSync(file, JSON.stringify(out));
console.log(file, out.length, 'texts');
