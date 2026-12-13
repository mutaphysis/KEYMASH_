// What the TS composer plays, for the Rust port to play the same (forest/tests/sound.rs): per seed, style and night a
// run of bars (a season and the night changing halfway, a peek now and then), and bridges between two composers at
// several journey lengths, from a bar's chord and from none.
// `bun native/forest/fixtures/sound.ts` → native/forest/fixtures/sound.json
import { writeFileSync } from 'node:fs';
import { bridge, Composer } from '../../../src/modes/mycelium/sound/composer';
import type { Bar, Style } from '../../../src/modes/mycelium/sound/composer';

const STYLES: Style[] = ['summer', 'autumn', 'winter', 'spring', 'christmas'];
const SEEDS = [1, 7, 42, 1234567, 0xdeadbeef, 3000000000];
const BARS = 72;

const bar = (b: Bar) => ({ ...b, carol: b.carol ?? null });
const runs = [];
for (const seed of SEEDS)
  for (const style of STYLES)
    for (const night of [0, 0.6, 1]) {
      const c = new Composer(seed, style, night);
      const bars = [];
      for (let i = 0; i < BARS; i++) {
        if (i === 36) {
          c.season = STYLES[(STYLES.indexOf(style) + 1) % STYLES.length]!;
          c.night = 1 - night;
        }
        if (i % 11 === 3) c.peek();
        bars.push(bar(c.next()));
      }
      runs.push({ seed, style, night, key: c.key, keyName: c.keyName, tempo: c.tempo, bars });
    }

const bridges = [];
for (const [i, seed] of SEEDS.entries())
  for (const sec of [2, 7, 9.4, 13])
    for (const stopped of [true, false]) {
      const old = new Composer(seed, STYLES[i % 5]!, i % 2 ? 0.7 : 0);
      for (let k = 0; k < 5 + i; k++) old.next();
      const last = old.next();
      const next = new Composer(seed ^ 0x5bd1e995, STYLES[(i + 2) % 5]!, i % 3 ? 0 : 1);
      const beat = 60 / last.bpm;
      const b = bridge(old, next, sec, { beat, tones: stopped ? last.tones : null });
      bridges.push({ seed, sec, stopped, beat, tones: last.tones, b, after: bar(next.next()) });
    }

writeFileSync(new URL('./sound.json', import.meta.url), JSON.stringify({ runs, bridges }));
console.log(`${runs.length} runs, ${bridges.length} bridges`);
