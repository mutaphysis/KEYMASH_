// The web's frame beside the port's, at one camera: `bun native/compare.ts [text] [--cam x,y,halfW,halfH] [--age s] [--only a,b]` (the dev
// server running; --port, default 5173), writing web.png, native.png and both side by side (compare.png) into
// --out (default native/target/compare). The web player is frozen, the layers the port doesn't draw yet hidden, its
// climate held where the text sets it, the slices' clocks at --age (default 60); the port draws the same camera after `cargo run -p shaders`.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1] ?? def;
  args.splice(i, 2);
  return v;
};
/** the layers the port draws (the canopy draws whatever is hidden) */
const PORTED = [
  'sky',
  'far',
  'ridge',
  'ground',
  'roots',
  'hyphae',
  'trunks',
  'buried',
  'growth',
  'fog',
  'rays',
  'rain',
  'fireflies',
  'snow',
];
const port = opt('--port', '5173');
const out = opt('--out', new URL('target/compare', import.meta.url).pathname);
const cam = opt('--cam', '0,700,1400,790').split(',').map(Number);
const age = opt('--age', '60');
// the layers drawn on both sides (the canopy always draws): every ported one, or --only a,b
const only = opt('--only', PORTED.join(','));
const text = args.join(' ') || 'summer';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:${port}/?mode=mycelium&code=${encodeURIComponent(text)}`);
await page.waitForFunction(() => window.KEYMASH?.mode === 'mycelium');
// the climate held where the text sets it from the start: running, a morning's sun would rise before the frame
await page.evaluate(() => {
  const r = (window.KEYMASH.player as unknown as { r: { debug: { rates: unknown } } }).r;
  r.debug.rates = { day: 0, year: 0, weather: 0, wet: 0, soak: 0, pack: 0 };
});
await page.evaluate(() => window.KEYMASH.run());
// the forest built and its trunks loaded
await page.waitForTimeout(5000);
const shot = await page.evaluate(
  ({ cam, ported, age }) => {
    type R = {
      cam: { x: number; y: number };
      zoom: number;
      viewH: number;
      W: number;
      H: number;
      debug: { hidden: Set<string>; rates: unknown };
      slices: { clock: { age: number } }[];
      layerIds(): string[];
      still(): ImageData | null;
    };
    const player = window.KEYMASH.player as unknown as { r: R; freeze(on: boolean): void };
    player.freeze(true);
    const r = player.r;
    for (const id of r.layerIds()) if (!ported.includes(id)) r.debug.hidden.add(id);
    r.debug.rates = { day: 0, year: 0, weather: 0, wet: 0, soak: 0, pack: 0 };
    r.zoom *= r.viewH / (2 * cam[3]!);
    r.cam.x = cam[0]!;
    r.cam.y = cam[1]!;
    for (const s of r.slices) s.clock.age = age;
    const img = r.still()!;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.putImageData(img, 0, 0);
    const hh = r.viewH / 2;
    return { png: c.toDataURL('image/png'), cam: [r.cam.x, r.cam.y, (hh * r.W) / r.H, hh] };
  },
  { cam, ported: only.split(','), age: +age },
);
await browser.close();
await Bun.write(`${out}/web.png`, Buffer.from(shot.png.split(',')[1]!, 'base64'));
console.log('web camera', shot.cam.map((v) => +v.toFixed(2)).join(','));
const native = spawnSync(
  'cargo',
  [
    'run',
    '-q',
    '--release',
    '-p',
    'forest-desktop',
    '--',
    '--shot',
    `${out}/native.png`,
    '--cam',
    shot.cam.join(','),
    '--age',
    age,
    '--only',
    only,
    text,
  ],
  { cwd: new URL('.', import.meta.url).pathname, stdio: 'inherit' },
);
if (native.status !== 0) process.exit(native.status ?? 1);
// side by side, through a page: no image library needed
const b2 = await chromium.launch();
const p2 = await b2.newPage({ viewport: { width: 2560, height: 720 } });
const url = async (f: string) => `data:image/png;base64,${Buffer.from(await Bun.file(`${out}/${f}`).arrayBuffer()).toString('base64')}`;
await p2.setContent(
  `<body style="margin:0;display:flex"><img src="${await url('web.png')}" width=1280 height=720><img src="${await url('native.png')}" width=1280 height=720></body>`,
);
await p2.screenshot({ path: `${out}/compare.png` });
await b2.close();
console.log(`${out}/compare.png (web left, native right)`);
