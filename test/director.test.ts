import { expect, test } from 'bun:test';
import {
  ARRIVE,
  Director,
  EDIT_LEAVE,
  EDIT_SETTLE,
  FROM,
  FULL_DWELL,
  HOLD,
  LEAVE,
  PAST,
  PREFETCH,
  STAY,
} from '../src/modes/mycelium/director';
import type { Forest, Load, Shown } from '../src/modes/mycelium/director';
import type { ClimatePush } from '../src/modes/mycelium/climate';
import type { Ground } from '../src/modes/mycelium/ground';

/** a slice as the director sees it: its view, its age, its net's coverage (set by the test) */
class FakeSlice implements Shown {
  view = { scale: 1, focus: [0, 0] as [number, number], offset: [0, 0] as [number, number], veil: 0, opacity: 1 };
  clock = { age: 0 };
  metrics = new Map<string, number>([['hyphae.coverage', 0]]);
  constructor(readonly g: Ground) {}
}

class FakeForest implements Forest<FakeSlice> {
  current: FakeSlice | null;
  slices: FakeSlice[] = [];
  dropped: FakeSlice[] = [];
  push: ClimatePush | null = null;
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

/** steps the director (and the slice's clock) by dt, n times */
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

test('moves on once the net is whole for FULL_DWELL and the slice shown STAY: leaving, fog, arriving, growing', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  first.metrics.set('hyphae.coverage', 1);
  run(d, f, FULL_DWELL - 0.5);
  expect(d.phase).toBe('growing');
  // whole long enough, but not shown STAY yet; then it leaves
  run(d, f, STAY - FULL_DWELL);
  expect(d.phase).toBe('growing');
  run(d, f, 0.6);
  expect(d.phase).toBe('leaving');
  // it zooms toward the camera's centre and thins into the fog; the climate's fog rises
  expect(first.view.focus).toEqual([120, -40]);
  run(d, f, LEAVE / 2);
  expect(first.view.scale).toBeGreaterThan(1);
  expect(first.view.veil).toBeGreaterThan(0);
  expect(f.push?.weight).toBe(1);
  run(d, f, LEAVE / 2 + 0.1);
  expect(d.phase).toBe('fog');
  expect(first.view.veil).toBe(1);
  expect(first.view.scale).toBeCloseTo(PAST, 5);
  // the fog waits for the next slice
  run(d, f, HOLD * 3);
  expect(d.phase).toBe('fog');
  asked.find((a) => a.slice === 1)!.resolve(ground('a1'));
  await settle();
  run(d, f, 0.1);
  expect(d.phase).toBe('arriving');
  expect(f.dropped).toEqual([first]);
  const next = f.current!;
  expect((next as FakeSlice).g).toEqual(ground('a1'));
  expect(next.view.veil).toBeGreaterThan(0.9);
  expect(next.view.scale).toBeGreaterThanOrEqual(FROM);
  expect(d.slice).toBe(1);
  run(d, f, ARRIVE + 0.1);
  expect(d.phase).toBe('growing');
  expect(next.view).toMatchObject({ scale: 1, veil: 0 });
  // the push is let go (the climate eases out of the fog)
  expect(f.push?.weight).toBe(0);
});

test('an edit leaves at once, quicker; the fog holds while the typing goes on; the newest text wins, its slice 0', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  d.edit('ab');
  run(d, f, 0.05);
  expect(d.phase).toBe('leaving');
  run(d, f, EDIT_LEAVE + 0.05);
  expect(d.phase).toBe('fog');
  // still typing: no text read while it changes
  const before = asked.length;
  for (const s of ['abc', 'abcd', 'abcde']) {
    d.edit(s);
    run(d, f, EDIT_SETTLE / 2);
  }
  expect(asked.length).toBe(before);
  run(d, f, EDIT_SETTLE);
  expect(asked.at(-1)!.src).toBe('abcde');
  expect(asked.at(-1)!.slice).toBe(0);
  expect(asked.map((a) => a.src)).not.toContain('abcd');
  asked.at(-1)!.resolve(ground('abcde0'));
  await settle();
  run(d, f, HOLD);
  expect(d.phase).toBe('arriving');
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
  run(d, f, EDIT_LEAVE + EDIT_SETTLE + 0.2);
  expect(asked.map((a) => [a.src, a.slice])).toEqual([
    ['a', 1],
    ['b', 0],
  ]);
  // the old prefetch arriving late changes nothing
  asked[0]!.resolve(ground('a1'));
  asked[1]!.resolve(ground('b0'));
  await settle();
  run(d, f, HOLD);
  expect((f.current as FakeSlice).g).toEqual(ground('b0'));
});

test('a next slice that fails to load brings the old one back out of the fog', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', false);
  const first = f.current!;
  d.edit('b');
  run(d, f, EDIT_LEAVE + EDIT_SETTLE + 0.2);
  asked[0]!.reject(new Error('offline'));
  await settle();
  run(d, f, HOLD);
  expect(d.phase).toBe('arriving');
  expect(f.dropped).toEqual([]);
  run(d, f, ARRIVE + 0.1);
  expect(d.phase).toBe('growing');
  expect(f.current).toBe(first);
  expect(first.view).toMatchObject({ scale: 1, veil: 0 });
  expect(d.src).toBe('a');
});

test('reduced motion: nothing zooms, the slices only fade through the fog', async () => {
  const f = new FakeForest(ground('a0'));
  const { asked, load } = loader();
  const d = new Director(f, load, 'a', true);
  const first = f.current!;
  first.metrics.set('hyphae.coverage', 1);
  run(d, f, STAY + 0.1);
  expect(d.phase).toBe('leaving');
  run(d, f, LEAVE + 0.1);
  expect(first.view.scale).toBe(1);
  expect(first.view.veil).toBe(1);
  asked[0]!.resolve(ground('a1'));
  await settle();
  run(d, f, HOLD);
  expect(f.current!.view.scale).toBe(1);
  run(d, f, ARRIVE / 2);
  expect(f.current!.view.scale).toBe(1);
  expect(f.current!.view.veil).toBeGreaterThan(0);
  expect(f.current!.view.veil).toBeLessThan(1);
});
