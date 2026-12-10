// MYCELIUM_ play mode: reads the ground from the text, draws it on its own WebGL canvas (the shared #stage already
// has a 2D context), and lets the camera be dragged around the forest floor and zoomed with the wheel. The director moves the
// forest on to its next slice once the mycelium has filled it, and to an edited text's forest, through the fog; this
// reads those slices for it (in a worker: grounds.ts) and fetches their trunks.
import type { AudioEngine } from '../../engine/audio';
import type { ModePlayer, PlayerHost } from '../types';
import { $ } from '../../ui/dom';
import { VERSION_LABEL } from '../../version';
import { FramePace } from '../../ui/pace';
import { fetchAssets, fetchTrunks } from './assets';
import type { Assets, Trunk } from './assets';
import { JOURNEY_SEASON } from './climate';
import { Director, JOURNEY_ZOOM } from './director';
import { heightAt, WORLD } from './ground';
import type { Ground } from './ground';
import { Grounds } from './grounds';
import { ForestRenderer } from './render';
import { BEAD_RUN, GROW_AHEAD, GROW_PULL, GROW_PUSH } from './layer';
import type { Slice } from './slice';
import { MUSHROOMS, partOf, trunksOf } from './world';
import type { Stand } from './world';
import { lifeStarts } from './undergrowth';
import { t } from './messages';
import { stage3d } from './theme.css';
import type { DebugMenu } from './debug';
import type { Capture } from './capture/capture';
import { ForestSound } from './sound/sound';
import { readWords } from './lexicon';

/** view units per metre (3.75 per cm, ASSETS.md) */
const PER_M = 375;
/** how fast a flung camera slows down: its speed keeps this share per second */
const GLIDE = 0.04;
/** how much a wheel's pixel zooms (the zoom's logarithm): a mouse wheel's notch (about 100) some 18 %; a trackpad
 * pinch's (ctrl held) comes in small steps */
const WHEEL_ZOOM = 0.002;
const PINCH_ZOOM = 0.01;
/** the mushrooms the sound hears: coming up within this many seconds either way of now, this far (view units) past
 * the view's sides */
const BLOOM_SPAN = [-3, 3.5] as const;
const BLOOM_MARGIN = 80;

export class ForestPlayer implements ModePlayer {
  wrap = $('stageWrap');
  hud = $('hud');
  logEl = $('log');
  boot = $('boot');
  canvas: HTMLCanvasElement;
  r: ForestRenderer;
  src: string | undefined;
  running = false;
  /** true from start() until stop(): this player owns the shared stage */
  active = false;
  private uploaded: Assets | null = null;
  private fitW = 0;
  private fitH = 0;
  private raf = 0;
  /** each frame's dt on the display's rhythm (Firefox's and Safari's timestamps jitter a ms: a pan shimmered) */
  readonly pace = new FramePace();
  private run = 0;
  /** reads the grounds off the main thread */
  private grounds = new Grounds();
  /** moves the forest on (director.ts): one per start */
  private director: Director<Slice> | null = null;
  /** the fingers (or the mouse) on the stage, where their centre and spread were last, and the camera's speed in CSS px/s */
  private touches = new Map<number, { x: number; y: number }>();
  private gesture: { x: number; y: number; spread: number; t: number } | null = null;
  private vx = 0;
  private vy = 0;
  /** dev builds: the debug menu and the capture (capture/), once loaded */
  private debug: DebugMenu | null = null;
  capture: Capture | null = null;
  /** dev builds: held still by the capture (nothing moves, no input), and the stage held at a size of its own (a
   * capture restored at the size it was taken at) */
  private frozen = false;
  private pinned: { w: number; h: number } | null = null;
  /** the piano and the wind (sound/) */
  private sound: ForestSound;
  /** whether the text playing names Christmas (read once per text: the sound's carols) */
  private christmas = { src: '', named: false };
  /** the mushrooms coming up in view (blooms()) and a mushroom's lives starting in the window, filled every frame */
  private bloomed: { id: string; in: number }[] = [];
  private starts: { n: number; t: number; x: number }[] = [];

  constructor(audio: AudioEngine, _host: PlayerHost) {
    this.sound = new ForestSound(audio);
    this.canvas = document.createElement('canvas');
    this.canvas.className = stage3d;
    $('stage').after(this.canvas);
    this.r = new ForestRenderer(this.canvas);
    new ResizeObserver(() => {
      if (this.active) this.fit();
    }).observe(this.wrap); // the stage is shared: only the active player sizes it
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    for (const ev of ['pointerup', 'pointercancel'] as const) this.canvas.addEventListener(ev, (e) => this.up(e));
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // on a journey the camera is the director's
        if (this.director?.travelling || this.frozen) return;
        // from now on the camera is the hand's, not the story's (until the next slice)
        this.director?.hand();
        const k = e.deltaMode === 1 ? 16 : 1; // lines → pixels
        // the wheel zooms about the pointer; a trackpad pinch arrives as a wheel with ctrl
        // held, in smaller steps; a sideways scroll still pans
        this.r.zoomAt(Math.exp(-e.deltaY * k * (e.ctrlKey ? PINCH_ZOOM : WHEEL_ZOOM)), e.offsetX, e.offsetY);
        if (e.deltaX) this.r.pan(-e.deltaX * k, 0);
        this.vx = this.vy = 0;
      },
      { passive: false },
    );
    this.loop = this.loop.bind(this);
    if (import.meta.env.DEV) void this.debugTools();
  }

  /** dev builds: the debug menu (debug.ts, loaded only here, so production never fetches it) behind a corner button;
   * the Space key moves the forest on now (the director's journey, to look at it), unless it is typed into the editor */
  private async debugTools(): Promise<void> {
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || !this.running || this.frozen || (e.target as HTMLElement | null)?.closest?.('textarea, input')) return;
      e.preventDefault();
      this.director?.moveOn();
    });
    const { DebugMenu } = await import('./debug');
    this.debug = new DebugMenu({ r: this.r, wrap: this.wrap, director: () => this.director });
    this.debug.show(this.running);
    const { Capture } = await import('./capture/capture');
    // what the capture needs of the player: to hold it still, save it, and set it up again
    this.capture = new Capture({
      r: this.r,
      wrap: this.wrap,
      canvas: this.canvas,
      grounds: this.grounds,
      running: () => this.running,
      frozen: () => this.frozen,
      src: () => this.src ?? '',
      setSrc: (src) => (this.src = src),
      fling: () => [this.vx, this.vy],
      setFling: ([vx, vy]) => ([this.vx, this.vy] = [vx, vy]),
      director: () => this.director,
      direct: (src) => (this.director = new Director<Slice>(this.r, (s, n, stand) => this.load(s, n, stand), src, this.r.gentle)),
      freeze: (on) => this.freeze(on),
      step: (dt) => this.step(dt),
      pin: (size) => {
        this.pinned = size;
        this.fit();
      },
    });
  }

  /** dev builds (the capture): nothing moves while frozen, the sound stops; thawed, it goes on from there */
  private freeze(on: boolean): void {
    if (on === this.frozen) return;
    this.frozen = on;
    cancelAnimationFrame(this.raf);
    this.touches.clear();
    this.gesture = null;
    if (on) this.sound.stop();
    else if (this.running) {
      this.sound.start();
      this.pace.reset();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  fit(): void {
    // layout size, not getBoundingClientRect: transition animations transform the app
    const w = this.pinned?.w ?? this.wrap.clientWidth;
    const h = this.pinned?.h ?? this.wrap.clientHeight;
    if (w < 2 || h < 2) return;
    this.fitW = w;
    this.fitH = h;
    this.r.resize(w, h);
  }

  async start(src: string): Promise<void> {
    this.stop(true);
    const run = ++this.run;
    this.active = true;
    this.src = src;
    this.canvas.classList.add('on');
    this.debug?.show(true);
    this.fit();
    this.logEl.textContent = ''; // another mode's notes
    this.hud.textContent = '';
    const boot = this.boot;
    boot.classList.add('on');
    boot.textContent = `mycelium ${VERSION_LABEL}\n`;
    if (!this.r.ok) {
      boot.textContent += t('noGl');
      return;
    }
    const line = document.createTextNode('');
    boot.append(line);
    // the scene's pictures and this forest's trunks, one byte count for both; the ground is read and the shaders
    // compile meanwhile
    const ground = this.grounds.read(src);
    const bytes = [0, 0, 0, 0];
    const progress = (k: number) => (n: number, total: number) => {
      bytes[k] = n;
      bytes[k + 2] = total;
      line.textContent = t('bootLoad', { pct: Math.floor((100 * (bytes[0]! + bytes[1]!)) / Math.max(1, bytes[2]! + bytes[3]!)) });
    };
    const forest = async (): Promise<[Ground, Map<number, Trunk>]> => {
      const g = await ground;
      return [g, await fetchTrunks(trunksOf(g), progress(1))];
    };
    let assets: Assets;
    let g: Ground;
    let trunks: Map<number, Trunk>;
    try {
      [assets, [g, trunks]] = await Promise.all([fetchAssets(progress(0)), forest(), this.r.ready]);
    } catch (e) {
      if (run === this.run) line.textContent = t('bootFailed', { err: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (run !== this.run) return; // stopped or restarted meanwhile
    if (this.uploaded !== assets) {
      this.r.upload(assets);
      this.uploaded = assets;
    }
    this.r.addTrunks(trunks);
    this.r.setGround(g);
    this.director = new Director<Slice>(this.r, (s, n, stand) => this.load(s, n, stand), src, this.r.gentle);
    // at the zoom a journey lands at, so the first forest opens as every next one does (the renderer outlives a run:
    // a second one started at the zoom the last forest ended on)
    this.r.zoom = JOURNEY_ZOOM;
    this.r.home();
    this.vx = this.vy = 0;
    // every program drawn once in every weather, then the forest's first frame over it: the GPU's pipelines are built
    // behind the boot text, not when rain first falls
    this.r.warm();
    this.r.frame(0);
    line.textContent = t('bootLoad', { pct: 100 }) + '\n';
    boot.append(t('bootGround', { m: ((WORLD.x1 - WORLD.x0) / PER_M).toFixed(1), cm: Math.round(g.bands[0] / 3.75) }));
    await new Promise((res) => setTimeout(res, 420));
    if (run !== this.run) return;
    boot.classList.remove('on');
    this.running = true;
    this.sound.start();
    this.pace.reset();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.loop);
  }

  stop(_silent = false): void {
    this.run++;
    this.running = false;
    this.frozen = false;
    this.active = false;
    this.capture?.close();
    this.sound.stop();
    this.touches.clear();
    this.gesture = null;
    cancelAnimationFrame(this.raf);
    this.canvas.classList.remove('on', 'drag');
    this.debug?.show(false);
    this.boot.classList.remove('on');
  }

  restart(): void {
    if (this.src !== undefined) void this.start(this.src);
  }

  hotSwap(src: string): void {
    if (!this.running || src === this.src) return;
    this.src = src;
    // the edited text's forest comes through the fog (the director: the newest edit wins once the typing pauses; a
    // failed download brings the forest shown back, the next edit tries again)
    this.director?.edit(src);
  }

  /** slice `slice` of text `src`, for the director: its ground (a later slice of the same text in the climate going
   * on, standing on the far woods' front row; an edited text's first in its own), shown once its trunks are here */
  private async load(src: string, slice: number, stand: Stand | null): Promise<Ground> {
    // a later slice in the season it arrives in, half a season on (the director moves the year there on the journey)
    const g = await this.grounds.read(src, { slice, ongoing: slice > 0 ? this.r.ongoing(JOURNEY_SEASON) : null, stand });
    this.r.addTrunks(await fetchTrunks(trunksOf(g)));
    return g;
  }

  /** centre and spread (mean distance from the centre) of the fingers down */
  private centre(t: number): { x: number; y: number; spread: number; t: number } {
    let x = 0;
    let y = 0;
    for (const p of this.touches.values()) {
      x += p.x;
      y += p.y;
    }
    const n = Math.max(1, this.touches.size);
    x /= n;
    y /= n;
    let spread = 0;
    for (const p of this.touches.values()) spread += Math.hypot(p.x - x, p.y - y) / n;
    return { x, y, spread, t };
  }

  private down(e: PointerEvent): void {
    if (!this.running || this.frozen) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.classList.add('drag');
    this.touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.gesture = this.centre(e.timeStamp); // a finger more: measure from here, so nothing jumps
    this.vx = this.vy = 0;
  }

  /** one finger pans, two or more pan with their centre and zoom with their spread */
  private move(e: PointerEvent): void {
    const g = this.gesture;
    if (!g || !this.touches.has(e.pointerId)) return;
    this.touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const c = this.centre(e.timeStamp);
    // on a journey the camera is the director's: the fingers are followed, so nothing jumps after it
    if (this.director?.travelling) {
      this.gesture = c;
      this.vx = this.vy = 0;
      return;
    }
    const dx = c.x - g.x;
    const dy = c.y - g.y;
    // a drag that moves, not a tap: the camera is the hand's now, not the story's (until the next slice)
    if (dx || dy || c.spread !== g.spread) this.director?.hand();
    this.r.pan(dx, dy);
    if (this.touches.size > 1 && g.spread > 0 && c.spread > 0) this.r.zoomAt(c.spread / g.spread, c.x, c.y);
    else {
      // the fling speed: smoothed over the last moves
      const dt = Math.max(1, c.t - g.t) / 1000;
      this.vx += (dx / dt - this.vx) * 0.5;
      this.vy += (dy / dt - this.vy) * 0.5;
    }
    this.gesture = c;
  }

  private up(e: PointerEvent): void {
    const g = this.gesture;
    if (!g || !this.touches.delete(e.pointerId)) return;
    if (this.touches.size) {
      this.gesture = this.centre(e.timeStamp);
      this.vx = this.vy = 0; // the end of a pinch doesn't fling
      return;
    }
    this.gesture = null;
    this.canvas.classList.remove('drag');
    // held still before letting go: no fling
    if (e.timeStamp - g.t > 80 || this.r.gentle) this.vx = this.vy = 0;
  }

  /** the sound hears what the forest is now: its climate, the director's story, where the camera is */
  private listen(dt: number): void {
    const climate = this.r.climateNow();
    const g = this.r.current?.ground;
    const d = this.director;
    if (!climate || !g || !d) return;
    const cam = this.r.cam;
    if (this.christmas.src !== d.src) this.christmas = { src: d.src, named: readWords(d.src).has('christmas') };
    this.sound.frame(
      {
        climate,
        phase: d.phase,
        shot: d.shot,
        blooms: this.blooms(),
        cam,
        viewW: this.r.viewW,
        floorY: heightAt(g, cam.x),
        christmas: this.christmas.named,
      },
      d.src,
      d.slice,
      d.landsIn,
    );
    // and the forest sees what it hears: the mycelium's beads swell with the piano's notes and run at its pace (eased
    // over a couple of seconds: a new piece's tempo doesn't jerk them)
    const piano = this.r.piano;
    this.sound.light(piano);
    piano.rate += ((this.sound.beadRate() ?? BEAD_RUN) - piano.rate) * Math.min(1, dt / 2);
    // and the net grows on with it: faster on a note, slower between, around the music's mean (over a couple of
    // seconds), pulled back toward its clock; never backwards, never further than GROW_AHEAD from it
    piano.mean += (piano.beat - piano.mean) * Math.min(1, dt / 2);
    const speed = Math.max(0.3, 1 + GROW_PUSH * (piano.beat - piano.mean) - GROW_PULL * piano.ahead);
    piano.ahead = Math.max(-GROW_AHEAD, Math.min(GROW_AHEAD, piano.ahead + (speed - 1) * dt));
  }

  /** the mushrooms coming up in view around now (none with reduced motion: they stand grown), for the sound */
  private blooms(): { id: string; in: number }[] {
    // filled again each frame, never made anew: the sound reads it within the frame; only a life coming up in the
    // window makes anything (its start, its id)
    const out = this.bloomed;
    out.length = 0;
    const cur = this.r.current;
    if (!cur || this.r.gentle) return out;
    const age = cur.clock.age;
    const half = this.r.viewW / 2 + BLOOM_MARGIN;
    const shrooms = partOf(cur.ground, MUSHROOMS);
    for (let i = 0; i < shrooms.length; i++)
      for (const s of lifeStarts(shrooms[i]!, age + BLOOM_SPAN[0], age + BLOOM_SPAN[1], this.starts))
        if (Math.abs(s.x - this.r.cam.x) < half) out.push({ id: `${i}:${s.n}`, in: s.t - age });
    return out;
  }

  private loop(now: number): void {
    if (!this.running || this.frozen) return;
    const t0 = performance.now();
    if ((this.pinned?.w ?? this.wrap.clientWidth) !== this.fitW || (this.pinned?.h ?? this.wrap.clientHeight) !== this.fitH) this.fit();
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, this.pace.step(now) / 1000);
    this.step(dt);
    this.listen(dt);
    this.debug?.tick(dt);
    this.capture?.tick(now, dt, performance.now() - t0);
  }

  /** a frame of `dt` seconds: the fling, the director, the picture (the loop's, and a restored capture's steps) */
  private step(dt: number): void {
    if (this.director?.travelling) this.vx = this.vy = 0;
    if (!this.gesture && (this.vx || this.vy)) {
      this.r.pan(this.vx * dt, this.vy * dt);
      const k = Math.pow(GLIDE, dt);
      this.vx *= k;
      this.vy *= k;
      if (Math.hypot(this.vx, this.vy) < 4) this.vx = this.vy = 0;
    }
    this.director?.frame(dt);
    this.r.frame(dt);
  }
}
