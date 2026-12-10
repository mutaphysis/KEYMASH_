// MYCELIUM_'s capture, dev builds only (player.ts imports it under import.meta.env.DEV): C freezes the frame; drag a
// region over what is wrong (or none: the whole frame), write a note, Enter saves, Esc goes on. The dev server
// (scripts/capture/plugin.ts) writes debug/captures/<when>-<note>/: frame.png with the whole state in a text chunk
// (snapshot.ts, codec.ts) and notes on what was going on (file.ts), marked.png with the region drawn on it,
// region.png, and the region again with each layer left out in turn (without-<id>.png). scripts/capture.ts reads one
// and restores it in a browser of its own: the same frame, to look at and step on from.
import { VERSION_LABEL } from '../../../version';
import { t } from '../messages';
import { captureBar, captureHint, captureLayer, captureNote, captureRegion, small } from '../debug.css';
import { decode, encode, toBase64 } from './codec';
import { CAPTURE_KEY } from './file';
import type { CaptureFile, CaptureNotes } from './file';
import { restore, snapshot } from './snapshot';
import type { CaptureHost, Snapshot } from './snapshot';

/** frames kept for the notes */
const FRAMES = 240;
const ERRORS = 40;
/** CSS pixels a drag must cover to mark a region (less: a click, the whole frame) */
const DRAG_MIN = 4;
/** pixels wide at most: the pictures that show the whole frame again (not frame.png) */
const OVERVIEW = 1280;
/** ms the saved line stays before the forest goes on */
const SAVED_FOR = 1500;

type Box = [number, number, number, number];

export class Capture {
  /** the last frames: interval, dt, cost (ms), oldest first */
  private frames: [number, number, number][] = [];
  private last = 0;
  private fps = 60;
  private errors: string[] = [];
  /** while open: the overlay, the frozen frame and its state (encoded at once: the objects are live), the region */
  private open: {
    layer: HTMLElement;
    box: HTMLElement;
    note: HTMLInputElement;
    status: HTMLElement;
    frame: ImageData;
    state: unknown;
    notes: Omit<CaptureNotes, 'note' | 'region' | 'layers' | 'drawn'>;
    region: Box | null;
    saving: boolean;
  } | null = null;

  constructor(private host: CaptureHost) {
    window.addEventListener('keydown', (e) => this.key(e));
    // the page's last errors and warnings go into the notes
    const keep = (kind: string, args: unknown[]) => {
      this.errors.push(`${kind}: ${args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(' ')}`);
      if (this.errors.length > ERRORS) this.errors.shift();
    };
    for (const kind of ['error', 'warn'] as const) {
      const was = console[kind].bind(console);
      console[kind] = (...args: unknown[]) => {
        keep(kind, args);
        was(...args);
      };
    }
    window.addEventListener('error', (e) => keep('uncaught', [e.error ?? e.message]));
    window.addEventListener('unhandledrejection', (e) => keep('unhandled', [e.reason]));
  }

  /** each frame of the player's loop: when it came, its dt (s), what it cost (ms) */
  tick(now: number, dt: number, cost: number): void {
    if (this.last) this.frames.push([now - this.last, dt * 1000, cost]);
    if (this.frames.length > FRAMES) this.frames.shift();
    this.last = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
  }

  private key(e: KeyboardEvent): void {
    const o = this.open;
    if (o) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!o.saving) this.close(true);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!o.saving) void this.save();
      }
      return;
    }
    if (e.code !== 'KeyC' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return;
    if (!this.host.running() || this.host.frozen() || (e.target as HTMLElement | null)?.closest?.('textarea, input, select')) return;
    e.preventDefault();
    this.take();
  }

  /** frozen now: the state saved before anything moves on, the frame drawn again as it stands and read back */
  private take(): void {
    const host = this.host;
    host.freeze(true);
    const state = encode(snapshot(host));
    const frame = host.r.still();
    if (!frame) {
      host.freeze(false);
      return;
    }
    const notes = this.notes(frame);
    const layer = document.createElement('div');
    layer.className = captureLayer;
    const box = document.createElement('div');
    box.className = captureRegion;
    box.hidden = true;
    const bar = document.createElement('div');
    bar.className = captureBar;
    const hint = document.createElement('div');
    hint.className = captureHint;
    hint.textContent = t('captureHint');
    const note = document.createElement('input');
    note.className = captureNote;
    note.placeholder = t('captureNote');
    const save = this.button(t('captureSave'), () => void this.save());
    const cancel = this.button(t('captureCancel'), () => this.close(true));
    const status = document.createElement('div');
    status.className = captureHint;
    bar.append(hint, note, save, cancel, status);
    layer.append(box, bar);
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.drag(layer, box);
    host.wrap.append(layer);
    this.open = { layer, box, note, status, frame, state, notes, region: null, saving: false };
    note.focus();
  }

  private button(text: string, click: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = small;
    b.textContent = text;
    b.addEventListener('click', click);
    return b;
  }

  /** a region dragged out over the stage, kept in the canvas's pixels; a click clears it (the whole frame) */
  private drag(layer: HTMLElement, box: HTMLElement): void {
    let from: [number, number] | null = null;
    const at = (e: PointerEvent): [number, number] => {
      const r = layer.getBoundingClientRect();
      return [Math.max(0, Math.min(r.width, e.clientX - r.left)), Math.max(0, Math.min(r.height, e.clientY - r.top))];
    };
    const show = (e: PointerEvent) => {
      const o = this.open;
      if (!from || !o) return;
      const [x, y] = at(e);
      const css: Box = [Math.min(from[0], x), Math.min(from[1], y), Math.abs(x - from[0]), Math.abs(y - from[1])];
      const big = css[2] >= DRAG_MIN && css[3] >= DRAG_MIN;
      box.hidden = !big;
      Object.assign(box.style, { left: `${css[0]}px`, top: `${css[1]}px`, width: `${css[2]}px`, height: `${css[3]}px` });
      // in the canvas's pixels
      const k = this.host.canvas.width / layer.getBoundingClientRect().width;
      const px = css.map((v) => Math.round(v * k)) as Box;
      o.region = big && px[2] > 0 && px[3] > 0 ? px : null;
    };
    layer.addEventListener('pointerdown', (e) => {
      if (this.open?.saving) return;
      layer.setPointerCapture(e.pointerId);
      from = at(e);
      show(e);
    });
    layer.addEventListener('pointermove', show);
    layer.addEventListener('pointerup', (e) => {
      show(e);
      from = null;
      this.open?.note.focus();
    });
  }

  /** what was going on, read as the frame froze */
  private notes(frame: ImageData): Omit<CaptureNotes, 'note' | 'region' | 'layers' | 'drawn'> {
    const r = this.host.r;
    const s = r.save();
    const d = this.host.director();
    const c = r.climateNow();
    const fixed = (v: number) => Math.round(v * 1000) / 1000;
    return {
      when: new Date().toISOString(),
      uptime: fixed(performance.now() / 1000),
      version: VERSION_LABEL,
      url: location.href,
      agent: navigator.userAgent,
      gpu: r.gpu(),
      stage: {
        css: [s.size.w, s.size.h],
        dpr: s.size.dpr,
        canvas: [frame.width, frame.height],
        scene: [s.scene.w, s.scene.h],
        budget: s.scene.pixels,
      },
      reducedMotion: r.gentle,
      pointer: matchMedia('(pointer: fine)').matches ? 'fine' : 'coarse',
      focus: document.hasFocus(),
      visible: !document.hidden,
      director: d && { phase: d.phase, shot: d.shot, landsIn: fixed(d.landsIn), src: d.src, slice: d.slice },
      camera: {
        x: fixed(r.cam.x),
        y: fixed(r.cam.y),
        zoom: fixed(r.zoom),
        forward: fixed(r.forward),
        viewW: fixed(r.viewW),
        viewH: fixed(r.viewH),
      },
      slices: r.slices.map((sl) => ({
        current: sl === r.current,
        age: fixed(sl.clock.age),
        grows: sl.grows,
        opacity: fixed(sl.view.opacity),
        scale: fixed(sl.view.scale),
        metrics: Object.fromEntries([...sl.metrics].map(([k, v]) => [k, fixed(v)])),
      })),
      climate: c && {
        day: fixed(c.day),
        year: fixed(c.year),
        season: fixed(c.season),
        night: fixed(c.night),
        rain: fixed(c.rain),
        snow: fixed(c.snow),
        fog: fixed(c.fog),
        cloud: fixed(c.cloud),
        wet: fixed(c.wet),
        soak: fixed(c.soak),
        pack: fixed(c.pack),
        sun: fixed(c.sun.strength),
        slant: fixed(c.sun.slant),
        breeze: fixed(c.wind.breeze),
        gust: fixed(c.wind.gust),
        snows: c.weather.snows,
      },
      debug: {
        hidden: [...r.debug.hidden],
        wire: r.wire,
        wind: r.debug.wind,
        pinned: r.debug.climate !== null,
        rates: r.debug.rates !== null,
      },
      fps: Math.round(this.fps),
      frames: this.frames.map(([a, b, c]) => [fixed(a), fixed(b), fixed(c)]),
      errors: [...this.errors],
    };
  }

  /** the region (or the whole frame) with each layer left out in turn, the frame, the marked frame: to the dev server */
  private async save(): Promise<void> {
    const o = this.open;
    if (!o) return;
    o.saving = true;
    o.status.textContent = t('captureSaving');
    const r = this.host.r;
    const box: Box = o.region ?? [0, 0, o.frame.width, o.frame.height];
    // every picture drawn in this task, before the page shows a frame: the screen keeps the frozen one
    const hidden = r.debug.hidden;
    const layers = ['canopy', ...r.layerIds()].filter((id) => !hidden.has(id));
    // the layers that draw in the box: left out, it changes; a picture each of those only
    const without: [string, ImageData][] = [];
    for (const id of layers) {
      hidden.add(id);
      const img = r.still();
      hidden.delete(id);
      if (img && changes(o.frame, img, box)) without.push([id, img]);
    }
    r.still();
    try {
      // the whole frame at full size, lossless, once (frame.png); what shows it all again (marked.jpg, and region.png
      // and the layer shots without a region) at most OVERVIEW wide; the layer shots and the marked frame as JPEG: the
      // film's grain is noise PNG can't pack (a frame of a 2× screen is some 8 MB)
      const k = Math.min(1, OVERVIEW / o.frame.width);
      const at = o.region ? 1 : k;
      const images: Record<string, string> = {
        'frame.png': await picture(o.frame),
        'marked.jpg': await picture(o.frame, { k, mark: o.region, jpeg: true }),
        'region.png': await picture(o.frame, { box, k: at }),
      };
      for (const [id, img] of without) images[`without-${id}.jpg`] = await picture(img, { box, k: at, jpeg: true });
      const notes = { ...o.notes, note: o.note.value.trim(), region: o.region, layers, drawn: without.map(([id]) => id) };
      const file: CaptureFile = { v: 1, notes, state: o.state };
      const res = await fetch('/__capture', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: CAPTURE_KEY, name: nameOf(o.notes.when, file.notes.note), file, images }),
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      const { dir } = (await res.json()) as { dir: string };
      console.info(`capture: ${dir}`);
      o.status.textContent = t('captureSaved', { dir });
      setTimeout(() => this.close(true), SAVED_FOR);
    } catch (e) {
      o.saving = false;
      o.status.textContent = t('captureFailed', { err: e instanceof Error ? e.message : String(e) });
    }
  }

  /** the overlay gone; `thaw`: the forest goes on */
  close(thaw = false): void {
    const o = this.open;
    if (!o) return;
    this.open = null;
    o.layer.remove();
    if (thaw) this.host.freeze(false);
  }

  /** scripts/capture.ts: a capture's state (frame.png's chunk, CaptureFile.state) set up in place of the forest shown,
   * frozen; what differs from the capture */
  async restore(state: unknown): Promise<string[]> {
    this.close();
    return restore(this.host, decode<Snapshot>(state));
  }

  /** scripts/capture.ts: frames of `dt` seconds on from where it stands, still frozen (no sound: the same every time) */
  step(frames: number, dt: number): void {
    for (let i = 0; i < frames; i++) this.host.step(dt);
  }

  /** scripts/capture.ts: the frame as it stands (drawn again, nothing moving), the region of it, as PNGs in base64 */
  async shoot(region: Box | null): Promise<{ frame: string; region: string | null }> {
    const img = this.host.r.still();
    if (!img) throw new Error('capture: nothing drawn yet');
    return { frame: await picture(img), region: region && (await picture(img, { box: region })) };
  }
}

/** whether `b` differs from `a` within `box` */
function changes(a: ImageData, b: ImageData, [x0, y0, w, h]: Box): boolean {
  if (a.width !== b.width || a.height !== b.height) return true;
  const p = new Uint32Array(a.data.buffer);
  const q = new Uint32Array(b.data.buffer);
  for (let y = y0; y < y0 + h; y++) for (let i = y * a.width + x0, end = i + w; i < end; i++) if (p[i] !== q[i]) return true;
  return false;
}

/** `img` (or its `box`) scaled by `k`, as PNG (or `jpeg`: a picture to look at, not to compare), in base64; `mark`:
 * a box drawn on it */
async function picture(img: ImageData, o: { box?: Box; k?: number; mark?: Box | null; jpeg?: boolean } = {}): Promise<string> {
  const { k = 1, mark } = o;
  const [x, y, w, h] = o.box ?? [0, 0, img.width, img.height];
  let c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(img, -x, -y);
  if (k !== 1) {
    const small = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const g = small.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, small.width, small.height);
    c = small;
  }
  if (mark) {
    const g = c.getContext('2d')!;
    g.strokeStyle = '#ff00ff';
    g.lineWidth = 2;
    g.strokeRect((mark[0] - x) * k, (mark[1] - y) * k, mark[2] * k, mark[3] * k);
  }
  const blob = await c.convertToBlob(o.jpeg ? { type: 'image/jpeg', quality: 0.9 } : { type: 'image/png' });
  return toBase64(new Uint8Array(await blob.arrayBuffer()));
}

/** the capture's folder: when (local time), and the note's first words */
function nameOf(when: string, note: string): string {
  const d = new Date(when);
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const words = note
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter(Boolean)
    .slice(0, 6)
    .join('-');
  return words ? `${stamp}-${words}` : stamp;
}
