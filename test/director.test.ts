import { expect, test } from 'bun:test';
import {
  CLOSER,
  Director,
  EDIT_PASS,
  EDIT_SETTLE,
  FULL_DWELL,
  PAN,
  PASS,
  PAST,
  PREFETCH,
  SIDESTEP,
  STAY,
} from '../src/modes/mycelium/director';
import type { Forest, Load, Shown } from '../src/modes/mycelium/director';
import type { Ground } from '../src/modes/mycelium/ground';
import type { SliceView } from '../src/modes/mycelium/slice';

const view = (): SliceView => ({ scale: 1, focus: [0, 0], offset: [0, 0], opacity: 1 });

/** a slice as the director sees it: its views, its age, its net's coverage (set by the test) */
class FakeSlice implements Shown {
  view = view();
  back = view();
  clock = { age: 0 };
  metrics = new Map<string, number>([['hyphae.coverage', 0]]);
  constructor(readonly g: Ground) {}
}

class FakeForest implements Forest<FakeSlice> {
  current: FakeSlice | null;
  slices: FakeSlice[] = [];
  dropped: FakeSlice[] = [];
  cam = { x: 120, y: -40 };
  constructor(g: Ground) {
    this.current = new FakeSlice(g);
    this.slices.push(this.current);
  }
  addSlice(g: Ground): FakeSlice {
    const s = new FakeSlice(g);
    this.slices.push(s);
    this.current = s;
    return s;
  }
  dropSlice(s: FakeSlice): void {
    this.slices = this.slices.filter((o) => o !== s);
    this.dropped.push(s);
  }
}

/** grounds stand in for a slice by name; a loader that resolves (or fails) when the test says */
const ground = (name: string) => ({ name }) as unknown as Ground;
function loader() {
  const asked: { src: string; slice: number; resolve: (g: Ground) => void; reject: (e: Error) => void }[] = [];
  const load: Load = (src, slice) => new Promise((resolve, reject) => asked.push({ src, slice, resolve, reject }));
  return { asked, load };
}
/** lets a loader's settled promise reach the director (its handlers run as microtasks) */
const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

/** steps the director (and the current slice's clock) by dt for `seconds` */
function run(d: Director<FakeSlice>, f: FakeForest, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    if (f.current) f.current.clock.age += dt;
    d.frame(dt);
  }
}

test('a slice grows undisturbed; the next one is read once its net is past PREFETCH', () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  f.current!.metrics.set('hyphae.coverage', PREFETCH - 0.01);
  run(d, f, 60);
  expect(d.phase).toBe('growing');
  expect(asked).toEqual([]);
  f.current!.metrics.set('hyphae.coverage', PREFETCH);
  run(d, f, 1);
  expect(asked.map((a) => [a.src, a.slice])).toEqual([['a', 1]]);
  expect(d.phase).toBe('growing');
});

test('moves on once the net is whole for FULL_DWELL and the slice shown STAY: the forest flies past, the far woods stay', () => {
  const f = new FakeForest(ground('a0'));
  const { load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  first.metrics.set('hyphae.coverage', 1);
  run(d, f, FULL_DWELL);
  run(d, f, STAY - FULL_DWELL - 0.2);
  expect(d.phase).toBe('growing');
  run(d, f, 0.4);
  expect(d.phase).toBe('passing');
  // toward the camera's centre, faster and faster, fading out; the far woods only come a little closer
  expect(first.view.focus).toEqual([120, -40]);
  run(d, f, PASS / 2);
  expect(first.view.scale).toBeGreaterThan(1);
  expect(first.view.scale).toBeLessThan(1 + (PAST - 1) / 2);
  expect(first.view.opacity).toBeLessThan(1);
  expect(first.back.opacity).toBe(1);
  run(d, f, PASS / 2 + 0.1);
  expect(d.phase).toBe('waiting');
  expect(first.view.scale).toBeCloseTo(PAST, 5);
  expect(first.view.opacity).toBe(0);
  expect(first.back).toMatchObject({ scale: CLOSER, opacity: 1, offset: [0, 0] });
});

test('the next slice comes in from the side the view turns to, over the old far woods, and stands where the view looks', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.moveOn();
  run(d, f, PASS + 0.1);
  // the next slice isn't here yet: only the far woods
  expect(d.phase).toBe('waiting');
  run(d, f, 2);
  expect(d.phase).toBe('waiting');
  asked.find((a) => a.slice === 1)!.resolve(ground('a1'));
  await settle();
  run(d, f, 0.05);
  expect(d.phase).toBe('panning');
  const next = f.current!;
  expect(next.g).toEqual(ground('a1'));
  expect(d.slice).toBe(1);
  run(d, f, PAN / 2);
  // halfway: the old far woods slid one way, the new forest and far woods coming from the other, fading in
  const side = Math.sign(next.view.offset[0]);
  expect(side).not.toBe(0);
  expect(Math.sign(first.back.offset[0])).toBe(-side);
  expect(Math.abs(next.view.offset[0])).toBeLessThan(SIDESTEP);
  expect(next.back.offset).toEqual(next.view.offset);
  expect(next.back.opacity).toBeGreaterThan(0);
  expect(next.back.opacity).toBeLessThan(1);
  expect(next.view.opacity).toBeGreaterThan(0.3);
  run(d, f, PAN / 2 + 0.1);
  expect(d.phase).toBe('growing');
  expect(f.dropped).toEqual([first]);
  expect(next.view).toMatchObject({ scale: 1, offset: [0, 0], opacity: 1 });
  expect(next.back).toMatchObject({ scale: 1, offset: [0, 0], opacity: 1 });
  // the next journey turns the other way
  d.moveOn();
  run(d, f, PASS + 0.1);
  asked.find((a) => a.slice === 2)!.resolve(ground('a2'));
  await settle();
  run(d, f, PAN / 2);
  expect(Math.sign(f.current!.view.offset[0])).toBe(-side);
});

test('an edit leaves at once, quicker; nothing is read while the typing goes on; the newest text wins, its slice 0', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  d.edit('ab');
  run(d, f, 0.05);
  expect(d.phase).toBe('passing');
  run(d, f, EDIT_PASS + 0.05);
  expect(d.phase).toBe('waiting');
  const before = asked.length;
  for (const s of ['abc', 'abcd', 'abcde']) {
    d.edit(s);
    run(d, f, EDIT_SETTLE / 2);
  }
  expect(asked.length).toBe(before);
  run(d, f, EDIT_SETTLE);
  expect(asked.at(-1)).toMatchObject({ src: 'abcde', slice: 0 });
  expect(asked.map((a) => a.src)).not.toContain('abcd');
  asked.at(-1)!.resolve(ground('abcde0'));
  await settle();
  run(d, f, 0.05);
  expect(d.phase).toBe('panning');
  expect(d.src).toBe('abcde');
  expect(d.slice).toBe(0);
});

test('an edit back to the text shown is no edit; a prefetched next slice is dropped for an edit', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  d.edit('a');
  run(d, f, 1);
  expect(d.phase).toBe('growing');
  f.current!.metrics.set('hyphae.coverage', PREFETCH);
  run(d, f, 0.1);
  expect(asked.map((a) => a.slice)).toEqual([1]);
  d.edit('b');
  run(d, f, EDIT_PASS + EDIT_SETTLE + 0.2);
  expect(asked.map((a) => [a.src, a.slice])).toEqual([
    ['a', 1],
    ['b', 0],
  ]);
  // the old prefetch arriving late changes nothing
  asked[0]!.resolve(ground('a1'));
  asked[1]!.resolve(ground('b0'));
  await settle();
  run(d, f, 0.05);
  expect(f.current!.g).toEqual(ground('b0'));
});

test('a next slice that fails to load brings the old forest back where it was', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.edit('b');
  run(d, f, EDIT_PASS + EDIT_SETTLE + 0.2);
  asked[0]!.reject(new Error('offline'));
  await settle();
  run(d, f, 0.05);
  expect(d.phase).toBe('panning');
  run(d, f, PAN + 0.1);
  expect(d.phase).toBe('growing');
  expect(f.dropped).toEqual([]);
  expect(f.current).toBe(first);
  expect(first.view).toMatchObject({ scale: 1, offset: [0, 0], opacity: 1 });
  expect(first.back).toMatchObject({ scale: 1, offset: [0, 0], opacity: 1 });
  expect(d.src).toBe('a');
});

test('reduced motion: nothing moves, the forests only fade', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', true);
  const first = f.current!;
  d.moveOn();
  run(d, f, PASS / 2);
  expect(first.view.scale).toBe(1);
  expect(first.view.opacity).toBeLessThan(1);
  run(d, f, PASS / 2 + 0.1);
  asked[0]!.resolve(ground('a1'));
  await settle();
  run(d, f, PAN / 2);
  const next = f.current!;
  expect(next.view.offset).toEqual([0, 0]);
  expect(first.back.offset).toEqual([0, 0]);
  expect(next.view.opacity).toBeGreaterThan(0);
  expect(next.view.opacity).toBeLessThan(1);
});
