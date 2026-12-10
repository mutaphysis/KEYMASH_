// MYCELIUM_'s captures (dev builds: C on the stage freezes the frame, a region and a note, Enter saves into
// debug/captures/<when>-<note>/): reads one, and restores it in a browser of its own, the same frame again.
//
// Usage: bun scripts/capture.ts [capture] [--json] [--diff] [--repro] [--steps 30,120] [--dt 0.016667]
//        [--hide fog,rain] [--eval <js>] [--out <dir>] [--headed]
// capture: a capture's folder, its frame.png, or its name under debug/captures; none: the newest (LATEST).
// With no flag: what the capture says — the note, the region, the text, the director, the camera, the climate, the
// last frames' timing, the page's errors, the git state it was taken on, its pictures.
// --json: the whole capture (the notes, and the snapshot decoded). --diff: the uncommitted changes it was taken with
// (git diff HEAD on its commit; `git apply` it on that commit to stand where the user stood).
// --repro: starts a dev server and Chromium (real GPU: ANGLE on Metal; headless), the stage at the capture's size and
// pixel ratio, reduced motion as it was; plays the capture's text, then sets up the capture's state in its place
// (snapshot.ts: every ground read again from what it was asked with, the renderer, its slices, the director) and
// draws its frame: repro.png and repro-region.png beside frame.png (or in --out), with how far they differ from it
// (repro-diff.png: the difference, brightened). A ground the readers now read differently is said: the picture then
// shows the code as it is now. --steps 30,120: then that many frames of --dt on (no sound: the same every time),
// repro-<n>.png at each. --hide: layers left out first (the debug menu's ids, and canopy). --eval: run in the page
// before the shots (KEYMASH.player is the player, KEYMASH.player.r the renderer). --headed: a visible browser, left
// open after the shots until Ctrl-C.
import { createServer } from 'vite';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CAPTURE_DIR, CAPTURE_KEY } from '../src/modes/mycelium/capture/file';
import type { CaptureFile } from '../src/modes/mycelium/capture/file';
import { decode } from '../src/modes/mycelium/capture/codec';
import type { Snapshot } from '../src/modes/mycelium/capture/snapshot';
import { textOf } from './capture/png';

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: 'boolean', default: false },
    diff: { type: 'boolean', default: false },
    repro: { type: 'boolean', default: false },
    steps: { type: 'string', default: '' },
    dt: { type: 'string', default: String(1 / 60) },
    hide: { type: 'string', default: '' },
    eval: { type: 'string' },
    out: { type: 'string' },
    headed: { type: 'boolean', default: false },
  },
});

const ROOT = resolve(import.meta.dir, '..');

/** the capture's frame.png: from a folder, a file, a name, or LATEST */
function framePath(arg: string | undefined): string {
  const base = join(ROOT, CAPTURE_DIR);
  if (!arg) {
    const latest = join(base, 'LATEST');
    if (!existsSync(latest)) throw new Error(`no captures yet (${CAPTURE_DIR}/LATEST): press C on MYCELIUM_'s stage in the dev server`);
    arg = join(base, readFileSync(latest, 'utf8').trim());
  }
  for (const p of [arg, join(base, arg)]) {
    if (!existsSync(p)) continue;
    return statSync(p).isDirectory() ? join(p, 'frame.png') : p;
  }
  throw new Error(`no capture at ${arg}`);
}

const frame = framePath(positionals[0]);
const dir = dirname(frame);
const text = textOf(readFileSync(frame), CAPTURE_KEY);
if (!text) throw new Error(`${frame} carries no capture (${CAPTURE_KEY})`);
const file = JSON.parse(text) as CaptureFile;
const n = file.notes;

if (a.json) {
  console.log(
    JSON.stringify(
      { notes: n, state: decode<Snapshot>(file.state) },
      (_, v) =>
        ArrayBuffer.isView(v) ? `<${v.constructor.name} ${(v as Float32Array).length}>` : v instanceof Map ? Object.fromEntries(v) : v,
      2,
    ),
  );
  process.exit(0);
}
if (a.diff) {
  if (!n.git) throw new Error('the capture has no git state');
  if (n.git.diff === null) throw new Error('the changes were too large to keep');
  process.stdout.write(n.git.diff);
  process.exit(0);
}

summary();
if (a.repro) await repro();

function summary(): void {
  const s = decode<Snapshot>(file.state);
  const q = (v: string) => JSON.stringify(v);
  const line = (k: string, v: string) => console.log(`  ${k.padEnd(9)}${v}`);
  console.log(`capture ${dir.replace(ROOT + '/', '')}`);
  line('note', n.note ? q(n.note) : '(none)');
  line('when', `${n.when} (page up ${n.uptime.toFixed(0)} s) · ${n.version}`);
  if (n.git) {
    const here = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: ROOT }).stdout.toString().trim();
    const dirty = n.git.dirty.length
      ? `, ${n.git.dirty.length} changed or new (${n.git.diff === null ? 'too large to keep' : '--diff'})`
      : ', clean';
    line(
      'git',
      `${n.git.commit.slice(0, 9)} on ${n.git.branch}${dirty}${here === n.git.commit ? '' : ` · HEAD is ${here.slice(0, 9)} now`}`,
    );
  }
  line('browser', `${n.agent}`);
  line('gpu', n.gpu);
  const st = n.stage;
  const budget = Number.isFinite(st.budget) ? `${(st.budget / 1e6).toFixed(2)} MP budget` : 'top budget';
  line('stage', `${st.css.join('×')} CSS @${st.dpr} → canvas ${st.canvas.join('×')}, scene ${st.scene.join('×')} (${budget})`);
  line(
    'motion',
    `${n.reducedMotion ? 'reduced' : 'full'} · pointer ${n.pointer}${n.focus ? '' : ' · page unfocused'}${n.visible ? '' : ' · page hidden'}`,
  );
  line('region', n.region ? `${n.region.join(', ')} (canvas px: x, y, w, h) → region.png, marked.png` : 'the whole frame');
  const d = n.director;
  line('text', q(s.src));
  if (d) {
    if (d.src !== s.src) line('shown', `${q(d.src)} (an edit's forest not there yet)`);
    line('director', `${d.phase} · camera ${d.shot} · slice ${d.slice}${d.landsIn ? ` · lands in ${d.landsIn.toFixed(2)} s` : ''}`);
  }
  const c = n.camera;
  line(
    'camera',
    `x ${c.x.toFixed(1)} y ${c.y.toFixed(1)} · zoom ${c.zoom.toFixed(3)} (view ${c.viewW.toFixed(0)}×${c.viewH.toFixed(0)})${c.forward ? ` · forward ${c.forward.toFixed(3)}` : ''}`,
  );
  for (const [i, sl] of n.slices.entries()) {
    const m = Object.entries(sl.metrics)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
    const ask = s.grounds[i]?.ask;
    const from = ask ? `slice ${ask.options.slice ?? 0}${ask.options.stand ? ', standing on the last' : ''}` : 'ground saved whole';
    line(
      i ? '' : 'slices',
      `${sl.current ? '*' : ' '}${i}: ${from} · age ${sl.age.toFixed(2)} s${sl.grows ? '' : ' (held)'} · opacity ${sl.opacity} scale ${sl.scale} · ${m}`,
    );
  }
  if (n.climate)
    line(
      'climate',
      Object.entries(n.climate)
        .map(([k, v]) => `${k} ${v}`)
        .join('  '),
    );
  const dbg = n.debug;
  const tweaks = [
    dbg.hidden.length && `hidden: ${dbg.hidden.join(', ')}`,
    dbg.wire && 'wireframe',
    dbg.wind !== 1 && `wind ×${dbg.wind}`,
    dbg.pinned && 'climate pinned',
    dbg.rates && 'clock rates changed',
  ].filter(Boolean);
  if (tweaks.length) line('debug', tweaks.join(' · '));
  const iv = n.frames.map((f) => f[0]).sort((x, y) => x - y);
  const cost = n.frames.map((f) => f[2]).sort((x, y) => x - y);
  const mid = (v: number[]) => (v.length ? v[v.length >> 1]!.toFixed(1) : '-');
  const slow = iv.filter((v) => v > 25).length;
  line(
    'frames',
    `${n.fps} fps · last ${iv.length}: interval median ${mid(iv)} ms, worst ${(iv.at(-1) ?? 0).toFixed(1)} ms, ${slow} over 25 ms · own cost median ${mid(cost)} ms, worst ${(cost.at(-1) ?? 0).toFixed(1)} ms`,
  );
  line('errors', n.errors.length ? '' : 'none');
  for (const e of n.errors) console.log(`    ${e.split('\n')[0]}`);
  line('pictures', `frame.png (lossless, full size), marked.jpg, region.png${n.drawn.length ? `, without-<layer>.jpg` : ''}`);
  line(
    'drawn',
    `${n.region ? 'in the region' : 'in the frame'} by ${n.drawn.join(' ') || 'none of the layers'}; not by ${n.layers.filter((id) => !n.drawn.includes(id)).join(' ') || '-'}`,
  );
  console.log(`  restore: bun scripts/capture.ts ${basename(dir)} --repro`);
}

async function repro(): Promise<void> {
  const out = a.out ? resolve(a.out) : dir;
  mkdirSync(out, { recursive: true });
  const st = n.stage;
  const [W, H] = st.css;
  const server = await createServer({
    root: ROOT,
    configFile: false,
    cacheDir: 'node_modules/.vite-capture',
    logLevel: 'warn',
    plugins: [vanillaExtractPlugin()],
    define: { __APP_VERSION__: '"capture"', __GIT_SHA__: '"capture"', __BUILD_NUMBER__: '""', __BUILD_TIME__: '""' },
    server: { port: 0 },
  });
  await server.listen();
  const browser = await chromium.launch({
    headless: !a.headed,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    // the page bigger than the stage: the player holds the stage at the capture's size itself
    const page = await browser.newPage({
      viewport: { width: Math.max(W, 1280), height: Math.max(H, 800) },
      deviceScaleFactor: st.dpr,
      reducedMotion: n.reducedMotion ? 'reduce' : 'no-preference',
      locale: 'en-US',
    });
    page.on('pageerror', (e) => console.error('page:', e.message));
    page.on('console', (m) => {
      // (the link's stage-only view asks for fullscreen on the tap that starts it: refused headless, no matter)
      if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('requestFullscreen'))
        console.log(`page ${m.type()}:`, m.text());
    });
    const s = decode<Snapshot>(file.state);
    await page.goto(server.resolvedUrls!.local[0] + '?mode=mycelium&code=' + encodeURIComponent(s.src));
    await page.waitForFunction(() => 'KEYMASH' in window, null, { timeout: 60000 });
    // RUN needs a tap (the link's stage-only view waits for it)
    await page.mouse.click(400, 300);
    await page.evaluate(() => {
      if (!window.KEYMASH.state.playing) window.KEYMASH.run();
    });
    await page.waitForFunction(() => (window.KEYMASH.player as any).running && (window.KEYMASH.player as any).capture, null, {
      timeout: 120000,
    });
    const notes = await page.evaluate((state) => (window.KEYMASH.player as any).capture.restore(state), file.state);
    console.log(`restored${notes.length ? ':' : ''}`);
    // a ground read in Firefox or Safari: their Math.sin and kin round the last bits otherwise than Chromium's, so
    // its digest differs with no reader changed (the picture still matches to a few levels)
    const engine = /Firefox\//.test(n.agent)
      ? 'Firefox'
      : /Chrome\//.test(n.agent)
        ? null
        : /Safari\//.test(n.agent)
          ? 'Safari'
          : 'another browser';
    const git = (...args: string[]) =>
      Bun.spawnSync(['git', ...args], { cwd: ROOT })
        .stdout.toString()
        .trim();
    const same =
      n.git?.commit === git('rev-parse', 'HEAD') && !n.git.dirty.some((f) => f.includes('src/')) && !git('status', '--porcelain', 'src');
    for (const w of notes)
      console.log(
        `  ! ${engine && w.includes('reads differently') ? `${w.replace(/ \(the readers changed since\)/, '')}: read in ${engine}, whose maths round otherwise than Chromium's${same ? " (the code is the capture's)" : ', or the readers changed since'}` : w}`,
      );
    if (a.hide)
      await page.evaluate((ids) => {
        for (const id of ids) (window.KEYMASH.player as any).r.debug.hidden.add(id);
      }, a.hide.split(','));
    if (a.eval) console.log('eval:', await page.evaluate(a.eval));
    const shoot = async (name: string, compare: boolean) => {
      const shot = await page.evaluate((region) => (window.KEYMASH.player as any).capture.shoot(region), n.region);
      writeFileSync(join(out, `${name}.png`), Buffer.from(shot.frame, 'base64'));
      if (shot.region) writeFileSync(join(out, `${name}-region.png`), Buffer.from(shot.region, 'base64'));
      const files = [`${name}.png`, shot.region && `${name}-region.png`].filter(Boolean).join(', ');
      if (!compare) return console.log(`  ${files}`);
      const diff = await page.evaluate(differ, [readFileSync(frame).toString('base64'), shot.frame, n.region] as const);
      writeFileSync(join(out, `${name}-diff.png`), Buffer.from(diff.png, 'base64'));
      console.log(`  ${files}, ${name}-diff.png`);
      const where = (d: Stat) =>
        d.size
          ? `mean ${d.mean.toFixed(3)}, max ${d.max} (of 255), ${(100 * d.off).toFixed(2)} % of pixels off by more than 8`
          : 'sizes differ';
      console.log(`  against frame.png: ${where(diff.all)}${n.region ? ` · in the region: ${where(diff.region)}` : ''}`);
    };
    console.log(`into ${out.replace(ROOT + '/', '')}:`);
    await shoot('repro', true);
    const dt = Number(a.dt);
    let at = 0;
    for (const k of a.steps.split(',').filter(Boolean).map(Number)) {
      await page.evaluate(([frames, dt]) => (window.KEYMASH.player as any).capture.step(frames, dt), [k - at, dt] as const);
      at = k;
      await shoot(`repro-${k}`, false);
    }
    if (a.headed) {
      console.log('the browser stays open: Ctrl-C ends');
      await new Promise(() => {});
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

interface Stat {
  size: boolean;
  mean: number;
  max: number;
  off: number;
}

/** in the page: how far two PNGs (base64) differ, all of them and within `region`, and their difference brightened */
async function differ([was, now, region]: readonly [string, string, [number, number, number, number] | null]): Promise<{
  all: Stat;
  region: Stat;
  png: string;
}> {
  const pixels = async (b64: string) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, bmp.width, bmp.height);
  };
  const [p, q] = await Promise.all([pixels(was), pixels(now)]);
  const same = p.width === q.width && p.height === q.height;
  const out = new ImageData(q.width, q.height);
  const stat = (box: [number, number, number, number]): Stat => {
    if (!same) return { size: false, mean: 0, max: 0, off: 0 };
    let sum = 0;
    let max = 0;
    let off = 0;
    for (let y = box[1]; y < box[1] + box[3]; y++)
      for (let x = box[0]; x < box[0] + box[2]; x++) {
        const i = (y * p.width + x) * 4;
        let worst = 0;
        for (let k = 0; k < 3; k++) {
          const d = Math.abs(p.data[i + k]! - q.data[i + k]!);
          sum += d;
          worst = Math.max(worst, d);
          out.data[i + k] = Math.min(255, d * 8);
        }
        out.data[i + 3] = 255;
        max = Math.max(max, worst);
        if (worst > 8) off++;
      }
    return { size: true, mean: sum / (3 * box[2] * box[3]), max, off: off / (box[2] * box[3]) };
  };
  const region_ = region ? stat(region) : { size: false, mean: 0, max: 0, off: 0 };
  const all = stat([0, 0, p.width, p.height]);
  const c = new OffscreenCanvas(q.width, q.height);
  c.getContext('2d')!.putImageData(out, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { all, region: region_, png: btoa(bin) };
}
