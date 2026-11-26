import { expect, test } from 'bun:test';
import { mulberry32 } from '../src/lang/rng';
import { heightAt, readGround } from '../src/modes/mycelium/ground';
import { CAP_FLOATS, CAP_SIZES, MITER_LIMIT, POINT_FLOATS, RIBBON_FLOATS, RIBBON_SIZES, Ribbons } from '../src/modes/mycelium/ribbon';

const flat = { waves: [], bumps: [] };
const ground = readGround('roots and hyphae under the moss');
const other = readGround('a mole digs, the worms flee');

/** vertex k of r: where it is, its offset from the centre line, what it says across and along, its radius, depth */
function vert(r: Ribbons, k: number) {
  const v = r.verts;
  const o = k * r.stride;
  return { x: v[o]!, y: v[o + 1]!, ox: v[o + 2]!, oy: v[o + 3]!, across: v[o + 4]!, along: v[o + 5]!, radius: v[o + 6]!, depth: v[o + 7]! };
}

/** triangles drawn turning the other way than the ribbon's (counter-clockwise): folded over */
function folds(r: Ribbons): number {
  const v = r.verts;
  const S = r.stride;
  let n = 0;
  for (let i = 0; i < r.triCount; i += 3) {
    const [a, b, c] = [r.tris[i]! * S, r.tris[i + 1]! * S, r.tris[i + 2]! * S];
    const area = (v[b]! - v[a]!) * (v[c + 1]! - v[a + 1]!) - (v[b + 1]! - v[a + 1]!) * (v[c]! - v[a]!);
    if (area > 1e-4) n++;
  }
  return n;
}

/** a wandering line: `n` points (x, depth, radius, then `extra` floats) from (x, depth), turning up to `turn` a step */
function walk(rnd: () => number, n: number, x: number, d: number, turn: number, extra = 0, step = [3, 9]): number[] {
  const pts: number[] = [];
  let a = rnd() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    pts.push(x, d, 1 + rnd() * 8);
    for (let e = 0; e < extra; e++) pts.push(rnd());
    a += (rnd() - 0.5) * turn;
    const s = step[0]! + rnd() * (step[1]! - step[0]!);
    x += Math.cos(a) * s;
    d += Math.sin(a) * s;
  }
  return pts;
}

const finite = (r: Ribbons) => r.verts.subarray(0, r.vertexCount * r.stride).every(Number.isFinite);

test('the layout: the attributes cover the fixed floats, then the ends with caps, then the extra ones', () => {
  expect(RIBBON_SIZES.reduce((s, n) => s + n, 0)).toBe(RIBBON_FLOATS);
  expect(CAP_SIZES.reduce((s, n) => s + n, 0)).toBe(CAP_FLOATS);
  const r = new Ribbons(10, 2, { extra: 3 });
  expect([r.stride, r.extraAt, r.pointStride]).toEqual([RIBBON_FLOATS + 3, RIBBON_FLOATS, POINT_FLOATS + 3]);
  expect(r.sizes).toEqual([...RIBBON_SIZES]);
  const c = new Ribbons(10, 2, { extra: 3, caps: true });
  expect([c.stride, c.extraAt]).toEqual([RIBBON_FLOATS + CAP_FLOATS + 3, RIBBON_FLOATS + CAP_FLOATS]);
  expect(c.sizes).toEqual([...RIBBON_SIZES, ...CAP_SIZES]);
});

test('a straight line: each pair at ∓(radius · widen + pad) along its normal, first on its right', () => {
  // on a flat floor at y = 0: x + 5, depth + 3 a step runs (5, -3) in the world
  const pts: number[] = [];
  for (let i = 0; i < 12; i++) pts.push(i * 5, 100 + i * 3, 2 + i * 0.5);
  const r = new Ribbons(12, 1);
  r.add(flat, pts, 0, 12, { widen: 2.5, pad: 4 });
  const l = Math.hypot(5, 3);
  const [nx, ny] = [3 / l, 5 / l]; // left of (5, -3)
  for (let i = 0; i < 12; i++) {
    const half = (2 + i * 0.5) * 2.5 + 4;
    for (const [k, side] of [
      [2 * i, -1],
      [2 * i + 1, 1],
    ] as const) {
      const p = vert(r, k);
      expect(p.ox).toBeCloseTo(side * half * nx, 4);
      expect(p.oy).toBeCloseTo(side * half * ny, 4);
      expect(p.x - p.ox).toBeCloseTo(i * 5, 4);
      expect(p.y - p.oy).toBeCloseTo(-(100 + i * 3), 4);
      expect(p.across).toBeCloseTo(side * half, 4);
      expect(p.radius).toBeCloseTo(2 + i * 0.5, 5);
    }
  }
  expect(folds(r)).toBe(0);
  expect(r.triCount).toBe(6 * 11);
  expect(r.edgeCount).toBe(8 * 11 + 2);
});

test('world y follows heightAt: every centre at the floor minus its depth, every vertex knows its own depth', () => {
  const rnd = mulberry32(5);
  const r = new Ribbons(4000, 40);
  for (let l = 0; l < 40; l++) r.add(ground, walk(rnd, 100, -1800 + rnd() * 3600, 60 + rnd() * 500, 0.6), 0, 100, { widen: 2, pad: 6 });
  let worst = 0;
  for (let k = 0; k < r.vertexCount; k++) {
    const p = vert(r, k);
    worst = Math.max(worst, Math.abs(p.depth - (heightAt(ground, p.x) - p.y)));
  }
  // the centres: x and depth as given
  const pts = walk(mulberry32(9), 50, 0, 200, 0.8);
  const c = new Ribbons(50, 1);
  c.add(ground, pts, 0, 50, { widen: 1, pad: 3 });
  for (let i = 0; i < 50; i++) {
    const p = vert(c, 2 * i);
    const [x, y] = [p.x - p.ox, p.y - p.oy];
    expect(x).toBeCloseTo(pts[i * 3]!, 2);
    worst = Math.max(worst, Math.abs(y - (heightAt(ground, x) - pts[i * 3 + 1]!)));
  }
  // the floor sampled every 2 units, float32 positions around ±2000
  expect(worst).toBeLessThan(0.01);
});

test('mitred bends: each edge stays half a width from both segments, never past the mitre limit', () => {
  // a line turning 30°, 50°, 70°, … either way, segments much longer than the ribbon is wide
  const pts = [0, 300, 4];
  let [x, d, a] = [0, 300, 0];
  for (let i = 1; i < 9; i++) {
    a += ((i % 2 ? 1 : -1) * ((10 + 20 * i) * Math.PI)) / 180;
    x += Math.cos(a) * 60;
    d += Math.sin(a) * 60;
    pts.push(x, d, 4);
  }
  const r = new Ribbons(9, 1);
  r.add(flat, pts, 0, 9, { widen: 2, pad: 2 });
  const half = 10;
  for (let i = 1; i < 8; i++) {
    const c = (k: number) => [pts[k * 3]!, -pts[k * 3 + 1]!] as const;
    const [p0, p1, p2] = [c(i - 1), c(i), c(i + 1)];
    const n = (a: readonly number[], b: readonly number[]) => {
      const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
      return [-(b[1]! - a[1]!) / l, (b[0]! - a[0]!) / l];
    };
    const [n1, n2] = [n(p0, p1), n(p1, p2)];
    const turn = Math.acos(n1[0]! * n2[0]! + n1[1]! * n2[1]!);
    for (const [k, side] of [
      [2 * i, -1],
      [2 * i + 1, 1],
    ] as const) {
      const p = vert(r, k);
      const m = Math.hypot(p.ox, p.oy);
      expect(m).toBeLessThanOrEqual(MITER_LIMIT * half + 1e-4);
      if (Math.cos(turn / 2) >= 1 / MITER_LIMIT) {
        // within the limit: the edge is exactly half a width out from both segments
        expect(p.ox * n1[0]! + p.oy * n1[1]!).toBeCloseTo(side * half, 3);
        expect(p.ox * n2[0]! + p.oy * n2[1]!).toBeCloseTo(side * half, 3);
      }
    }
  }
  expect(folds(r)).toBe(0);
});

test('path length: monotone, the polyline’s length in the world, from along0; duplicates add nothing', () => {
  const rnd = mulberry32(11);
  const pts = walk(rnd, 80, 100, 250, 0.9);
  // a few points repeated
  for (const i of [10, 11, 40]) pts.splice(i * 3, 0, pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
  const n = pts.length / 3;
  const r = new Ribbons(n, 1);
  r.add(ground, pts, 0, n, { widen: 1.5, pad: 3 }, n, 125);
  let len = 125;
  let last = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = vert(r, 2 * i);
    const b = vert(r, 2 * i + 1);
    expect(a.along).toBe(b.along);
    expect(a.along).toBeGreaterThanOrEqual(last);
    last = a.along;
    if (i) {
      const [x0, y0] = [pts[i * 3 - 3]!, heightAt(ground, pts[i * 3 - 3]!) - pts[i * 3 - 2]!];
      const [x1, y1] = [pts[i * 3]!, heightAt(ground, pts[i * 3]!) - pts[i * 3 + 1]!];
      len += Math.hypot(x1 - x0, y1 - y0);
    }
    expect(a.along).toBeCloseTo(len, 1);
  }
});

test('sharp turns: no spike past the mitre limit; no fold where the line bends wider than its radius', () => {
  // every case bends tighter than its ribbon is wide (radius × 4 or 15 + 2), never tighter than its own radius
  const cases: Record<string, number[]> = {};
  const zig: number[] = [];
  for (let i = 0; i < 20; i++) zig.push(i * 2.6, 100 + (i % 2) * 9.6, 4);
  cases['zigzag, 150° turns'] = zig;
  const spiral: number[] = [];
  for (let i = 0; i < 50; i++) {
    const rad = 32 - i * 0.4;
    spiral.push(Math.cos(i * 0.4) * rad, 300 + Math.sin(i * 0.4) * rad, 8);
  }
  cases['a spiral'] = spiral;
  cases['a right angle'] = [0, 100, 5, 10, 100, 5, 20, 100, 5, 20, 110, 5, 20, 120, 5];
  const rnd = mulberry32(3);
  for (let i = 0; i < 20; i++) {
    // a fine strand turning up to 70° a step
    const pts = walk(rnd, 100, 0, 300, 2.5);
    for (let k = 2; k < pts.length; k += 3) pts[k] = 0.5 + (pts[k]! % 1.5);
    cases[`a wild walk ${i}`] = pts;
  }
  for (const [name, pts] of Object.entries(cases)) {
    for (const widen of [1, 4, 15]) {
      for (const caps of [false, true]) {
        const n = pts.length / 3;
        const r = new Ribbons(n, 1, { caps });
        r.add(flat, pts, 0, n, { widen, pad: 2 });
        expect([name, widen, caps, folds(r)]).toEqual([name, widen, caps, 0]);
        for (let k = 0; k < r.vertexCount; k++) {
          const p = vert(r, k);
          const half = p.radius * widen + 2;
          expect(Math.hypot(p.ox, p.oy)).toBeLessThanOrEqual(MITER_LIMIT * half * (1 + 1e-5) + 1e-4);
          expect(Math.abs(p.across)).toBeLessThanOrEqual(half * (1 + 1e-5) + 1e-4);
        }
      }
    }
  }
  // bent tighter than its own radius (a fat root round a hairpin): it may fold there, but the line itself stays
  // covered: no vertex closer to it than its radius
  const fat = [0, 100, 12, 10, 100, 12, 20, 100, 12, 20, 110, 12, 20, 120, 12];
  const f = new Ribbons(5, 1);
  f.add(flat, fat, 0, 5, { widen: 3, pad: 2 });
  for (let k = 0; k < f.vertexCount; k++) expect(Math.abs(vert(f, k).across)).toBeGreaterThanOrEqual(12 - 1e-4);
  // turning right back folds the ribbon over itself, whatever the builder does; it stays bounded and a number
  const back = [0, 100, 5, 10, 100, 5, 20, 100, 5, 10, 100, 5, 0, 100, 5];
  const r = new Ribbons(5, 1);
  r.add(flat, back, 0, 5, { widen: 3, pad: 2 });
  expect(finite(r)).toBe(true);
  for (let k = 0; k < r.vertexCount; k++) expect(Math.hypot(vert(r, k).ox, vert(r, k).oy)).toBeLessThanOrEqual(MITER_LIMIT * 17);
});

test('degenerate lines neither throw nor make NaN', () => {
  const N = NaN;
  const cases: [string, number[], number?][] = [
    ['no points', []],
    ['one point', [5, 100, 3]],
    ['two in one place', [5, 100, 3, 5, 100, 3]],
    ['all in one place', [5, 100, 3, 5, 100, 3, 5, 100, 3, 5, 100, 3]],
    ['duplicates inside', [0, 100, 3, 10, 100, 3, 10, 100, 3, 10, 100, 3, 20, 110, 3]],
    ['duplicates first', [0, 100, 3, 0, 100, 3, 10, 120, 3]],
    ['radius NaN', [0, 100, N, 10, 100, 3, 20, 100, N]],
    ['radius 0, negative, infinite', [0, 100, 0, 10, 100, -4, 20, 100, Infinity]],
    ['x NaN', [N, 100, 3, 10, 100, 3, N, 120, 3, 30, 100, 3]],
    ['depth NaN and infinite', [0, N, 3, 10, 100, 3, 20, Infinity, 3, 30, -Infinity, 3]],
    ['above the floor', [0, -50, 3, 10, -80, 3]],
    ['more counted than given', [0, 100, 3, 10, 100, 3], 7],
  ];
  for (const caps of [false, true]) {
    for (const [name, pts, count] of cases) {
      for (const reach of [
        { widen: 2, pad: 3 },
        { widen: 0, pad: 0 },
        { widen: NaN, pad: -1 },
      ]) {
        const r = new Ribbons(8, 2, { caps, extra: 1 });
        const withExtra = pts.flatMap((v, i) => (i % 3 === 2 ? [v, 0.5] : [v]));
        expect(() => r.add(ground, withExtra, 0, count ?? pts.length / 3, reach)).not.toThrow();
        expect(() => r.add(ground, withExtra, 5, 3, reach)).not.toThrow();
        expect([name, caps, finite(r)]).toEqual([name, caps, true]);
        expect([name, caps, folds(r)]).toEqual([name, caps, 0]);
      }
    }
  }
  // one point is a dot with caps, nothing without
  const dot = new Ribbons(1, 1, { caps: true });
  dot.add(flat, [0, 100, 4], 0, 1, { widen: 1, pad: 0 });
  expect([vert(dot, 0).along, vert(dot, 4).along]).toEqual([-4, 4]);
  expect(Math.abs(vert(dot, 4).x - vert(dot, 0).x)).toBeCloseTo(8, 5);
});

test('a range update writes one line as a full rebuild would, and leaves the others alone', () => {
  const rnd = mulberry32(21);
  const a = walk(rnd, 40, -500, 200, 0.5, 2);
  const b = walk(rnd, 60, 0, 300, 0.7, 2);
  const c = walk(rnd, 30, 500, 150, 0.5, 2);
  for (const caps of [false, true]) {
    const r = new Ribbons(200, 3, { caps, extra: 2 });
    const reach = { widen: 2, pad: 5 };
    r.add(ground, a, 0, 40, reach);
    const mid = r.add(ground, b, 0, 10, reach, 60, 30);
    r.add(ground, c, 0, 30, reach);
    r.clean();
    const before = r.verts.slice();
    // the middle line grows to 45 points
    r.set(mid, ground, b, 0, 45, 30);
    const fresh = new Ribbons(200, 3, { caps, extra: 2 });
    fresh.add(ground, a, 0, 40, reach);
    fresh.add(ground, b, 0, 45, reach, 60, 30);
    fresh.add(ground, c, 0, 30, reach);
    expect(Array.from(r.verts)).toEqual(Array.from(fresh.verts));
    expect(Array.from(r.tris.subarray(0, r.triCount))).toEqual(Array.from(fresh.tris.subarray(0, fresh.triCount)));
    expect(Array.from(r.edges.subarray(0, r.edgeCount))).toEqual(Array.from(fresh.edges.subarray(0, fresh.edgeCount)));
    // written: the middle line's vertices only; the others' floats as they were
    const pairsA = 40 + (caps ? 2 : 0);
    const pairsB = 60 + (caps ? 2 : 0);
    expect([r.dirtyLo, r.dirtyHi]).toEqual([2 * pairsA * r.stride, 2 * (pairsA + pairsB) * r.stride]);
    expect(Array.from(r.verts.subarray(0, r.dirtyLo))).toEqual(Array.from(before.subarray(0, r.dirtyLo)));
    expect(Array.from(r.verts.subarray(r.dirtyHi))).toEqual(Array.from(before.subarray(r.dirtyHi)));
    expect(r.triLo >= r.trisOf(mid)[0] || r.triLo === Infinity).toBe(true);
    // its room past the points has no area
    const [t0, tn] = r.trisOf(mid);
    expect(tn).toBe(6 * (pairsB - 1));
    expect(t0).toBe(6 * (pairsA - 1));
  }
});

test('refloor lays every line on another floor as a build there would', () => {
  const rnd = mulberry32(8);
  const lines = [walk(rnd, 50, -900, 200, 0.6, 1), walk(rnd, 70, 300, 400, 0.6, 1)];
  const r = new Ribbons(200, 4, { extra: 1, caps: true });
  for (const l of lines) r.add(ground, l, 0, l.length / 4, { widen: 3, pad: 4 });
  r.refloor(other);
  const fresh = new Ribbons(200, 4, { extra: 1, caps: true });
  for (const l of lines) fresh.add(other, l, 0, l.length / 4, { widen: 3, pad: 4 });
  expect(Array.from(r.verts)).toEqual(Array.from(fresh.verts));
  expect(Array.from(r.tris)).toEqual(Array.from(fresh.tris));
});

test('rebuilding allocates nothing: the same arrays, written in place, the same bytes for the same lines', () => {
  const rnd = mulberry32(13);
  const lines = Array.from({ length: 8 }, () => walk(rnd, 40, -1500 + rnd() * 3000, 100 + rnd() * 400, 0.8, 2));
  const r = new Ribbons(400, 10, { extra: 2, caps: true });
  const arrays = [r.verts, r.tris, r.edges];
  const build = (g: typeof ground) => {
    r.clear();
    for (const l of lines) r.add(g, l, 0, 40, { widen: 2, pad: 3 });
  };
  build(ground);
  const first = r.verts.slice();
  build(other);
  r.set(3, other, lines[3]!, 0, 20);
  r.refloor(ground);
  build(ground);
  expect([r.verts, r.tris, r.edges]).toEqual(arrays);
  expect(r.verts.buffer).toBe(arrays[0]!.buffer as ArrayBuffer);
  expect(Array.from(r.verts)).toEqual(Array.from(first));
});

test('the extra floats: both vertices of a point carry them, caps their end’s; with caps every vertex the ends', () => {
  const pts = [0, 100, 3, 0.25, 7, 10, 100, 3, 0.5, 8, 20, 105, 3, 0.75, 9];
  const r = new Ribbons(3, 1, { extra: 2, caps: true });
  r.add(flat, pts, 0, 3, { widen: 1, pad: 1 }, 3, 2);
  const extra = (k: number) => [r.verts[k * r.stride + r.extraAt]!, r.verts[k * r.stride + r.extraAt + 1]!];
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(extra)).toEqual([
    [0.25, 7],
    [0.25, 7],
    [0.25, 7],
    [0.25, 7],
    [0.5, 8],
    [0.5, 8],
    [0.75, 9],
    [0.75, 9],
    [0.75, 9],
    [0.75, 9],
  ]);
  // the caps half a width past the ends, along below the start and past the end; the ends on every vertex
  const end = 2 + 10 + Math.hypot(10, 5);
  expect(vert(r, 0).along).toBeCloseTo(2 - 4, 5);
  expect(vert(r, 9).along).toBeCloseTo(end + 4, 4);
  for (let k = 0; k < 10; k++) {
    expect(r.verts[k * r.stride + RIBBON_FLOATS]).toBeCloseTo(2, 5);
    expect(r.verts[k * r.stride + RIBBON_FLOATS + 1]).toBeCloseTo(end, 4);
  }
});

test('full: a line that does not fit is left out, the others stay; past 16-bit indices it will not build', () => {
  const r = new Ribbons(10, 2);
  const pts = walk(mulberry32(1), 8, 0, 100, 0.3);
  expect(r.add(flat, pts, 0, 6, { widen: 1, pad: 1 })).toBe(0);
  const kept = r.verts.slice();
  expect(r.add(flat, pts, 0, 6, { widen: 1, pad: 1 })).toBe(-1);
  expect(r.add(flat, pts, 0, 4, { widen: 1, pad: 1 })).toBe(1);
  expect(r.add(flat, pts, 0, 1, { widen: 1, pad: 1 })).toBe(-1);
  expect(Array.from(r.verts.subarray(0, 12 * r.stride))).toEqual(Array.from(kept.subarray(0, 12 * r.stride)));
  expect(() => new Ribbons(32768, 1)).not.toThrow();
  expect(() => new Ribbons(32769, 1)).toThrow(RangeError);
  expect(() => new Ribbons(32000, 1000, { caps: true })).toThrow(RangeError);
});

test('rebuild cost: an 08-sized net of roots and hyphae once a forest, 18’s worms every frame within 0.3 ms', () => {
  const rnd = mulberry32(17);
  // 08: roots 12000 points (ROOT_POINTS) in 400 lines, radius, widened for their shadow; hyphae 30000 points
  // (HYPHAE_POINTS) in 1500 strands, birth, seed, link
  const roots = new Float32Array(walk(rnd, 12000, 0, 300, 0.3));
  const hyphae = new Float32Array(walk(rnd, 30000, 0, 300, 0.4, 3, [6, 6]));
  for (let i = 0; i < 12000; i++) roots[i * 3] = ((roots[i * 3]! + 1e5) % 3600) - 1800;
  for (let i = 0; i < 30000; i++) hyphae[i * 6] = ((hyphae[i * 6]! + 1e5) % 3600) - 1800;
  const R = new Ribbons(12000, 400);
  const H = new Ribbons(30000, 1500, { extra: 3 });
  const net = () => {
    R.clear();
    H.clear();
    for (let l = 0; l < 400; l++) R.add(ground, roots, l * 30, 30, { widen: 3, pad: 4 });
    for (let l = 0; l < 1500; l++) H.add(ground, hyphae, l * 20, 20, { widen: 1, pad: 7 });
  };
  // 18: 10 burrows of 96 points and 5 worms of a 44-point spine, both with rounded ends, 4 floats of their own; each
  // frame every burrow and worm written again (they crawl, the burrows fill)
  const burrows = Array.from(
    { length: 10 },
    () => new Float32Array(walk(rnd, 96, -1500 + rnd() * 3000, 200 + rnd() * 300, 0.3, 4, [6, 6])),
  );
  const spines = Array.from({ length: 5 }, () => new Float32Array(walk(rnd, 44, -1500 + rnd() * 3000, 200, 0.2, 4, [2, 2])));
  const W = new Ribbons(10 * 96 + 5 * 44, 15, { extra: 4, caps: true });
  for (const b of burrows) W.add(ground, b, 0, 96, { widen: 2.1, pad: 0 });
  for (const s of spines) W.add(ground, s, 0, 44, { widen: 1.7, pad: 1.5 });
  const frame = () => {
    for (let i = 0; i < 10; i++) W.set(i, ground, burrows[i]!, 0, 96);
    for (let i = 0; i < 5; i++) {
      const s = spines[i]!;
      s[0] += 0.01; // it crawled
      W.set(10 + i, ground, s, 0, 44);
    }
  };
  const time = (f: () => void, n: number) => {
    for (let i = 0; i < Math.min(n, 20); i++) f();
    const t = performance.now();
    for (let i = 0; i < n; i++) f();
    return (performance.now() - t) / n;
  };
  const netMs = time(net, 20);
  const refloorMs = time(() => {
    R.refloor(ground);
    H.refloor(ground);
  }, 20);
  const wormMs = time(frame, 400);
  console.log(
    `ribbons: 08 net (${R.vertexCount + H.vertexCount} vertices) built in ${netMs.toFixed(2)} ms, refloored in ${refloorMs.toFixed(2)} ms; ` +
      `18 worms (${W.vertexCount} vertices) a frame in ${wormMs.toFixed(3)} ms`,
  );
  expect(wormMs).toBeLessThan(0.3);
  expect(netMs).toBeLessThan(30);
});
