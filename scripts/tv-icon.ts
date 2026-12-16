// The Apple TV app's icon and top shelf from the cheat sheet's sunny glade (scripts/tv-icon/shoot.ts): its layered
// icon (the glade behind, its plants and mushrooms in front, which tvOS moves apart as the icon is focused) and the
// top shelf's pictures, written into native/forest-tv/app/ForestTV/Assets.xcassets.
// Usage: bun scripts/tv-icon.ts   (first time: bunx playwright-core install chromium-headless-shell)
import { createServer } from 'vite';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Glade } from './tv-icon/shoot';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = ROOT + 'native/forest-tv/app/ForestTV/Assets.xcassets/';
const BRAND = 'App Icon & Top Shelf Image.brandassets';
const INFO = { author: 'xcode', version: 1 };
/** the icon's camera: closer than the card's (2.2), the penny buns at the middle of the icon */
const ICON = { zoom: 3.4, lift: 0.22 };
const SHELF = { zoom: 2, lift: 0.3 };

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'warn',
  plugins: [vanillaExtractPlugin()],
  define: { __APP_VERSION__: '"icon"', __GIT_SHA__: '"icon"', __BUILD_NUMBER__: '""', __BUILD_TIME__: '""' },
  server: { port: 0 },
});
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let icon: Glade[];
let shelf: Glade[];
try {
  const page = await browser.newPage({ locale: 'en-US', deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error(e));
  await page.goto(server.resolvedUrls!.local[0] + 'scripts/tv-icon/');
  await page.waitForFunction(() => 'glade' in window);
  // drawn at twice the largest size, scaled down
  const sizes: [number, number][] = [
    [1280, 768],
    [400, 240],
    [800, 480],
  ];
  icon = await page.evaluate(([z, l, s]) => window.glade(2560, 1536, z, l, s, true), [ICON.zoom, ICON.lift, sizes] as const);
  const wide: [number, number][] = [
    [2320, 720],
    [4640, 1440],
    [1920, 720],
    [3840, 1440],
  ];
  shelf = await page.evaluate(([z, l, s]) => window.glade(4640, 1440, z, l, s, false), [SHELF.zoom, SHELF.lift, wide] as const);
} finally {
  await browser.close();
  await server.close();
}

const json = (path: string, o: object) => {
  mkdirSync(path, { recursive: true });
  writeFileSync(path + '/Contents.json', JSON.stringify(o, null, 2) + '\n');
};
const bytes = (url: string) => Buffer.from(url.split(',')[1]!, 'base64');
const find = (list: Glade[], w: number, h: number) => list.find((g) => g.w === w && g.h === h)!;

rmSync(OUT, { recursive: true, force: true });
json(OUT, { info: INFO });
json(OUT + BRAND, {
  assets: [
    { filename: 'App Icon - App Store.imagestack', idiom: 'tv', role: 'primary-app-icon', size: '1280x768' },
    { filename: 'App Icon.imagestack', idiom: 'tv', role: 'primary-app-icon', size: '400x240' },
    { filename: 'Top Shelf Image Wide.imageset', idiom: 'tv', role: 'top-shelf-image-wide', size: '2320x720' },
    { filename: 'Top Shelf Image.imageset', idiom: 'tv', role: 'top-shelf-image', size: '1920x720' },
  ],
  info: INFO,
});
/** an icon of the brand assets: its layers front to back, each at its scales */
const stack = (name: string, scales: [string, number, number][]) => {
  const dir = `${OUT}${BRAND}/${name}.imagestack`;
  json(dir, { info: INFO, layers: [{ filename: 'Front.imagestacklayer' }, { filename: 'Back.imagestacklayer' }] });
  for (const layer of ['Front', 'Back'] as const) {
    const set = `${dir}/${layer}.imagestacklayer`;
    json(set, { info: INFO });
    const images = scales.map(([scale, w, h]) => {
      const file = `${layer.toLowerCase()}-${w}x${h}.${layer === 'Front' ? 'png' : 'jpg'}`;
      mkdirSync(`${set}/Content.imageset`, { recursive: true });
      const g = find(icon, w, h);
      writeFileSync(`${set}/Content.imageset/${file}`, bytes(layer === 'Front' ? g.front! : g.back!));
      return { filename: file, idiom: 'tv', scale };
    });
    json(`${set}/Content.imageset`, { images, info: INFO });
  }
};
stack('App Icon - App Store', [['1x', 1280, 768]]);
stack('App Icon', [
  ['1x', 400, 240],
  ['2x', 800, 480],
]);
const shelfSet = (name: string, scales: [string, number, number][]) => {
  const dir = `${OUT}${BRAND}/${name}.imageset`;
  mkdirSync(dir, { recursive: true });
  const images = scales.map(([scale, w, h]) => {
    const file = `shelf-${w}x${h}.jpg`;
    writeFileSync(`${dir}/${file}`, bytes(find(shelf, w, h).full!));
    return { filename: file, idiom: 'tv', scale };
  });
  json(dir, { images, info: INFO });
};
shelfSet('Top Shelf Image Wide', [
  ['1x', 2320, 720],
  ['2x', 4640, 1440],
]);
shelfSet('Top Shelf Image', [
  ['1x', 1920, 720],
  ['2x', 3840, 1440],
]);
console.log(`wrote ${OUT}`);
