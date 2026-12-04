// The mushroom lab's page: today's flipbook next to the rig for one kind, a row of all of them, the rig's parameters
// per kind, saved to scripts/mushroom/rig.json through the lab server (../lab.ts).
import page0 from '../../../src/modes/mycelium/assets/atlas-mushrooms-0.webp?url';
import page1 from '../../../src/modes/mycelium/assets/atlas-mushrooms-1.webp?url';
import { DECAY, GROW, SHROOMS, lifeAt } from '../../../src/modes/mycelium/undergrowth';
import type { GrowthFrame, Shroom } from '../../../src/modes/mycelium/undergrowth';
import { autoCut, profile } from './cut';
import type { Profile } from './cut';
import { Painter } from './paint';
import type { Item, View } from './paint';
import {
  ATLAS,
  KINDS,
  MISFITS,
  CAVEATS,
  ROT,
  VERT,
  atOf,
  capAt,
  cellOf,
  defaults,
  ease,
  exported,
  flipbook,
  growOf,
  lifeOf,
  pose,
  resolve,
} from './rig';
import type { At, Ease, Kind, Params, Rig, Strip } from './rig';

/** the game's camera: VIEW_H (render.ts) view units tall at zoom 1, here on a view this many CSS pixels tall (a phone
 * held upright, about) */
const VIEW_H = 720;
const SCREEN = 800;
/** where the floor is in a view, from its top */
const FLOOR_AT = 0.8;

// ---- the pictures and their silhouettes ----

// the two mushroom pages stacked into one picture (rig.ts cellOf: where a frame is in it)
const stacked = new OffscreenCanvas(ATLAS.w, ATLAS.h);
{
  const g = stacked.getContext('2d')!;
  let y = 0;
  for (const url of [page0, page1]) {
    const page = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none' });
    g.drawImage(page, 0, y);
    y += page.height;
  }
}
const blob = await stacked.convertToBlob({ type: 'image/png' });
const atlasGL = await createImageBitmap(blob, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
const atlas2D = await createImageBitmap(blob);
const alpha = (() => {
  const c = new OffscreenCanvas(ATLAS.w, ATLAS.h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(atlas2D, 0, 0);
  const d = g.getImageData(0, 0, ATLAS.w, ATLAS.h).data;
  const a = new Uint8Array(ATLAS.w * ATLAS.h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]!;
  return a;
})();
const profiles = new Map<GrowthFrame, Profile>();
const profileOf = (f: GrowthFrame) => {
  let p = profiles.get(f);
  if (!p) profiles.set(f, (p = profile(alpha, ATLAS.w, cellOf(f))));
  return p;
};

// ---- the state: per kind its parameters (rig.json over the defaults), the lab's own settings ----

interface Lab {
  kind: Kind;
  zoom: number;
  speed: number;
  loop: 'life' | 'grow' | 'off';
  hold: number;
  cover: number;
  outline: boolean;
  stagger: boolean;
}
const lab: Lab = { kind: 'amanita', zoom: 2.6, speed: 1, loop: 'life', hold: 2, cover: 12, outline: false, stagger: false };
const params: Record<Kind, Params> = {};
const rigs: Record<Kind, Rig> = {};

type Saved = { lab?: Partial<Lab>; species?: Record<Kind, Partial<Params>> };
const saved = (await (await fetch('/__mushroom/rig')).json()) as Saved;
Object.assign(lab, saved.lab ?? {});
for (const k of KINDS) {
  const d = defaults(k);
  const s = saved.species?.[k] ?? {};
  params[k] = {
    mode: s.mode ?? d.mode,
    pace: s.pace ?? d.pace,
    cutBy: s.cutBy ?? d.cutBy,
    caps: s.caps ? s.caps.map(({ frame, at, cut }) => ({ frame, at, cut })) : d.caps,
    stem: { ...d.stem, ...s.stem },
    height: { ...d.height, ...s.height },
    cap: { ...d.cap, ...s.cap },
    lean: s.lean ?? d.lean,
    sway: s.sway ?? d.sway,
    decay: { ...d.decay, ...s.decay },
  };
  rigs[k] = resolve(k, params[k], profileOf);
}

function document_(): object {
  const species: Record<Kind, object> = {};
  for (const k of KINDS) species[k] = exported(rigs[k]!);
  return {
    about:
      'MYCELIUM_ mushroom rig (scripts/mushroom/lab.ts): per kind the cap frames (cut above their stems), the stem cut from the grown frame, and the curves over the growth t (0 … 1 of GROW). pieces: the page its frames are on (atlas), rects in texels of that page, anchors within them, sizes in view units at scale 1.',
    grow: GROW,
    decay: DECAY,
    lab,
    species,
  };
}

/** the document as text, its numbers to a thousandth (texels and view units: no float noise in the file) */
const json = (space?: number) =>
  JSON.stringify(document_(), (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), space);

let timer: ReturnType<typeof setTimeout> | undefined;
/** saves soon (dragging a slider saves once it pauses) */
function save(now = false): void {
  clearTimeout(timer);
  const el = document.getElementById('saved')!;
  el.textContent = 'saving…';
  const go = async () => {
    await fetch('/__mushroom/rig', { method: 'POST', body: json() });
    el.textContent = 'saved ' + new Date().toLocaleTimeString();
  };
  if (now) void go();
  else timer = setTimeout(go, 400);
}

/** the kind's parameters changed: resolve it again, redraw its panels, save */
function changed(rebuild = false): void {
  rigs[lab.kind] = resolve(lab.kind, params[lab.kind]!, profileOf);
  if (rebuild) kindPanel();
  else keysPanel();
  drawFrames();
  showJson();
  save();
}

// ---- small controls ----

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

function slider(name: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number, digits = 2) {
  const l = h('label', name);
  const i = h('input');
  i.type = 'range';
  i.min = String(min);
  i.max = String(max);
  i.step = String(step);
  i.value = String(get());
  const o = h('output', get().toFixed(digits));
  i.oninput = () => {
    set(Number(i.value));
    o.textContent = Number(i.value).toFixed(digits);
  };
  l.append(i, o);
  return Object.assign(l, { input: i, output: o });
}

function choice<T extends string>(name: string, options: readonly T[], get: () => T, set: (v: T) => void) {
  const l = h('label', name);
  const s = h('select');
  for (const o of options) s.append(Object.assign(h('option', o), { value: o }));
  s.value = get();
  s.onchange = () => set(s.value as T);
  l.append(s);
  return l;
}

function check(name: string, get: () => boolean, set: (v: boolean) => void) {
  const l = h('label');
  const i = h('input');
  i.type = 'checkbox';
  i.checked = get();
  i.onchange = () => set(i.checked);
  l.append(i, name);
  return Object.assign(l, { input: i });
}

// ---- the clock ----

let time = 0;
let playing = true;
const lifeEnd = () => GROW + lab.hold + DECAY + 1;
const end = () => (lab.loop === 'grow' ? GROW + 1.5 : lifeEnd());

const clockEl = document.getElementById('clock')!;
const playBtn = h('button', 'pause');
playBtn.onclick = () => {
  playing = !playing;
  if (playing && time >= end()) time = 0;
  playBtn.textContent = playing ? 'pause' : 'play';
};
const restart = h('button', 'from 0');
restart.onclick = () => (time = 0);
const scrub = slider(
  '',
  () => time,
  (v) => ((time = v), (playing = false), (playBtn.textContent = 'play')),
  0,
  lifeEnd(),
  0.01,
);
scrub.input.id = 'time';
const phaseOut = h('output');
phaseOut.style.minWidth = '15em';
const settings = () => save();
clockEl.append(
  playBtn,
  restart,
  scrub,
  phaseOut,
  slider(
    'speed',
    () => lab.speed,
    (v) => ((lab.speed = v), settings()),
    0.05,
    2,
    0.05,
  ),
  choice(
    'loop',
    ['life', 'grow', 'off'] as const,
    () => lab.loop,
    (v) => ((lab.loop = v), settings()),
  ),
  slider(
    'hold s',
    () => lab.hold,
    (v) => ((lab.hold = v), (scrub.input.max = String(lifeEnd())), settings()),
    0,
    10,
    0.5,
    1,
  ),
  slider(
    'zoom',
    () => lab.zoom,
    (v) => ((lab.zoom = v), settings()),
    0.5,
    4,
    0.05,
  ),
  slider(
    'moss over feet',
    () => lab.cover,
    (v) => ((lab.cover = v), settings()),
    -20,
    30,
    1,
    0,
  ),
  Object.assign(
    check(
      'outlines',
      () => lab.outline,
      (v) => ((lab.outline = v), settings()),
    ),
    { id: 'outlineBox' },
  ),
  check(
    'stagger the row',
    () => lab.stagger,
    (v) => ((lab.stagger = v), settings()),
  ),
);

// ---- the kinds ----

const kindsEl = document.getElementById('kinds')!;
function kindButtons(): void {
  kindsEl.replaceChildren();
  for (const k of KINDS) {
    const b = h('button', k, params[k]!.mode === 'flipbook' ? 'flip' : '');
    b.title = params[k]!.mode === 'flipbook' ? 'on the flipbook: ' + (MISFITS[k] ?? 'picked by hand') : 'rig';
    b.classList.toggle('on', k === lab.kind);
    b.onclick = () => pick(k);
    kindsEl.append(b);
  }
}

function pick(k: Kind): void {
  lab.kind = k;
  kindButtons();
  kindPanel();
  drawFrames();
  showJson();
  save();
}

// ---- the kind's panel: frames, keys, parameters ----

const framesCanvas = document.getElementById('frames') as HTMLCanvasElement;
/** where each frame was drawn on the frames canvas (CSS pixels), for clicks */
let frameBoxes: { f: GrowthFrame; x: number; w: number }[] = [];

function drawFrames(): void {
  const c = framesCanvas;
  const k = lab.kind;
  const p = params[k]!;
  const r = rigs[k]!;
  const life = lifeOf(k);
  const grow = growOf(k);
  const cell = cellOf(life[0]!);
  // as large as the row allows, at most 240 pixels tall; the canvas as tall as the frames and their labels
  const z = Math.min(240 / cell.h, (c.clientWidth - 4) / (life.length * cell.w * 1.04));
  c.style.height = Math.ceil(cell.h * z + 26) + 'px';
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = Math.round(c.clientWidth * dpr);
  c.height = Math.round(c.clientHeight * dpr);
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0f0f0c';
  g.fillRect(0, 0, c.clientWidth, c.clientHeight);
  const W = cell.w * z;
  const gap = (c.clientWidth - life.length * W) / life.length;
  frameBoxes = [];
  life.forEach((f, i) => {
    const fc = cellOf(f);
    const x = i * (W + gap) + gap / 2;
    frameBoxes.push({ f, x, w: W });
    const isKey = p.caps.some((ck) => ck.frame === f);
    const isStem = p.stem.frame === f;
    g.fillStyle = isKey ? '#26281c' : '#161612';
    g.fillRect(x, 2, W, fc.h * z);
    g.imageSmoothingQuality = 'high';
    g.drawImage(atlas2D, fc.x, fc.y, fc.w, fc.h, x, 2, W, fc.h * z);
    const line = (row: number, color: string, dash: number[]) => {
      g.strokeStyle = color;
      g.setLineDash(dash);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, 2 + row * z);
      g.lineTo(x + W, 2 + row * z);
      g.stroke();
    };
    line(autoCut(profileOf(f), p.cutBy).cut, 'rgba(255,255,255,0.45)', [2, 3]);
    const piece = r.caps.find((cp) => cp.frame === f);
    if (piece) {
      line(piece.cut, '#ff4dff', []);
      g.strokeStyle = '#ff4dff';
      g.setLineDash([]);
      g.lineWidth = 1;
      const [rx, ry, rw, rh] = piece.rect;
      g.strokeRect(x + (rx - fc.x) * z, 2 + (ry - fc.y) * z, rw * z, rh * z);
    }
    if (isStem) line(r.stem.cut, '#f0a040', []);
    g.setLineDash([]);
    g.fillStyle = isKey ? '#ff4dff' : isStem ? '#f0a040' : '#9a9380';
    g.font = '11px system-ui';
    const n = f.slice(-2);
    const tags = [n, grow.includes(f) ? '' : 'decay', isKey ? 'cap' : '', isStem ? 'stem' : ''].filter(Boolean).join(' ');
    g.fillText(tags, x + 2, c.clientHeight - 8);
  });
}

framesCanvas.onclick = (e) => {
  const x = e.offsetX;
  const box = frameBoxes.find((b) => x >= b.x && x < b.x + b.w);
  if (!box) return;
  const k = lab.kind;
  const p = params[k]!;
  if (e.shiftKey) {
    p.stem.frame = box.f;
    p.stem.cut = null;
  } else {
    if (!growOf(k).includes(box.f)) return;
    const i = p.caps.findIndex((c) => c.frame === box.f);
    if (i >= 0) p.caps.splice(i, 1);
    else {
      p.caps.push({ frame: box.f, at: atOf(k, box.f), cut: null });
      p.caps.sort((a, b) => a.at - b.at);
    }
  }
  changed();
};

const keysEl = document.getElementById('keys')!;
function keysPanel(): void {
  keysEl.replaceChildren();
  const p = params[lab.kind]!;
  const r = rigs[lab.kind]!;
  for (const ck of p.caps) {
    const piece = r.caps.find((c) => c.frame === ck.frame)!;
    const cell = cellOf(ck.frame);
    const cut = slider(
      'cut',
      () => piece.cut,
      (v) => ((ck.cut = v), (auto.input.checked = false), changed()),
      0,
      cell.h,
      1,
      0,
    );
    const auto = check(
      'auto',
      () => ck.cut === null,
      (v) => ((ck.cut = v ? null : piece.cut), changed()),
    );
    keysEl.append(
      h('span', `cap ${ck.frame.slice(5)}${piece.button ? ' (button: whole)' : ''}`),
      slider(
        'at t',
        () => ck.at,
        (v) => ((ck.at = v), changed()),
        0,
        1,
        0.01,
      ),
      cut,
      auto,
    );
  }
  const st = p.stem;
  const cell = cellOf(st.frame);
  const cut = slider(
    'cut',
    () => r.stem.cut,
    (v) => ((st.cut = v), (auto.input.checked = false), changed()),
    0,
    cell.h,
    1,
    0,
  );
  const auto = check(
    'auto',
    () => st.cut === null,
    (v) => ((st.cut = v ? null : r.stem.cut), changed()),
  );
  keysEl.append(h('span', `stem ${st.frame.slice(5)}`), h('span', `${r.stem.length.toFixed(0)} units long`), cut, auto);
}

const paramsEl = document.getElementById('params')!;
function kindPanel(): void {
  const k = lab.kind;
  const p = params[k]!;
  document.getElementById('kindTitle')!.textContent = `${k}${p.mode === 'flipbook' ? ' (flipbook)' : ''}`;
  const note = document.getElementById('kindNote')!;
  note.textContent = MISFITS[k]
    ? `The cut doesn't fit: ${MISFITS[k]}.`
    : `The cut fits: a cap over a stem${CAVEATS[k] ? `; ${CAVEATS[k]}` : ''}.`;
  note.className = MISFITS[k] ? 'note misfit' : 'note';
  keysPanel();
  const c = () => changed();
  const eases = ['linear', 'smooth', 'in', 'out'] as const;
  const group = (t: string) => h('div', t, 'group');
  paramsEl.replaceChildren(
    group('kind'),
    choice(
      'mode',
      ['rig', 'flipbook'] as const,
      () => p.mode,
      (v) => ((p.mode = v), kindButtons(), changed(true)),
    ),
    choice(
      'pace (t over its growth)',
      eases,
      () => p.pace,
      (v: Ease) => ((p.pace = v), c()),
    ),
    choice(
      'auto cut at',
      ['rim', 'neck'] as const,
      () => p.cutBy,
      (v) => ((p.cutBy = v), c()),
    ),
    group('stem'),
    choice(
      'fill',
      ['stretch', 'emerge', 'slice', 'tile'] as const,
      () => p.stem.fill,
      (v) => ((p.stem.fill = v), c()),
    ),
    slider(
      'kept at foot (slice, tile)',
      () => p.stem.base,
      (v) => ((p.stem.base = v), c()),
      0,
      0.5,
      0.01,
    ),
    slider(
      'kept at top (slice, tile)',
      () => p.stem.crown,
      (v) => ((p.stem.crown = v), c()),
      0,
      0.5,
      0.01,
    ),
    choice(
      'height and width by',
      ['keys', 'curve'] as const,
      () => p.height.by,
      (v) => ((p.height.by = v), c()),
    ),
    slider(
      'curve from t',
      () => p.height.from,
      (v) => ((p.height.from = v), c()),
      0,
      1,
      0.01,
    ),
    slider(
      'curve to t',
      () => p.height.to,
      (v) => ((p.height.to = v), c()),
      0,
      1,
      0.01,
    ),
    choice(
      'curve ease',
      eases,
      () => p.height.ease,
      (v: Ease) => ((p.height.ease = v), c()),
    ),
    slider(
      'width at t = 0',
      () => p.height.width0,
      (v) => ((p.height.width0 = v), c()),
      0.05,
      1,
      0.01,
    ),
    group('cap'),
    slider(
      'size at t = 0',
      () => p.cap.from,
      (v) => ((p.cap.from = v), c()),
      0.02,
      1,
      0.01,
    ),
    slider(
      'crossfade (0: switch)',
      () => p.cap.fade,
      (v) => ((p.cap.fade = v), c()),
      0,
      1,
      0.01,
    ),
    slider(
      'switch where (between keys)',
      () => p.cap.bias,
      (v) => ((p.cap.bias = v), c()),
      0,
      1,
      0.01,
    ),
    slider(
      'squash in the switch',
      () => p.cap.squash,
      (v) => ((p.cap.squash = v), c()),
      0,
      0.4,
      0.01,
    ),
    slider(
      'overlap (texels)',
      () => p.cap.overlap,
      (v) => ((p.cap.overlap = v), c()),
      0,
      16,
      1,
      0,
    ),
    slider(
      'turns with the stem',
      () => p.cap.tilt,
      (v) => ((p.cap.tilt = v), c()),
      0,
      1.5,
      0.05,
    ),
    choice(
      'shape between keys',
      ['follow', 'keep'] as const,
      () => p.cap.shape,
      (v) => ((p.cap.shape = v), c()),
    ),
    group('motion'),
    slider(
      'lean',
      () => p.lean,
      (v) => ((p.lean = v), c()),
      -0.3,
      0.3,
      0.01,
    ),
    slider(
      'sway',
      () => p.sway,
      (v) => ((p.sway = v), c()),
      0,
      0.15,
      0.005,
      3,
    ),
    choice(
      'decay',
      ['flipbook', 'droop'] as const,
      () => p.decay.by,
      (v) => ((p.decay.by = v), c()),
    ),
    slider(
      'droop',
      () => p.decay.droop,
      (v) => ((p.decay.droop = v), c()),
      0,
      1.5,
      0.05,
    ),
  );
}

// ---- posing: one kind at one moment ----

const kindIndex = (k: Kind) => SHROOMS.findIndex((s) => s.name === k);
const scaleOf = (k: Kind) => {
  const [a, b] = SHROOMS[kindIndex(k)]!.size;
  return (a + b) / 2;
};

/** today's mushroom at `t` seconds into its life (its delay 0, standing `hold`) */
function flipAt(k: Kind, t: number, at: At): Strip[] {
  const m: Shroom = { kind: kindIndex(k), rise: 0, x: 0, scale: at.scale, flip: at.flip, deep: 0, delay: 0, hold: lab.hold, seed: 7 };
  const life = t < lifeEnd() - 1 ? lifeAt(m, t, false) : null;
  return life ? [flipbook(life, at)] : [];
}

/** the rig at `t` seconds into its life: growing, grown, then its decay (the flipbook's frames or a droop) */
function rigAt(k: Kind, t: number, at: At): { strips: Strip[]; life: number } {
  const r = rigs[k]!;
  const p = r.p;
  if (p.mode === 'flipbook' || !r.caps.length || t < 0) return { strips: t < 0 ? [] : flipAt(k, t, at), life: NaN };
  if (t < GROW) {
    const u = ease(t / GROW, p.pace);
    return { strips: pose(r, u, at), life: u };
  }
  if (t < GROW + lab.hold) return { strips: pose(r, 1, at), life: 1 };
  const u = (t - GROW - lab.hold) / DECAY;
  if (p.decay.by === 'flipbook' || u >= 1) return { strips: flipAt(k, t, at), life: NaN };
  // drooping as it rots, then sinking into the moss and fading (lifeAt's sink)
  const strips = pose(r, 1, { ...at, droop: ease(Math.min(1, u / ROT), 'smooth') });
  const sink = Math.max(0, (u - ROT) / (1 - ROT));
  const cell = cellOf(r.stem.frame);
  const tall = cell.h * cell.s * at.scale;
  for (const s of strips) {
    s.alpha = 1 - sink * sink;
    for (let o = 1; o < s.verts.length; o += VERT) s.verts[o]! -= sink * tall;
  }
  return { strips, life: 1 };
}

// ---- drawing ----

const flipPainter = new Painter(document.getElementById('flip') as HTMLCanvasElement, atlasGL);
const rigPainter = new Painter(document.getElementById('rig') as HTMLCanvasElement, atlasGL);
const allEl = document.getElementById('all')!;
const allPainter = new Painter(allEl.querySelector('canvas')!, atlasGL);

function closeView(c: HTMLCanvasElement): View {
  const ppu = (SCREEN / VIEW_H) * lab.zoom;
  return { cx: 0, cy: ((FLOOR_AT - 0.5) * c.clientHeight) / ppu, ppu };
}

/** the row: each kind in a slot as wide as it reaches (SHROOMS reach), a flipbook band over a rig band */
let tags: HTMLElement[] = [];
function drawAll(): void {
  const c = allPainter.canvas;
  const slots = KINDS.map((k) => {
    const s = SHROOMS[kindIndex(k)]!;
    return { k, w: 2 * s.reach * scaleOf(k) + 16, h: Math.max(...lifeOf(k).map((f) => cellOf(f).h * cellOf(f).s)) * scaleOf(k) };
  });
  const total = slots.reduce((a, s) => a + s.w, 0);
  const band = c.clientHeight / 2;
  const ppu = Math.min(c.clientWidth / total, (band * 0.72) / Math.max(...slots.map((s) => s.h)));
  const width = c.clientWidth / ppu;
  let x = (width - total) / 2;
  const flips: Item[] = [];
  const rigItems: Item[] = [];
  if (tags.length !== slots.length) {
    for (const t of tags) t.remove();
    tags = slots.map(({ k }) => {
      const t = h('span', k, 'tag');
      t.onclick = () => pick(k);
      allEl.append(t);
      return t;
    });
    const b1 = h('span', 'flipbook (today)', 'band');
    b1.style.top = '6px';
    const b2 = h('span', 'rig', 'band');
    b2.style.top = band + 6 + 'px';
    allEl.append(b1, b2);
  }
  slots.forEach((s, i) => {
    const mid = x + s.w / 2;
    x += s.w;
    const t = time - (lab.stagger ? i * 0.7 : 0);
    const at: At = { scale: scaleOf(s.k), flip: false, time, phase: i * 1.3, droop: 0 };
    flips.push({ x: mid, strips: t < 0 ? [] : flipAt(s.k, t, at) });
    rigItems.push({ x: mid, strips: rigAt(s.k, t, at).strips });
    const tag = tags[i]!;
    tag.style.left = mid * ppu + 'px';
    tag.style.top = band * 2 - 18 + 'px';
    tag.classList.toggle('sel', s.k === lab.kind);
    tag.style.fontStyle = params[s.k]!.mode === 'flipbook' ? 'italic' : '';
  });
  const cy = ((FLOOR_AT + 0.05 - 0.5) * band) / ppu;
  allPainter.begin();
  allPainter.draw({ cx: width / 2, cy, ppu, rect: [0, 0, c.clientWidth, band] }, flips, lab.cover, lab.outline);
  allPainter.draw({ cx: width / 2, cy, ppu, rect: [0, band, c.clientWidth, band] }, rigItems, lab.cover, lab.outline);
}

function phaseOf(t: number): string {
  if (t < GROW) return `growing ${(t / GROW).toFixed(2)}`;
  if (t < GROW + lab.hold) return 'grown, standing';
  if (t < GROW + lab.hold + DECAY) return `decaying ${((t - GROW - lab.hold) / DECAY).toFixed(2)}`;
  return 'gone';
}

function frame(): void {
  const k = lab.kind;
  const at: At = { scale: scaleOf(k), flip: false, time, phase: 0, droop: 0 };
  const fl = flipAt(k, time, at);
  const rg = rigAt(k, time, at);
  flipPainter.begin();
  flipPainter.draw(closeView(flipPainter.canvas), [{ x: 0, strips: fl }], lab.cover, lab.outline);
  rigPainter.begin();
  rigPainter.draw(closeView(rigPainter.canvas), [{ x: 0, strips: rg.strips }], lab.cover, lab.outline);
  drawAll();
  scrub.input.value = String(time);
  scrub.output.textContent = time.toFixed(2) + ' s';
  phaseOut.textContent = phaseOf(time);
  const m: Shroom = { kind: kindIndex(k), rise: 0, x: 0, scale: 1, flip: false, deep: 0, delay: 0, hold: lab.hold, seed: 7 };
  const life = lifeAt(m, time, false);
  document.getElementById('flipCap')!.innerHTML = life
    ? `<b>flipbook (today)</b> · ${life.a.slice(5)} → ${life.b.slice(5)} at ${life.k.toFixed(2)}${life.sink ? ` · sinking ${life.sink.toFixed(2)}` : ''}`
    : '<b>flipbook (today)</b> · nothing';
  const r = rigs[k]!;
  let rc = `<b>rig</b> · ${params[k]!.mode === 'flipbook' ? 'on the flipbook' : ''}`;
  if (params[k]!.mode === 'rig' && Number.isFinite(rg.life) && r.caps.length) {
    const ca = capAt(r, rg.life);
    rc += `t ${rg.life.toFixed(2)} · cap ${r.caps[ca.i]!.frame.slice(-2)}${ca.k > 0 ? ` → ${r.caps[ca.j]!.frame.slice(-2)} at ${ca.k.toFixed(2)}` : ''} · stem ${(r.stemH(rg.life) / r.stem.length).toFixed(2)} of its length, ${r.stemW(rg.life).toFixed(2)} wide`;
  } else if (params[k]!.mode === 'rig') rc += 'decay on the flipbook';
  document.getElementById('rigCap')!.innerHTML = rc;
}

let last = performance.now();
function tick(ms: number): void {
  const dt = Math.min(0.1, (ms - last) / 1000);
  last = ms;
  if (playing) {
    time += dt * lab.speed;
    if (time >= end()) {
      if (lab.loop === 'off') {
        time = end();
        playing = false;
        playBtn.textContent = 'play';
      } else time = 0;
    }
  }
  frame();
  requestAnimationFrame(tick);
}

// ---- export ----

const jsonEl = document.getElementById('json')!;
function showJson(): void {
  jsonEl.textContent = JSON.stringify({ [lab.kind]: exported(rigs[lab.kind]!) }, null, 1);
}
document.getElementById('save')!.onclick = () => save(true);
document.getElementById('download')!.onclick = () => {
  const a = h('a');
  a.href = URL.createObjectURL(new Blob([json(2) + '\n'], { type: 'application/json' }));
  a.download = 'rig.json';
  a.click();
};
document.getElementById('reset')!.onclick = () => {
  params[lab.kind] = defaults(lab.kind);
  kindButtons();
  changed(true);
};

addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.target instanceof HTMLSelectElement) return;
  if (e.key === ' ') {
    e.preventDefault();
    playBtn.click();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (e.target instanceof HTMLInputElement) return;
    playing = false;
    playBtn.textContent = 'play';
    time = Math.max(0, Math.min(end(), time + (e.key === 'ArrowLeft' ? -0.1 : 0.1)));
  } else if (e.key === 'o') {
    const box = document.querySelector<HTMLInputElement>('#outlineBox input')!;
    box.checked = !box.checked;
    box.onchange?.(new Event('change'));
  }
});
addEventListener('resize', drawFrames);

// for the screenshot script and the console
Object.assign(window, {
  LAB: {
    lab,
    params,
    rigs,
    seek: (t: number) => ((time = t), (playing = false), frame()),
    pick,
  },
});

kindButtons();
kindPanel();
drawFrames();
showJson();
requestAnimationFrame(tick);
