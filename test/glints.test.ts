// When buried treasure glints (glints.ts): once the camera has rested on it, then with the piano's strong chords,
// never two close together, never one off to the side or too small to see.
import { expect, test } from 'bun:test';
import { GLINT_ACCENT, GLINT_GAP, GLINT_SETTLE, Glints, NEVER } from '../src/modes/mycelium/glints';
import type { View } from '../src/modes/mycelium/layer';

const ON: View = { x: 100, y: -500, hw: 400, hh: 225, aspect: 16 / 9 };
const AWAY: View = { ...ON, x: 900 };
const FAR: View = { ...ON, hw: 2400, hh: 1350 };
/** the story's wide shots (zoom 0.6) */
const WIDE: View = { ...ON, hw: 1067, hh: 600 };
const DT = 1 / 60;

/** frames from `t0` for `secs`, `accent` on the frames it says; the times the piece glinted at */
function run(gl: Glints, t0: number, secs: number, view: View, accent: (t: number) => number = () => 0): number[] {
  const out = new Float32Array(2);
  const at: number[] = [];
  gl.write(t0, out);
  let count = out[1]!;
  for (let t = t0; t < t0 + secs; t += DT) {
    gl.step(t, DT, view, accent(t));
    gl.write(t, out);
    if (out[1]! > count) {
      count = out[1]!;
      at.push(t);
    }
  }
  return at;
}

test('a piece the camera rests on glints once it has been there a moment, and not again without the music', () => {
  const gl = new Glints([{ x: 110, y: -490, r: 60 }]);
  const at = run(gl, 0, 10, ON);
  expect(at.length).toBe(1);
  expect(at[0]!).toBeCloseTo(GLINT_SETTLE, 1);
});

test('off to the side, or too small in a wide view, it never glints', () => {
  for (const view of [AWAY, FAR]) expect(run(new Glints([{ x: 110, y: -490, r: 60 }]), 0, 10, view, () => 3)).toEqual([]);
});

test('zoomed out, even the biggest piece in the middle does not glint', () => {
  for (const r of [100, 200]) expect(run(new Glints([{ x: 110, y: -490, r }]), 0, 10, WIDE, () => 3)).toEqual([]);
});

test('strong chords make it glint again, GLINT_GAP apart at least; usual ones do not', () => {
  const gl = new Glints([{ x: 110, y: -490, r: 60 }]);
  run(gl, 0, 1, ON);
  // a chord every half second, strong or as usual
  const chord = (strong: boolean) => (t: number) => (Math.abs(t % 0.5) < DT / 2 ? (strong ? GLINT_ACCENT + 0.2 : 1) : 0);
  expect(run(gl, 1, 6, ON, chord(false))).toEqual([]);
  const at = run(gl, 7, 6, ON, chord(true));
  expect(at.length).toBeGreaterThan(2);
  for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(GLINT_GAP - 1e-6);
});

test('leaving and coming back: it glints again once it has rested there anew; a frame drawn twice steps once', () => {
  const gl = new Glints([{ x: 110, y: -490, r: 60 }]);
  run(gl, 0, 2, ON);
  run(gl, 2, 1, AWAY);
  expect(run(gl, 3, 2, ON).length).toBe(1);
  const out = new Float32Array(2);
  const twice = new Glints([{ x: 110, y: -490, r: 60 }]);
  for (let t = 0; t < GLINT_SETTLE - 0.1; t += DT) {
    twice.step(t, DT, ON, 0);
    twice.step(t, DT, ON, 0);
  }
  twice.write(1, out);
  expect(out[0]).toBe(NEVER);
});
