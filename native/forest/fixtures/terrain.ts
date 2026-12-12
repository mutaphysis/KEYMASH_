// The TS readers' answers for a few texts, which the Rust port must give to the bit (forest/tests/terrain.rs): each
// text's terrain, the floor's mesh and lookup as layers/ground.ts builds them, and the hill's (layers/ridge.ts, its
// strip RIDGE_STRIP_H tall); every EVERY-th column's, to keep the file small.
// `bun native/forest/fixtures/terrain.ts` → native/forest/fixtures/terrain.json
import { writeFileSync } from 'node:fs';
import { readGround } from '../../../src/modes/mycelium/ground';
import { GroundKind } from '../../../src/modes/mycelium/layers/ground';
import { RidgeKind } from '../../../src/modes/mycelium/layers/ridge';
import type { Shared } from '../../../src/modes/mycelium/layer';

const EVERY = 16;
/** the hill strip's height in view units, as tex-ground-c.webp gives it (any will do: the port is given the same) */
const RIDGE_STRIP_H = 150;
const TEXTS = ['', 'summer', 'night winter christmas', 'asdf jklö 🐸 qwert\nzzzz 777 la la la', '\u0000\ud800 ∑ 你好'];
/** every EVERY-th column's n floats */
const columns = (a: Float32Array, n: number) =>
  Array.from({ length: Math.ceil(a.length / n / EVERY) }, (_, i) => Array.from(a.subarray(i * EVERY * n, i * EVERY * n + n))).flat();
const out = TEXTS.map((text) => {
  const g = readGround(text);
  const layer = new GroundKind({} as Shared).slice() as unknown as { verts: Float32Array; at: Float32Array };
  (layer as unknown as { build(g: unknown, gl: null): void }).build(g, null);
  const kind = new RidgeKind();
  kind.stripH = RIDGE_STRIP_H;
  const ridgeLayer = kind.slice() as unknown as { verts: Float32Array; build(g: unknown, gl: null): void };
  ridgeLayer.build(g, null);
  const { waves, bumps, bands, drift, moss, ridge } = g;
  // the text as UTF-16 units: JSON readers differ on lone surrogates
  const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));
  return {
    units,
    terrain: { waves, bumps, bands, drift, moss, ridge },
    every: EVERY,
    verts: columns(layer.verts, 18),
    at: columns(layer.at, 4),
    ridgeStripH: RIDGE_STRIP_H,
    ridgeVerts: columns(ridgeLayer.verts, 12),
  };
});
const file = new URL('terrain.json', import.meta.url).pathname;
writeFileSync(file, JSON.stringify(out));
console.log(file, out.length, 'texts');
