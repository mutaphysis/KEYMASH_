// The shaders tool's first step: every MYCELIUM_ program's stages as WebGL compiles them (src/engine/shaders.ts:
// #includes put in place, the mode's #defines ahead), to <out>/<program>.vert and .frag. A Bun plugin stands in for
// Vite's import.meta.glob.
import { plugin } from 'bun';
// gl.ts reads constants off the global at load: any number will do for a dump
(globalThis as any).WebGL2RenderingContext = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? k.length : 0) });
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../../src/modes/mycelium/shaders', import.meta.url).pathname;
const out = process.argv[2]!;
plugin({
  name: 'glob',
  setup(b) {
    b.onLoad({ filter: /mycelium\/shaders\/index\.ts$/ }, () => {
      const files: Record<string, string> = {};
      for (const f of readdirSync(root)) if (/\.(glsl|vert|frag)$/.test(f)) files['./' + f] = readFileSync(`${root}/${f}`, 'utf8');
      const src = readFileSync(`${root}/index.ts`, 'utf8').replace(/import\.meta\.glob<string>\([^)]*\)/, JSON.stringify(files));
      return { contents: src, loader: 'ts' };
    });
  },
});
const { sources } = await import(`${root}/index.ts`);
const s = sources();
for (const [k, v] of Object.entries(s) as [string, { vs: { text: string }; fs: { text: string } }][]) {
  writeFileSync(`${out}/${k}.vert`, v.vs.text);
  writeFileSync(`${out}/${k}.frag`, v.fs.text);
}
console.log(Object.keys(s).length, 'programs');
