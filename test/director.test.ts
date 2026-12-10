import { expect, test } from 'bun:test';
import {
  Director,
  EDIT_JOURNEY,
  EDIT_MIST,
  EDIT_SETTLE,
  FULL_DWELL,
  HANDOVER,
  JOURNEY,
  JOURNEY_ZOOM,
  LIFT,
  PAN_MAX,
  PAN_OUT,
  RISE_MAX,
  PREFETCH,
  STAY,
} from '../src/modes/mycelium/director';
import type { CameraStory, DirectorState, Forest, Load, Shown } from '../src/modes/mycelium/director';
import { decode, encode } from '../src/modes/mycelium/capture/codec';
import { JOURNEY_SEASON } from '../src/modes/mycelium/climate';
import { FAR_BACK, FAR_FRONT, FAR_STEP } from '../src/modes/mycelium/far';
import { WORLD } from '../src/modes/mycelium/ground';
import type { Ground } from '../src/modes/mycelium/ground';
import type { Climate } from '../src/modes/mycelium/climate';
import type { SliceView } from '../src/modes/mycelium/slice';
import type { Stand } from '../src/modes/mycelium/world';

const still = (): SliceView => ({ scale: 1, focus: [0, 0], offset: [0, 0], opacity: 1 });

/** a slice as the director sees it, and what the forest has done to its far woods */
class FakeSlice implements Shown {
  view = still();
  clock = { age: 0 };
  metrics = new Map<string, number>([['hyphae.coverage', 0]]);
  grows = true;
  story: CameraStory | null = null;
  /** what its front far row is (what the next slice stands on: an edit's forest once previewed); its rows' mist by
   * depth; whether the row at depth 1 went */
  stand: Stand = { trees: [], terrain: {} as Stand['terrain'] };
  previewed: Ground | null = null;
  mist = new Map<number, number>();
  settled = false;
  constructor(
    readonly g: Ground,
    readonly from: FakeSlice | null = null,
  ) {}
}

/** the floor at 0 everywhere; the gap to fly through at -50 */
class FakeForest implements Forest<FakeSlice> {
  current: FakeSlice | null;
  slices: FakeSlice[] = [];
  dropped: FakeSlice[] = [];
  forward = 0;
  /** seasons the year has moved on, and in how many steps */
  year = 0;
  yearSteps = 0;
  cam = { x: 0, y: -86.4 };
  zoom = 2;
  aspect = 16 / 9;
  get viewH() {
    return 720 / this.zoom;
  }
  constructor(g: Ground) {
    this.current = new FakeSlice(g);
    this.slices.push(this.current);
  }
  addSlice(g: Ground, from: FakeSlice): FakeSlice {
    const s = new FakeSlice(g, from);
    this.slices.push(s);
    this.current = s;
    return s;
  }
  dropSlice(s: FakeSlice): void {
    this.slices = this.slices.filter((o) => o !== s);
    this.dropped.push(s);
    if (this.current === s) this.current = this.slices[this.slices.length - 1] ?? null;
  }
  stand(s: FakeSlice): Stand {
    return s.stand;
  }
  preview(s: FakeSlice, g: Ground): void {
    s.previewed = g;
    s.stand = { trees: [], terrain: {} as Stand['terrain'] };
  }
  mist(s: FakeSlice, depth: number, m: number): void {
    s.mist.set(depth, m);
  }
  settle(s: FakeSlice): void {
    s.settled = true;
  }
  passYear(seasons: number): void {
    this.year += seasons;
    if (seasons !== 0) this.yearSteps++;
  }
  /** an edit's journey: the climate it travels to, and how far, frame by frame */
  travels: { text: Climate; share: number }[] = [];
  travel(text: Climate, share: number): void {
    this.travels.push({ text, share });
  }
  homeY(): number {
    return -0.12 * this.viewH;
  }
  gapNear(): number {
    return -50;
  }
}

/** grounds stand in for a slice by name; a loader that resolves (or fails) when the test says */
const ground = (name: string) => ({ name }) as unknown as Ground;
function loader() {
  const asked: { src: string; slice: number; stand: Stand | null; resolve: (g: Ground) => void; reject: (e: Error) => void }[] = [];
  const load: Load = (src, slice, stand) => new Promise((resolve, reject) => asked.push({ src, slice, stand, resolve, reject }));
  return { asked, load };
}
/** lets a loader's settled promise reach the director (its handlers run as microtasks) */
const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

/** steps the director (and the current slice's clock, while it grows) by dt for `seconds` */
function run(d: Director<FakeSlice>, f: FakeForest, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    if (f.current?.grows) f.current.clock.age += dt;
    d.frame(dt);
  }
}

/** steps the director by dt until `done` (at most `seconds`): the seconds it took */
function until(d: Director<FakeSlice>, f: FakeForest, done: () => boolean, seconds = 30, dt = 0.01): number {
  let t = 0;
  for (; !done() && t < seconds; t += dt) run(d, f, dt, dt);
  return t;
}

/** a director on text 'a' asked to move on (moveOn), its next slice here */
async function ready(gentle = false) {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', gentle);
  const first = f.current!;
  d.moveOn();
  run(d, f, 0.05);
  asked[0]!.resolve(ground('a1'));
  await settle();
  return { f, d, asked, first };
}

/** a director on text 'a' edited to 'b', the edit's forest here */
async function edited() {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.edit('b');
  run(d, f, EDIT_SETTLE + 0.1);
  asked[0]!.resolve(ground('b0'));
  await settle();
  return { f, d, first };
}

test('a slice grows undisturbed; past PREFETCH the next is read, standing on the front far row, which stays as it is', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  first.metrics.set('hyphae.coverage', PREFETCH - 0.01);
  run(d, f, 60);
  expect(asked).toEqual([]);
  first.metrics.set('hyphae.coverage', PREFETCH);
  run(d, f, 0.05);
  expect(asked.map((a) => [a.src, a.slice, a.stand])).toEqual([['a', 1, first.stand]]);
  asked[0]!.resolve(ground('a1'));
  await settle();
  run(d, f, 10);
  // nothing in the far woods changes for it: the front row is that forest already
  expect(first.previewed).toBe(null);
  expect(first.mist.get(FAR_FRONT) ?? 0).toBe(0);
  expect(d.phase).toBe('growing');
  expect(d.travelling).toBe(false);
  expect(f.slices).toEqual([first]);
});

test('moves on once the net is whole for FULL_DWELL and the slice shown STAY', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  f.current!.metrics.set('hyphae.coverage', 1);
  run(d, f, 0.05);
  asked[0]!.resolve(ground('a1'));
  await settle();
  run(d, f, STAY - 0.5);
  expect(d.phase).toBe('growing');
  run(d, f, 1);
  expect(d.phase).toBe('rising');
  expect(FULL_DWELL).toBeLessThan(STAY);
});

test('waits for the story to have its say (its finale its while), unless a hand has the camera', async () => {
  for (const hand of [false, true]) {
    const f = new FakeForest(ground('a0'));
    const { asked, load } = loader();
    const d = new Director(f, load, 'a', false);
    let told = false;
    f.current!.story = { at: () => SHOT, done: () => told };
    f.current!.metrics.set('hyphae.coverage', 1);
    run(d, f, 0.05);
    asked[0]!.resolve(ground('a1'));
    await settle();
    if (hand) d.hand();
    run(d, f, STAY + FULL_DWELL);
    // with the hand the journey is on (whatever part of it by now), without it the story still tells
    expect(d.phase === 'growing').toBe(!hand);
    if (hand) continue;
    told = true;
    run(d, f, 0.1);
    expect(d.phase).toBe('rising');
  }
});

test('waits for the mushrooms: FULL_DWELL counts from when the net is whole and has fruited', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const cur = f.current!;
  cur.metrics.set('hyphae.coverage', 1);
  cur.metrics.set('growth.fruit', 0.5);
  run(d, f, 0.05);
  asked[0]!.resolve(ground('a1'));
  await settle();
  run(d, f, STAY + FULL_DWELL);
  expect(d.phase).toBe('growing');
  cur.metrics.set('growth.fruit', 1);
  run(d, f, FULL_DWELL - 0.5);
  expect(d.phase).toBe('growing');
  run(d, f, 1);
  expect(d.phase).toBe('rising');
});

test('the journey: rise to the gap at the journey zoom, fly a row forward, the next slice takes over, land; then its net grows', async () => {
  const { f, d, first } = await ready();
  run(d, f, 0.05);
  expect(d.phase).toBe('rising');
  expect(d.travelling).toBe(true);
  run(d, f, JOURNEY.rise + 0.05);
  expect(f.zoom).toBe(JOURNEY_ZOOM);
  expect(f.cam.x).toBeCloseTo(-50, 5);
  expect(f.cam.y).toBeCloseTo(f.homeY() + LIFT * f.viewH, 5);
  // the next slice is in, unseen and not growing; the old one is still shown, its far woods coming closer
  expect(d.phase).toBe('flying');
  const next = f.slices[1]!;
  expect(next.from).toBe(first);
  expect(next.grows).toBe(false);
  expect(next.view.opacity).toBe(0);
  expect(next.mist.get(FAR_BACK)).toBe(1);
  expect(f.current).toBe(first);
  run(d, f, JOURNEY.fly * 0.4);
  expect(f.forward).toBeGreaterThan(0);
  expect(first.view.scale).toBeCloseTo(1 / (1 - f.forward), 5);
  expect(first.view.focus).toEqual([f.cam.x, f.cam.y]);
  // past HANDOVER: the next slice is shown, the old gone, the far woods a row on and where they were
  let forward = f.forward;
  while (f.current === first) {
    forward = f.forward;
    run(d, f, 0.05);
  }
  expect(forward).toBeLessThan(HANDOVER * FAR_STEP);
  expect(f.dropped).toEqual([first]);
  expect(first.view.opacity).toBe(0);
  expect(f.forward).toBeLessThan(0);
  expect(f.forward + FAR_STEP).toBeGreaterThanOrEqual(HANDOVER * FAR_STEP);
  expect(next.view.opacity).toBeLessThan(1);
  expect(next.view.scale).toBeCloseTo(1 / (1 - f.forward), 5);
  while (d.phase === 'flying') run(d, f, 0.05);
  expect(d.phase).toBe('landing');
  expect(f.forward).toBe(0);
  // its forest still fading in over the row it was, on into the landing, as the ground comes into view
  expect(next.view.scale).toBe(1);
  expect(next.view.opacity).toBeGreaterThan(0);
  expect(next.view.opacity).toBeLessThan(1);
  expect(next.mist.get(FAR_FRONT - 1) ?? 0).toBe(0);
  expect(next.grows).toBe(false);
  run(d, f, JOURNEY.land + 0.05);
  expect(f.cam.y).toBeCloseTo(f.homeY(), 5);
  expect(next.mist.get(FAR_FRONT - 1)).toBe(1);
  expect(next.mist.get(FAR_BACK)).toBe(0);
  expect(next.settled).toBe(true);
  expect(next.view).toEqual({ ...still(), focus: next.view.focus });
  expect(next.grows).toBe(true);
  // its clock ran only from the landing on: a frame at most
  expect(next.clock.age).toBeLessThanOrEqual(0.05);
  expect(d.phase).toBe('growing');
  expect(d.travelling).toBe(false);
  expect(d.slice).toBe(1);
});

test.each([
  ['a journey', JOURNEY, ready],
  ["an edit's journey", EDIT_JOURNEY, edited],
] as const)('%s: the forest left behind is gone by the handover, and the landing ends as the camera is down', async (_, tempo, start) => {
  const { f, d, first } = await start();
  until(d, f, () => d.phase === 'rising');
  until(d, f, () => f.dropped.includes(first));
  expect(first.view.opacity).toBe(0);
  until(d, f, () => d.phase === 'landing');
  // the next forest's fade and its row's going fit in the landing: the camera never waits on the floor
  const landed = until(d, f, () => d.phase !== 'landing');
  expect(d.phase).toBe('growing');
  expect(landed).toBeLessThanOrEqual(tempo.land + 0.02);
});

test.each([
  ['a journey', false],
  ['a journey with reduced motion', true],
] as const)('%s moves the year on by JOURNEY_SEASON, a little each frame of the flight, none while growing', async (_, gentle) => {
  const { f, d } = await ready(gentle);
  until(d, f, () => d.phase === 'flying');
  expect(f.year).toBe(0);
  until(d, f, () => d.phase !== 'flying');
  expect(f.year).toBeCloseTo(JOURNEY_SEASON, 9);
  expect(f.yearSteps).toBeGreaterThan(50);
  until(d, f, () => d.phase === 'growing');
  run(d, f, 5);
  expect(f.year).toBeCloseTo(JOURNEY_SEASON, 9);
});

test("an edit's journey leaves the year: its words say the season", async () => {
  const { f, d } = await edited();
  until(d, f, () => d.phase === 'landing');
  until(d, f, () => d.phase === 'growing');
  expect(f.year).toBe(0);
});

test("an edit's journey travels the climate to where its text starts, all the way by the landing; a journey on, none", async () => {
  const climate = { year: 2 } as Climate;
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  d.edit('b');
  run(d, f, EDIT_SETTLE + 0.1);
  asked[0]!.resolve({ name: 'b0', climate } as unknown as Ground);
  await settle();
  until(d, f, () => d.phase === 'flying');
  expect(f.travels).toEqual([]);
  until(d, f, () => d.phase === 'landing');
  expect(f.travels.every((t) => t.text === climate)).toBe(true);
  const shares = f.travels.map((t) => t.share);
  expect(shares.every((v, i) => i === 0 || v >= shares[i - 1]!)).toBe(true);
  expect(shares.at(-1)).toBe(1);
  // the next journey, on through the text's forest: the session's climate goes on
  const { f: g, d: e } = await ready();
  until(e, g, () => e.phase === 'growing' && g.current !== g.slices[0]);
  expect(g.travels).toEqual([]);
});

test("an edit: nothing is read while the typing goes on; the newest text's own forest takes the front row in the mist, then on", async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  for (const s of ['ab', 'abc', 'abcd']) {
    d.edit(s);
    run(d, f, EDIT_SETTLE / 2);
  }
  expect(asked).toEqual([]);
  run(d, f, EDIT_SETTLE);
  expect(asked.map((a) => [a.src, a.slice, a.stand])).toEqual([['abcd', 0, null]]);
  asked[0]!.resolve(ground('abcd0'));
  await settle();
  run(d, f, EDIT_MIST / 2);
  expect(first.mist.get(FAR_FRONT)).toBeGreaterThan(0.3);
  expect(first.previewed).toBe(null);
  run(d, f, EDIT_MIST / 2 + 0.1);
  expect(first.previewed).toEqual(ground('abcd0'));
  expect(d.phase).toBe('growing');
  run(d, f, EDIT_MIST);
  expect(first.mist.get(FAR_FRONT)).toBe(0);
  expect(d.phase).toBe('rising');
  expect(d.src).toBe('abcd');
  expect(d.slice).toBe(0);
});

test('an edit back to the text shown is no edit; the next slice stands on whatever the front row is', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.edit('ab');
  d.edit('a');
  run(d, f, 2);
  expect(asked).toEqual([]);
  first.metrics.set('hyphae.coverage', PREFETCH);
  run(d, f, 0.05);
  expect(asked[0]!.stand).toBe(first.stand);
  // an edit's forest takes the front row; typed back, the next slice is read again, standing on it
  d.edit('b');
  run(d, f, EDIT_SETTLE + 0.1);
  asked[1]!.resolve(ground('b0'));
  await settle();
  run(d, f, EDIT_MIST + 0.1);
  expect(first.previewed).toEqual(ground('b0'));
  d.edit('a');
  run(d, f, 0.05);
  expect(asked.map((a) => [a.src, a.slice])).toEqual([
    ['a', 1],
    ['b', 0],
    ['a', 1],
  ]);
  expect(asked[2]!.stand).toBe(first.stand);
  expect(asked[2]!.stand).not.toBe(asked[0]!.stand);
});

test('a next slice that fails to load leaves the forest shown where it is', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.edit('b');
  run(d, f, EDIT_SETTLE + 0.1);
  asked[0]!.reject(new Error('offline'));
  await settle();
  run(d, f, 5);
  expect(d.phase).toBe('growing');
  expect(f.slices).toEqual([first]);
  expect(first.view).toEqual(still());
  expect(first.previewed).toBe(null);
  expect(d.src).toBe('a');
});

test('reduced motion: nothing moves, the next forest fades in over the old, then the far woods are a row on', async () => {
  const { f, d, first } = await ready(true);
  run(d, f, 0.05);
  expect(d.phase).toBe('flying');
  const next = f.slices[1]!;
  expect(f.current).toBe(first);
  run(d, f, JOURNEY.fly / 2);
  expect(f.cam).toEqual({ x: 0, y: -86.4 });
  expect(f.zoom).toBe(2);
  expect(f.forward).toBe(0);
  expect(first.view).toEqual(still());
  expect(next.view.opacity).toBeGreaterThan(0);
  expect(next.view.opacity).toBeLessThan(1);
  run(d, f, JOURNEY.fly / 2 + 0.1);
  expect(f.dropped).toEqual([first]);
  expect(f.current).toBe(next);
  expect(next.settled).toBe(true);
  expect(next.view).toEqual(still());
  expect(next.grows).toBe(true);
  expect(d.phase).toBe('growing');
});

/** a story with one shot: a place under the floor, close up, the view a quarter of its height over it */
const SHOT = { name: 'follow', x: 300, y: -400, zoom: 3, lift: 0.25 } as const;
const story: CameraStory = { at: () => SHOT };
/** where the view's middle stands for SHOT: lift of the view's height (720 / zoom in FakeForest) over its point */
const SHOT_Y = SHOT.y + SHOT.lift * (720 / SHOT.zoom);

test('while the slice grows the camera follows its story on a spring: no cut, there in a few seconds', () => {
  const f = new FakeForest(ground('a0'));
  f.current!.story = story;
  const d = new Director(f, loader().load, 'a', false);
  const steps: number[] = [];
  for (let t = 0; t < 6; t += 0.05) {
    const { x, y } = f.cam;
    run(d, f, 0.05);
    steps.push(Math.hypot(f.cam.x - x, f.cam.y - y));
  }
  // it eases out of rest: the first frame hardly moves, no frame jumps
  expect(steps[0]!).toBeLessThan(2);
  expect(Math.max(...steps)).toBeLessThan(15);
  expect(Math.abs(f.cam.x - SHOT.x)).toBeLessThan(2);
  expect(Math.abs(f.cam.y - SHOT_Y)).toBeLessThan(2);
  expect(Math.abs(f.zoom - SHOT.zoom)).toBeLessThan(0.02);
  expect(d.shot).toBe('follow');
});

test('a hand that moves the camera takes it over until the next slice, whose story it follows again', async () => {
  const f = new FakeForest(ground('a0'));
  f.current!.story = story;
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  run(d, f, 1);
  d.hand();
  f.cam.x = -500;
  const held = { ...f.cam };
  const zoom = f.zoom;
  run(d, f, 5);
  expect(f.cam).toEqual(held);
  expect(f.zoom).toBe(zoom);
  expect(d.shot).toBe('hand');
  // on to the next slice: the journey's camera, then the next slice's story
  d.moveOn();
  run(d, f, 0.05);
  asked[0]!.resolve(ground('a1'));
  await settle();
  until(d, f, () => d.phase === 'rising');
  until(d, f, () => d.phase === 'flying');
  f.slices[1]!.story = story;
  until(d, f, () => d.phase === 'growing');
  expect(f.current).toBe(f.slices[0]!);
  run(d, f, 6);
  expect(d.shot).toBe('follow');
  expect(Math.abs(f.cam.x - SHOT.x)).toBeLessThan(2);
  expect(Math.abs(f.cam.y - SHOT_Y)).toBeLessThan(2);
});

test('reduced motion: the camera stays where it is, story or not', () => {
  const f = new FakeForest(ground('a0'));
  f.current!.story = story;
  const d = new Director(f, loader().load, 'a', true);
  run(d, f, 5);
  expect(f.cam).toEqual({ x: 0, y: -86.4 });
  expect(f.zoom).toBe(2);
});

test('a shot to the other side turns the camera round smoothly: its acceleration never jumps', () => {
  const f = new FakeForest(ground('a0'));
  let side = 1;
  f.current!.story = { at: () => ({ ...SHOT, x: 300 * side, y: -100, lift: 0, zoom: 2 }) };
  const d = new Director(f, loader().load, 'a', false);
  const xs: number[] = [];
  for (let t = 0; t < 10; t += 1 / 60) {
    // moving right, then the shot jumps to the left while the camera is still on its way
    if (t > 1.2) side = -1;
    run(d, f, 1 / 60, 1 / 60);
    xs.push(f.cam.x);
  }
  // the change of acceleration from frame to frame (the third difference): small everywhere, at the turn too
  const jerk = xs.slice(3).map((x, i) => Math.abs(x - 3 * xs[i + 2]! + 3 * xs[i + 1]! - xs[i]!));
  expect(Math.max(...jerk)).toBeLessThan(0.02);
  expect(f.cam.x).toBeCloseTo(-300, 0);
});

test('a long pan goes out first, travels zoomed out and comes in close to the shot: never a rush across the picture', () => {
  const f = new FakeForest(ground('a0'));
  f.zoom = 1;
  f.cam.x = -1200;
  // across the world to a spore under the floor, close up
  const far = { ...SHOT, x: 1200, y: -100, lift: 0, zoom: 3 };
  f.current!.story = { at: () => far };
  const d = new Director(f, loader().load, 'a', false);
  let fastest = 0;
  let out = Infinity;
  let outAt = 0;
  for (let t = 0; t < 12; t += 1 / 60) {
    const { x, y } = f.cam;
    run(d, f, 1 / 60, 1 / 60);
    // how fast the picture moves: view heights a second
    fastest = Math.max(fastest, (Math.hypot(f.cam.x - x, f.cam.y - y) * 60) / f.viewH);
    if (f.zoom < out) [out, outAt] = [f.zoom, f.cam.x];
  }
  expect(out).toBeLessThan(0.7);
  expect(out).toBeGreaterThanOrEqual(PAN_OUT - 1e-6);
  // furthest out on the way, not at either end
  expect(outAt).toBeGreaterThan(-900);
  expect(outAt).toBeLessThan(900);
  expect(fastest).toBeLessThan(0.8);
  expect(Math.abs(f.cam.x - far.x)).toBeLessThan(2);
  expect(Math.abs(f.zoom - far.zoom)).toBeLessThan(0.02);
});

test('a short pan keeps its zoom: it never goes out on the way', () => {
  const f = new FakeForest(ground('a0'));
  f.current!.story = { at: () => ({ ...SHOT, x: 150, y: -86.4, lift: 0, zoom: 2 }) };
  const d = new Director(f, loader().load, 'a', false);
  let least = Infinity;
  for (let t = 0; t < 6; t += 1 / 60) {
    run(d, f, 1 / 60, 1 / 60);
    least = Math.min(least, f.zoom);
  }
  expect(least).toBeGreaterThan(2 - 1e-3);
  expect(Math.abs(f.cam.x - 150)).toBeLessThan(2);
});

/** how far the view's middle may go from the world's middle at zoom z, across (render.ts clamp) */
const reach = (f: FakeForest, z: number) => (WORLD.x1 - WORLD.x0) / 2 - ((720 / z) * f.aspect) / 2;

test("an upright phone: a long pan is measured in the view's width, never crossing the screen faster than PAN_MAX", () => {
  const f = new FakeForest(ground('a0'));
  f.aspect = 9 / 19.5;
  f.zoom = 1;
  f.cam.x = -1200;
  const far = { ...SHOT, x: 1200, y: -100, lift: 0, zoom: 3 };
  f.current!.story = { at: () => far };
  const d = new Director(f, loader().load, 'a', false);
  let fastest = 0;
  for (let t = 0; t < 16; t += 1 / 60) {
    const { x, y } = f.cam;
    run(d, f, 1 / 60, 1 / 60);
    // in screen widths a second
    fastest = Math.max(fastest, (Math.hypot(f.cam.x - x, f.cam.y - y) * 60) / (f.viewH * f.aspect));
  }
  expect(fastest).toBeLessThan(PAN_MAX * 1.1);
  expect(Math.abs(f.cam.x - far.x)).toBeLessThan(2);
});

test('pressed against a side, the camera zooms out only as it moves in: the edge never pushes it, the view never sweeps', () => {
  const f = new FakeForest(ground('a0'));
  f.aspect = 21 / 9;
  f.zoom = 2;
  f.cam.x = reach(f, 2);
  // the net's middle, zoomed out
  const net = { ...SHOT, name: 'net', x: 0, y: -250, lift: 0, zoom: 0.85 } as const;
  f.current!.story = { at: () => net };
  const d = new Director(f, loader().load, 'a', false);
  let fastest = 0;
  for (let t = 0; t < 14; t += 1 / 60) {
    const { x, y } = f.cam;
    const z = f.zoom;
    run(d, f, 1 / 60, 1 / 60);
    // inside the world at every zoom it passes, so render.ts' clamp has nothing to do
    expect(Math.abs(f.cam.x)).toBeLessThanOrEqual(reach(f, f.zoom) + 1e-6);
    // the view's corner (pan and zoom together), in view heights a second
    const corner = Math.hypot(f.aspect, 1) / 2;
    fastest = Math.max(fastest, (Math.hypot(f.cam.x - x, f.cam.y - y) / f.viewH + corner * Math.abs(Math.log(f.zoom / z))) * 60);
  }
  expect(fastest).toBeLessThan(1.2);
  expect(Math.abs(f.zoom - net.zoom)).toBeLessThan(0.02);
});

test("a journey from close up rises longer, carrying the story's motion on: no stop as it sets out, the corners under RISE_MAX", async () => {
  const { f, d } = await edited();
  // the story still moving the camera, close up, when the edit's forest is there
  f.zoom = 3;
  f.current!.story = { at: (age) => ({ ...SHOT, x: 300 + 40 * age, y: -100, lift: 0, zoom: 3 }) };
  let before = 0;
  let after = -1;
  let rose = 0;
  let fastest = 0;
  for (let t = 0; t < 8 && d.phase !== 'flying'; t += 1 / 60) {
    const { x } = f.cam;
    const z = f.zoom;
    const phase = d.phase;
    run(d, f, 1 / 60, 1 / 60);
    const v = (f.cam.x - x) * 60;
    if (phase === 'growing' && d.phase === 'growing') before = v;
    if (phase === 'growing' && d.phase === 'rising') after = v;
    if (d.phase === 'rising') {
      rose += 1 / 60;
      const short = f.viewH * Math.min(1, f.aspect);
      fastest = Math.max(fastest, Math.abs(v) / short + (Math.hypot(f.aspect, 1) / 2) * Math.abs(Math.log(f.zoom / z)) * 60);
    }
  }
  expect(before).toBeGreaterThan(5);
  expect(Math.abs(after - before)).toBeLessThan(0.1 * before);
  expect(rose).toBeGreaterThan(EDIT_JOURNEY.rise + 0.3);
  expect(fastest).toBeLessThan(RISE_MAX * 1.1);
});

/** what the forest holds that a director moves (the renderer's part of a capture) */
function keep(f: FakeForest) {
  return {
    cam: { ...f.cam },
    zoom: f.zoom,
    forward: f.forward,
    year: f.year,
    current: f.current,
    slices: [...f.slices],
    views: f.slices.map((s) => structuredClone(s.view)),
    ages: f.slices.map((s) => s.clock.age),
    grows: f.slices.map((s) => s.grows),
  };
}
function put(f: FakeForest, k: ReturnType<typeof keep>) {
  Object.assign(f.cam, k.cam);
  f.zoom = k.zoom;
  f.forward = k.forward;
  f.year = k.year;
  f.current = k.current;
  f.slices = [...k.slices];
  k.slices.forEach((s, i) => {
    s.view = structuredClone(k.views[i]!);
    s.clock.age = k.ages[i]!;
    s.grows = k.grows[i]!;
  });
}
const where = (d: Director<FakeSlice>, f: FakeForest) => [
  d.phase,
  f.cam.x,
  f.cam.y,
  f.zoom,
  f.forward,
  f.year,
  f.slices.length,
  f.current?.view.opacity,
];

for (const [name, start] of [
  ['a journey', ready],
  ['an edit’s journey', edited],
] as const)
  test(`a director saved mid-way through ${name} (capture/) and restored goes on as the one it was saved from`, async () => {
    const { f, d } = await start();
    until(d, f, () => d.phase === 'flying');
    run(d, f, 0.4, 0.01);
    const saved = decode<DirectorState>(JSON.parse(JSON.stringify(encode(d.save((s) => f.slices.indexOf(s))))));
    const before = keep(f);
    run(d, f, 6, 0.01);
    const went = where(d, f);
    put(f, before);
    const again = new Director(f, async (src, slice) => ground(`${src}${slice}`), 'x', false);
    await again.restore(saved, (i) => before.slices[i] ?? null);
    run(again, f, 6, 0.01);
    expect(where(again, f)).toEqual(went);
  });
