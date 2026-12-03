// Packs the piano MYCELIUM_ plays into the mode: the Salamander's ppp, pp and p layers (2, 5 and 8 of its 16), as the
// lab heard them (scripts/sound/piano.ts cut them: one note every minor third from A1 to D#7, faded, AAC 128 kbps).
// Writes src/modes/mycelium/sound/piano/l<layer>-<midi>.m4a, piano.json (the layers, each up to a velocity, the
// level, and the bytes of all of it, for the loading bar) and CREDITS.md (the Salamander is CC-BY 3.0: its author is named wherever it ships).
// Usage: bun scripts/sound/piano.ts && bun scripts/sound/pack.ts
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const RAW = new URL('raw/piano/', import.meta.url).pathname;
const OUT = new URL('../../src/modes/mycelium/sound/piano/', import.meta.url).pathname;
/** the lab's layered set (piano.ts), as the composer plays it */
const SET = 'salamander-layers';

interface Sets {
  sets: { id: string; gain: number; layers: { upTo: number; notes: Record<string, string> }[] }[];
}
const sets = JSON.parse(readFileSync(RAW + 'sets.json', 'utf8')) as Sets;
const set = sets.sets.find((s) => s.id === SET);
if (!set) throw new Error(`${SET} missing from ${RAW}sets.json: run bun scripts/sound/piano.ts`);

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.m4a')) rmSync(OUT + f);
let bytes = 0;
const layers = set.layers.map((l, k) => ({
  upTo: l.upTo,
  notes: Object.fromEntries(
    Object.entries(l.notes).map(([m, file]) => {
      const name = `l${k}-${m}.m4a`;
      copyFileSync(RAW + file, OUT + name);
      bytes += readFileSync(OUT + name).length;
      return [m, name];
    }),
  ),
}));
writeFileSync(OUT + 'piano.json', JSON.stringify({ gain: set.gain, bytes, layers }, null, 1) + '\n');
writeFileSync(
  OUT + 'CREDITS.md',
  `# Piano

Salamander Grand Piano V3 by Alexander Holm (a Yamaha C5), licensed under Creative Commons Attribution 3.0
(https://creativecommons.org/licenses/by/3.0/), from the FreePats project
(https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html). Layers 2, 5 and 8 of 16, one note every minor third
from A1 to D#7, trimmed, faded out and encoded as AAC by \`scripts/sound/piano.ts\` and \`scripts/sound/pack.ts\`.
`,
);
console.log(
  `${layers.length} layers, ${layers.reduce((s, l) => s + Object.keys(l.notes).length, 0)} notes, ${(bytes / 1e6).toFixed(1)} MB`,
);
