// What the web renderer's shared uniforms (ForestRenderer.common: the light, sky, wind, soil) hold a few seconds into
// a text, for the native renderer until it works them out itself (climate.ts). Needs the dev server:
// `bun native/forest/fixtures/common.ts [text] [port]` → native/forest/fixtures/common-<text>.json
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const text = process.argv[2] ?? 'summer';
const port = process.argv[3] ?? '5173';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:${port}/?mode=mycelium&code=${encodeURIComponent(text)}`);
await page.waitForFunction(() => window.KEYMASH?.mode === 'mycelium');
await page.evaluate(() => window.KEYMASH.run());
await page.waitForTimeout(6000);
const common = await page.evaluate(() => {
  const r = (window.KEYMASH.player as unknown as { r: { common: Record<string, unknown>; cam: unknown } }).r;
  const out: Record<string, number | number[]> = {};
  for (const [k, v] of Object.entries(r.common)) {
    if (typeof v === 'number') out[k] = v;
    else if (Array.isArray(v) || ArrayBuffer.isView(v)) out[k] = Array.from(v as ArrayLike<number>);
  }
  return { common: out, cam: r.cam };
});
await browser.close();
const file = new URL(`common-${text.replace(/\W+/g, '-')}.json`, import.meta.url).pathname;
writeFileSync(file, JSON.stringify({ text, ...common }, null, 1) + '\n');
console.log(file, Object.keys(common.common).length, 'uniforms');
