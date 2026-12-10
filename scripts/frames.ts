// Plays MYCELIUM_ in real time in a real browser and records every frame: its interval, the player's own frame cost,
// the director's phase and the story's shot, and when the next slice is loaded. Prints the frames over a budget.
// Usage: bun scripts/frames.ts [--browser chromium|firefox|safari] [--secs 45] [--text <src>] [--headless]
//        [--unlocked] [--gl] [--calls] [--speed <k>] [--journey-at <s>] [--out <file.json>]
// --speed k: the player's clock runs k times as fast (the story, the growth, the journeys; --secs counts its seconds,
// and every time printed is its), the frames still drawn and timed in real time; up to 6 at 60 Hz (a frame's dt
// is capped at 0.1 s). --journey-at s: on to the next slice at s (the director's moveOn, the dev Space key), with no
// wait for the net: what the journey costs when nothing could be prepared ahead.
// The pixel budget is pinned where it starts, so a measurement keeps one resolution; a shadow budget reports where
// the real one would have stepped (--free-budget lets it). Every frame over 1.5 × the median is listed: at 60 Hz a
// single dropped frame is a 33 ms interval. --hide sky,rain,canopy: layers not drawn (the debug menu's), to find
// which one a slow frame is. --sync waits for the GPU after every frame (a pixel read back) and times that: what a
// frame costs the GPU, in a browser without timer queries (Safari). It costs frames itself: read its intervals as
// such. --pixels <n>: the scene at that many pixels (the desktop's: a pixel per CSS pixel). --shot file.png: the page as the screen shows it at the end (with --freeze-at, the same frame each run).
// --freeze-at <s> stops the story there and draws that frame on (the GPU's work for it, again and again);
// --cycle far,sky,… then leaves one layer out a second at a time, in turn (none first): its cost in that very frame,
// read off a Metal System Trace (CLAUDE.md of the mode).
// --calls: times the renderer's slice work (adding and dropping slices, a slice's setup, build, canopy, shade, each
// layer's setup and build, and the trunks' uploads) and lists every call of 1 ms or more
// --gl: logs what the GL context does for the first time in each frame (a program or texture first drawn with, an
// upload, a mipmap, a new target, a late compile), and prints it beside the slow frames: a stall the player's own
// time doesn't show is usually the browser's GPU work for one of those.
// --unlocked: no vsync, frames as fast as they can be drawn (Chromium's flags, Firefox's layout.frame_rate 0); for
// measuring only: on screen it judders (a 60 Hz panel shows a varying share of the frames drawn).
// Safari: the real one, through safaridriver (WebDriver); once: Safari's Settings → Advanced → "Show features for web
// developers", then Developer → "Allow remote automation". Its window is the stage's size, at the display's dpr.
// Browsers one after another, never in parallel: the numbers are real time.
import { createServer } from 'vite';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import { chromium, firefox } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const { values: a } = parseArgs({
  options: {
    browser: { type: 'string', default: 'chromium' },
    secs: { type: 'string', default: '45' },
    text: { type: 'string', default: 'under the spruces\nneedles and moss' },
    headless: { type: 'boolean', default: false },
    unlocked: { type: 'boolean', default: false },
    gl: { type: 'boolean', default: false },
    calls: { type: 'boolean', default: false },
    speed: { type: 'string', default: '1' },
    'free-budget': { type: 'boolean', default: false },
    hide: { type: 'string', default: '' },
    sync: { type: 'boolean', default: false },
    'freeze-at': { type: 'string' },
    cycle: { type: 'string', default: '' },
    'journey-at': { type: 'string' },
    out: { type: 'string' },
    shot: { type: 'string' },
    pixels: { type: 'string' },
  },
});
/** story seconds to play (the player's clock), how much faster than real time it runs */
const secs = Number(a.secs);
const speed = Math.max(0.1, Number(a.speed));
const journeyAt = a['journey-at'] === undefined ? -1 : Number(a['journey-at']);
const W = 1280;
const H = 720;

/** what the measuring needs of a browser: open a page, run an expression in it, a real click (RUN, and a user
 * gesture for the sound), close */
interface Driver {
  open(url: string): Promise<void>;
  eval<T>(expr: string): Promise<T>;
  click(): Promise<void>;
  /** the page as the screen shows it (the compositor's work included), as PNG bytes */
  shot(): Promise<Buffer>;
  close(): Promise<void>;
}

async function playwright(name: string): Promise<Driver> {
  const browser: Browser =
    name === 'firefox'
      ? await firefox.launch({ headless: a.headless, firefoxUserPrefs: a.unlocked ? { 'layout.frame_rate': 0 } : {} })
      : await chromium.launch({
          headless: a.headless,
          args: [
            '--use-angle=metal',
            '--enable-gpu',
            '--ignore-gpu-blocklist',
            ...(a.unlocked ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
          ],
        });
  const page: Page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'en-US' });
  page.on('pageerror', (e) => console.error(e));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text());
  });
  return {
    open: async (url) => void (await page.goto(url)),
    eval: (expr) => page.evaluate(expr),
    click: () => page.mouse.click(W / 2, H / 2),
    shot: () => page.screenshot(),
    close: () => browser.close(),
  };
}

/** real Safari over WebDriver: safaridriver on a port of its own, a session, plain HTTP */
async function safari(): Promise<Driver> {
  if (a.unlocked) console.log('safari: --unlocked has no switch here, measuring at the display rate');
  const port = 4400 + Math.floor(Math.random() * 500);
  const driver = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: 'ignore' });
  const base = `http://localhost:${port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = (await r.json()) as { value: any };
    if (j.value?.error) throw new Error(`safaridriver ${path}: ${j.value.message || j.value.error}`);
    return j.value;
  };
  for (let i = 0; ; i++) {
    try {
      await call('GET', '/status');
      break;
    } catch (e) {
      if (i > 50) throw e;
      await new Promise((res) => setTimeout(res, 100));
    }
  }
  const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  const s = `/session/${sessionId}`;
  // the window's outer size: the page gets the stage's size less Safari's toolbar
  await call('POST', s + '/window/rect', { x: 0, y: 0, width: W, height: H + 90 });
  return {
    open: (url) => call('POST', s + '/url', { url }),
    eval: (expr) => call('POST', s + '/execute/sync', { script: `return (${expr});`, args: [] }),
    click: async () => {
      const el = await call('POST', s + '/element', { using: 'css selector', value: '#stageWrap' });
      await call('POST', `${s}/element/${Object.values(el)[0]}/click`, {});
    },
    shot: async () => Buffer.from((await call('GET', s + '/screenshot')) as string, 'base64'),
    close: async () => {
      await call('DELETE', s).catch(() => {});
      driver.kill();
    },
  };
}

/** in the page: starts the run if the click didn't, then records every frame of the player's loop */
/** the slices drawn, each as its opacity and scale (a journey's crossing), the current one starred */
function slicesOf(r: any): string {
  return (r?.slices ?? [])
    .map((s: any) => `${s === r.current ? '*' : ''}${s.view.opacity.toFixed(2)}x${s.view.scale.toFixed(2)}`)
    .join(' ');
}

function record(
  speed: number,
  journeyAt: number,
  pin: boolean,
  hide: string[],
  sync: boolean,
  freezeAt: number,
  cycle: string[],
  pixels: number,
): void {
  const w = window as any;
  const rec: any = (w.__rec = { frames: [], loads: [], t0: 0 });
  if (!w.KEYMASH.state.playing) w.KEYMASH.run();
  const p = w.KEYMASH.player;
  // what the start's warm-up of the GPU's pipelines takes (behind the boot text)
  const warm = p.r.warm;
  p.r.warm = function (...args: unknown[]) {
    const t = performance.now();
    warm.apply(p.r, args);
    rec.warm = performance.now() - t;
  };
  for (const id of hide) p.r.debug.hidden.add(id);
  // flat varyings by the first vertex (engine/gl.ts firstVertex): without it ANGLE on Metal rewrites indices
  rec.provoking = !!p.r.gl?.getExtension('WEBGL_provoking_vertex');
  // the budget pinned: a shadow of it hears every frame and tells where the real one would have stepped
  // a scene of this many pixels (a budget of one rung): what a smaller scene would change
  if (pixels > 0) p.r.budget = new p.r.budget.constructor([pixels]);
  if (pin) {
    const b = p.r.budget;
    const shadow = new b.constructor();
    rec.steps = [];
    b.frame = (dt: number) => {
      if (shadow.frame(dt)) rec.steps.push([rec.frames.length, shadow.pixels]);
      return false;
    };
  }
  // the player's frame: its CPU cost (director + renderer + sound), wrapped once the run's loop is bound
  const loop = p.loop;
  // story time: the frame's time as the player sees it (sped up by `speed` from the first frame on)
  // frozen: the story's clock held where it stopped, the real one going on (the cycle's seconds)
  rec.cycle = [];
  const story = (now: number) => {
    const t = rec.t0 + (now - rec.t0) * speed;
    if (freezeAt < 0 || t - rec.t0 < freezeAt * 1000) return t;
    rec.frozenAt ??= now;
    const k = Math.floor((now - rec.frozenAt) / 1000);
    if (k !== rec.k) {
      rec.k = k;
      const id = k === 0 ? '' : (cycle[(k - 1) % cycle.length] ?? '');
      p.r.debug.hidden.clear();
      for (const h of hide) p.r.debug.hidden.add(h);
      for (const h of id.split('+').filter(Boolean)) p.r.debug.hidden.add(h);
      rec.cycle.push([(now - rec.t0) / 1000, id || 'none']);
    }
    return rec.t0 + freezeAt * 1000;
  };
  p.loop = function (now: number) {
    if (!rec.t0 && p.running) rec.t0 = now;
    const s = performance.now();
    loop.call(p, rec.t0 ? story(now) : now);
    const e = performance.now();
    if (!p.running) return;
    // the GPU's share: a pixel of the scene's target read back waits for every draw into it (the canvas's would wait
    // for the browser's swap as well)
    let gpu = 0;
    const gl = p.r?.gl;
    const scene = p.r?.scene;
    if (sync && gl && scene) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, (rec.px ??= new Uint8Array(4)));
      gpu = performance.now() - e;
    }
    const d = p.director;
    const t = (story(now) - rec.t0) / 1000;
    if (journeyAt >= 0 && t >= journeyAt && !rec.moved && d) {
      rec.moved = true;
      d.moveOn();
    }
    if (d && !d.__wrapped) {
      d.__wrapped = true;
      const load = d.load;
      d.load = (src: string, slice: number, stand: unknown) => {
        const ls = performance.now();
        const pr = load(src, slice, stand);
        rec.loads.push({ t: (story(ls) - rec.t0) / 1000, sync: performance.now() - ls, slice });
        pr.then(() => rec.loads.push({ t: (story(performance.now()) - rec.t0) / 1000, done: true, slice }));
        return pr;
      };
    }
    // the dt the player moved by (its pace, in real ms: the story's divided by the speed)
    rec.frames.push([
      t,
      e - s,
      d?.shot ?? '',
      d?.phase ?? '',
      p.r?.budget?.pixels ?? 0,
      (now - rec.t0) / 1000,
      (p.pace?.dt ?? 0) / speed,
      gpu,
      (window as any).slicesOf(p.r),
    ]);
  };
}

/** in the page: GL calls that may cost the browser GPU work, logged with the frame they fall in (WebGL2's prototype:
 * works after the context was made, in every browser) */
function watchGl(): void {
  const w = window as any;
  const rec = w.__rec;
  rec.gl = [];
  const r = w.KEYMASH.player.r;
  const names = new Map<WebGLProgram, string>();
  const name = (prog: WebGLProgram | null) => {
    if (!prog) return 'none';
    if (!names.size)
      for (const set of [r.stage?.p, r.stage?.pw]) for (const [k, v] of Object.entries(set ?? {})) names.set((v as any).prog, k);
    return names.get(prog) ?? 'program?';
  };
  const P = WebGL2RenderingContext.prototype as any;
  const log = (what: string) => rec.gl.push([rec.frames.length, what]);
  const units = new Map<number, WebGLTexture | null>();
  let unit = 0;
  let program: WebGLProgram | null = null;
  const drawn = new WeakSet<object>();
  const ids = new WeakMap<object, number>();
  let nextId = 0;
  const id = (o: object) => {
    if (!ids.has(o)) ids.set(o, ++nextId);
    return ids.get(o);
  };
  const sized = new WeakMap<object, string>();
  const wrap = (fn: string, before: (gl: WebGL2RenderingContext, args: any[]) => void) => {
    const orig = P[fn];
    P[fn] = function (this: WebGL2RenderingContext, ...args: any[]) {
      before(this, args);
      return orig.apply(this, args);
    };
  };
  const bound = (gl: WebGL2RenderingContext) => units.get(unit) ?? null;
  wrap('activeTexture', (_gl, [u]) => void (unit = u - WebGL2RenderingContext.TEXTURE0));
  wrap('bindTexture', (_gl, [, t]) => void units.set(unit, t));
  wrap('useProgram', (_gl, [p]) => void (program = p));
  for (const fn of ['texImage2D', 'texStorage2D', 'texSubImage2D', 'texImage3D', 'texStorage3D', 'texSubImage3D'])
    wrap(fn, (gl, args) => {
      const t = bound(gl);
      const src = args.find((x: any) => x && typeof x === 'object' && 'width' in x);
      const size = src
        ? `${src.width}x${src.height}`
        : args
            .filter((x: any) => typeof x === 'number')
            .slice(2, 5)
            .join('x');
      if (t) sized.set(t, size);
      log(`${fn} tex#${t ? id(t) : '?'} ${size}`);
    });
  wrap('generateMipmap', (gl) => {
    const t = bound(gl);
    log(`generateMipmap tex#${t ? id(t) : '?'} ${t ? (sized.get(t) ?? '') : ''}`);
  });
  wrap('linkProgram', () => log('linkProgram'));
  wrap('compileShader', () => log('compileShader'));
  wrap('createFramebuffer', () => log('createFramebuffer'));
  wrap('renderbufferStorage', (_gl, args) => log(`renderbufferStorage ${args.slice(-2).join('x')}`));
  wrap('readPixels', () => log('readPixels'));
  wrap('clientWaitSync', () => log('clientWaitSync'));
  wrap('bufferData', (_gl, [, data]) => {
    const n = typeof data === 'number' ? data : (data?.byteLength ?? 0);
    if (n > 256 * 1024) log(`bufferData ${(n / 1024).toFixed(0)} KB`);
  });
  // draws ANGLE on Metal can't take as they are: an index offset not on 4 bytes (the indices copied to one that is, by a
  // compute pass, again whenever the buffer changes), a triangle fan (indices made for it)
  rec.odd = {};
  const odd = (what: string) => (rec.odd[`${what} in ${name(program)}`] = (rec.odd[`${what} in ${name(program)}`] ?? 0) + 1);
  for (const fn of ['drawElements', 'drawElementsInstanced'])
    wrap(fn, (_gl, [, , , offset]) => void (offset % 4 && odd('index offset off 4 bytes')));
  for (const fn of ['drawArrays', 'drawArraysInstanced'])
    wrap(fn, (_gl, [mode]) => void (mode === WebGL2RenderingContext.TRIANGLE_FAN && odd('triangle fan')));
  for (const fn of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'])
    wrap(fn, () => {
      if (program && !drawn.has(program)) {
        drawn.add(program);
        log(`first draw with ${name(program)}`);
      }
      for (const t of units.values())
        if (t && !drawn.has(t)) {
          drawn.add(t);
          log(`first draw with tex#${id(t)} ${sized.get(t) ?? '(uploaded before the watch)'} in ${name(program)}`);
        }
    });
}

/** in the page: the renderer's slice work timed, once its first slice stands (prototypes: every later slice too) */
function watchCalls(): void {
  const w = window as any;
  const rec = w.__rec;
  rec.calls = [];
  // `always`: every call listed, with its first argument (GPU work whose CPU side is short: a shade bake)
  const time = (o: any, fn: string, label: string, always = false) => {
    const orig = o[fn];
    if (typeof orig !== 'function' || orig.__timed) return;
    o[fn] = function (this: unknown, ...args: unknown[]) {
      const t = performance.now();
      try {
        return orig.apply(this, args);
      } finally {
        const ms = performance.now() - t;
        if (ms >= 1 || always) rec.calls.push([rec.frames.length, always ? `${label}(${JSON.stringify(args[0])})` : label, ms]);
      }
    };
    o[fn].__timed = true;
  };
  const r = w.KEYMASH.player.r;
  for (const fn of ['addSlice', 'dropSlice', 'addTrunks', 'preview', 'stand']) time(r, fn, `renderer.${fn}`);
  const hook = setInterval(() => {
    const sl = r.current;
    if (!sl) return;
    clearInterval(hook);
    const S = Object.getPrototypeOf(sl);
    for (const fn of ['setup', 'build', 'buildCrown', 'assignSlots', 'dispose']) time(S, fn, `slice.${fn}`);
    time(S, 'bakeShade', 'slice.bakeShade', true);
    for (const l of sl.layers) {
      const P = Object.getPrototypeOf(l);
      for (const fn of ['setup', 'build', 'dispose', 'hold', 'upload1']) time(P, fn, `${l.constructor.name}.${fn}`);
    }
    // the trunks' kind: textures made when the first holder stands a trunk
    for (const k of r.kinds ?? [])
      for (const fn of ['hold', 'upload1', 'release']) time(Object.getPrototypeOf(k), fn, `${k.constructor.name}.${fn}`);
  }, 20);
}

const until = async (d: Driver, expr: string, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((res) => setTimeout(res, 100)))
    if (await d.eval<boolean>(expr)) return;
  throw new Error(`timed out: ${expr}`);
};

const server = await createServer({
  root: new URL('..', import.meta.url).pathname,
  configFile: false,
  cacheDir: 'node_modules/.vite-frames',
  logLevel: 'warn',
  plugins: [vanillaExtractPlugin()],
  define: { __APP_VERSION__: '"frames"', __GIT_SHA__: '"frames"', __BUILD_NUMBER__: '""', __BUILD_TIME__: '""' },
  // cross-origin isolated: Firefox's and Safari's timers to some µs instead of whole ms (perf.ts does the same)
  server: { port: 0, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
});
await server.listen();
let d: Driver | null = null;
try {
  d = a.browser === 'safari' ? await safari() : await playwright(a.browser!);
  await d.open(server.resolvedUrls!.local[0] + '?mode=mycelium&code=' + encodeURIComponent(a.text!));
  await until(d, `'KEYMASH' in window`, 60000);
  await d.click();
  const hide = a.hide!.split(',').filter(Boolean);
  await d.eval(`window.slicesOf = ${slicesOf.toString()}`);
  await d.eval(
    `(${record.toString()})(${speed}, ${journeyAt}, ${!a['free-budget']}, ${JSON.stringify(hide)}, ${a.sync}, ${a['freeze-at'] === undefined ? -1 : Number(a['freeze-at'])}, ${JSON.stringify(a.cycle!.split(',').filter(Boolean))}, ${Number(a.pixels ?? 0)})`,
  );
  if (a.gl) await d.eval(`(${watchGl.toString()})()`);
  if (a.calls) await d.eval(`(${watchCalls.toString()})()`);
  await until(d, `window.__rec.t0 > 0`, 60000).catch(async (e) => {
    console.log(await d!.eval(`[document.getElementById('boot')?.textContent, KEYMASH.player.running, KEYMASH.mode]`));
    throw e;
  });
  await new Promise((res) => setTimeout(res, (secs * 1000) / speed));
  if (a.shot) writeFileSync(a.shot, await d.shot());
  const rec = await d.eval<any>(`window.__rec`);
  // [story s, player ms, shot, phase, budget px, real s, paced ms, GPU wait ms (--sync)]: intervals in real time,
  // every time printed the story's
  const frames: [number, number, string, string, number, number, number, number, string][] = rec.frames;
  const iv = frames.slice(1).map((f, i) => ({ t: f[0], dt: (f[5] - frames[i]![5]) * 1000, cpu: f[1], shot: f[2], phase: f[3] }));
  const sorted = iv.map((f) => f.dt).sort((x, y) => x - y);
  const q = (k: number) => sorted[Math.floor(k * (sorted.length - 1))]!.toFixed(1);
  // the canvas and the scene as the run ended (the scene: the budget's and the renderer's cap on it, in pixels)
  const size = await d.eval<number[]>(
    `(() => { const r = window.KEYMASH?.player?.r; return r ? [r.cv.width, r.cv.height, r.scene?.w ?? 0, r.scene?.h ?? 0] : []; })()`,
  );
  if (size.length)
    console.log(`canvas ${size[0]}×${size[1]}, scene ${size[2]}×${size[3]} (${((size[2]! * size[3]!) / 1e6).toFixed(2)} MP)`);
  if (speed !== 1) console.log(`story at ${speed}× real time: ${secs} s of it in ${(secs / speed).toFixed(1)} s`);
  console.log(
    `${a.browser}: ${frames.length} frames in ${(secs / speed).toFixed(1)}s; interval median ${q(0.5)} ms, p95 ${q(0.95)}, p99 ${q(0.99)}, max ${q(1)}`,
  );
  // how steady the frame times are (seconds 2 … 12): a browser that stamps frames with the display's refresh is flat
  // and the dt the player moved by (its pace): what a pan shows
  const steadiness = (label: string, xs: number[]) => {
    if (xs.length < 3) return;
    const m = xs.reduce((x, y) => x + y, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((x, y) => x + (y - m) ** 2, 0) / xs.length);
    const change = xs.slice(1).reduce((x, y, i) => x + Math.abs(y - xs[i]!), 0) / (xs.length - 1) / m;
    console.log(`${label} 2-12 s: mean ${m.toFixed(2)} ms, sd ${sd.toFixed(2)}, frame-to-frame change ${(100 * change).toFixed(1)}%`);
  };
  const window = frames.slice(1).filter((f) => f[0] > 2 && f[0] < 12);
  steadiness(
    'steadiness',
    iv.filter((f) => f.t > 2 && f.t < 12).map((f) => f.dt),
  );
  if (window.some((f) => f[6]))
    steadiness(
      'the dt moved by',
      window.map((f) => f[6]),
    );
  console.log(`WEBGL_provoking_vertex: ${rec.provoking ? 'offered' : 'not offered'}`);
  if (rec.warm !== undefined) console.log(`warm-up at the start: ${rec.warm.toFixed(1)} ms`);
  console.log('loads:', JSON.stringify(rec.loads.map((l: any) => ({ ...l, t: +l.t.toFixed(2), sync: l.sync && +l.sync.toFixed(1) }))));
  const med = Number(q(0.5));
  console.log(`frames over ${(1.5 * med).toFixed(0)} ms, dropped ones (t s, interval ms, player cpu ms, shot):`);
  const gl: [number, string][] = rec.gl ?? [];
  for (const [i, f] of iv.entries()) {
    if (f.dt <= 1.5 * med) continue;
    console.log(`  ${f.t.toFixed(2)}  ${f.dt.toFixed(1)}  ${f.cpu.toFixed(1)}  ${f.shot}`);
    // frames[i + 1] ends this interval: what the frames just before it asked of the GPU
    const near = gl.filter(([n]) => n >= i - 2 && n <= i + 1);
    const counts = new Map<string, number>();
    for (const [n, what] of near) counts.set(`frame ${n - i - 1}: ${what}`, (counts.get(`frame ${n - i - 1}: ${what}`) ?? 0) + 1);
    const lines = [...counts].map(([k, c]) => `      ${k}${c > 1 ? ` ×${c}` : ''}`);
    for (const l of lines.slice(0, 12)) console.log(l);
    if (lines.length > 12) console.log(`      … ${lines.length - 12} more`);
  }
  for (const [n, px] of (rec.steps ?? []) as [number, number][])
    console.log(`budget pinned; it would have stepped to ${px} px at ${frames[Math.min(n, frames.length - 1)]![0].toFixed(2)} s`);
  if (a.calls) {
    console.log('calls of 1 ms or more (t s: what ms), nested ones listed before the call holding them');
    const at = (n: number) => frames[Math.min(n, frames.length - 1)]![0];
    for (const [n, what, ms] of (rec.calls ?? []) as [number, string, number][])
      console.log(`  ${at(n).toFixed(2)}: ${what} ${ms.toFixed(1)}`);
  }
  if (a.gl && rec.odd) {
    console.log('draws ANGLE on Metal turns into compute work (per frame, averaged):');
    for (const [k, n] of Object.entries(rec.odd as Record<string, number>).sort((x, y) => y[1] - x[1]))
      console.log(`  ${(n / frames.length).toFixed(1).padStart(6)}  ${k}`);
  }
  if (a.gl) {
    // every first use after the start, by second, to see what comes in when
    console.log('gl: first uses and uploads after 2 s (t s: what)');
    const at = (n: number) => frames[Math.min(n, frames.length - 1)]![0];
    const seen = new Map<string, number>();
    for (const [n, what] of gl) {
      if (at(n) < 2) continue;
      const k = `${at(n).toFixed(1)}: ${what}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    for (const [k, c] of seen) console.log(`  ${k}${c > 1 ? ` ×${c}` : ''}`);
  }
  if (a.sync) {
    // the frames the GPU took longest over, and what it takes per shot and phase
    console.log('GPU wait (--sync), the 15 longest (t s: ms, shot, phase):');
    const byGpu = frames.slice(1).sort((x, y) => y[7] - x[7]);
    for (const f of byGpu.slice(0, 15)) console.log(`  ${f[0].toFixed(2)}: ${f[7].toFixed(1)}  ${f[2]}  ${f[3]}  ${f[8]}`);
    const groups = new Map<string, number[]>();
    for (const f of frames.slice(1)) {
      const k = `${f[2]} / ${f[3]}`;
      groups.set(k, [...(groups.get(k) ?? []), f[7]]);
    }
    console.log('GPU wait per shot / phase: median, p90, max (ms)');
    for (const [k, xs] of groups) {
      xs.sort((x, y) => x - y);
      const at = (q: number) => xs[Math.floor(q * (xs.length - 1))]!.toFixed(1);
      console.log(`  ${k}: ${at(0.5)} ${at(0.9)} ${at(1)}  (${xs.length} frames)`);
    }
  }
  console.log('per second: fps / median interval / worst interval / mean cpu / budget px / shot');
  for (let s = 0; s < secs; s++) {
    const w = iv.filter((f) => f.t >= s && f.t < s + 1);
    if (!w.length) continue;
    const ds = w.map((f) => f.dt).sort((x, y) => x - y);
    const worst = ds.at(-1)!;
    const mid = ds[ds.length >> 1]!;
    const cpu = w.reduce((x, f) => x + f.cpu, 0) / w.length;
    const px = frames.filter((f) => f[0] < s + 1).at(-1)![4];
    const cols = [Math.round(w.length * speed), mid.toFixed(1), worst.toFixed(1), cpu.toFixed(1)]
      .map((v) => String(v).padStart(6))
      .join('');
    console.log(`  ${String(s).padStart(2)}s${cols}  ${px}  ${w.at(-1)!.shot}`);
  }
  // the cycle's steps in real seconds since the first frame: match them to a trace by the freeze's start
  // and each step's frames (the first 0.2 s of a step left out: the change settling): what leaving it out saves
  const steps = (rec.cycle ?? []) as [number, string][];
  const none: number[] = [];
  const stepMs = steps.map(([t, id], i) => {
    const end = steps[i + 1]?.[0] ?? Infinity;
    const xs = iv
      .filter((_, j) => frames[j + 1]![5] >= t + 0.2 && frames[j + 1]![5] < end)
      .map((f) => f.dt)
      .sort((x, y) => x - y);
    const med = xs[xs.length >> 1] ?? NaN;
    if (id === 'none') none.push(med);
    return [t, id, med, xs.length] as const;
  });
  const base = none.length ? none.reduce((x, y) => x + y, 0) / none.length : NaN;
  for (const [t, id, med, n] of stepMs)
    console.log(
      `cycle at ${t.toFixed(2)} s real: ${id.padEnd(10)} left out, median interval ${med.toFixed(2)} ms (${n} frames)${id === 'none' ? '' : `, saves ${(base - med).toFixed(2)}`}`,
    );
  if (a.out) writeFileSync(a.out, JSON.stringify(rec));
} finally {
  await d?.close();
  await server.close();
}
