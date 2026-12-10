// MYCELIUM_'s capture (src/modes/mycelium/capture/): its pure parts. What a capture saves comes back as it was, and
// goes on as it would have; the page's part (restoring a whole forest and drawing it) is checked by
// `bun scripts/capture.ts --repro`, which compares the frame it draws with the one captured.
import { expect, test } from 'bun:test';
import { hash, mulberry32, rng } from '../src/lang/rng';
import { decode, encode } from '../src/modes/mycelium/capture/codec';
import { readClimate, settled } from '../src/modes/mycelium/climate';
import { Fall } from '../src/modes/mycelium/fall';
import type { FallAir, FallState, Spawn } from '../src/modes/mycelium/fall';
import { Glints } from '../src/modes/mycelium/glints';
import type { GlintState } from '../src/modes/mycelium/glints';
import { readWords } from '../src/modes/mycelium/lexicon';
import { textOf, withText } from '../scripts/capture/png';

/** through the codec and JSON, as a capture stores it */
const through = <T>(v: T): T => decode<T>(JSON.parse(JSON.stringify(encode(v))));

test('rng gives mulberry32’s numbers, and goes on from its state as it was', () => {
  for (const seed of [0, 1, 7, -3, 0x9e3779b9, 2 ** 31 - 1]) {
    const a = mulberry32(seed);
    const b = rng(seed);
    for (let i = 0; i < 200; i++) expect(b()).toBe(a());
    const c = rng(b.state);
    for (let i = 0; i < 50; i++) expect(c()).toBe(a());
  }
});

test('the codec keeps typed arrays, Maps, Sets, NaN, the infinities, undefined, keys with $, and what was one object', () => {
  const shared = { day: 0.25, weather: { cloud: 0.5 } };
  const value = {
    f: new Float32Array([1.5, -2, Math.PI]),
    u: new Uint16Array([1, 65535]),
    m: new Map<unknown, unknown>([
      ['a', 1],
      [2, shared],
    ]),
    s: new Set(['x', 'y']),
    n: [NaN, Infinity, -Infinity, 0, -1.25],
    u2: undefined,
    $ref: 'not a reference',
    text: '🌲 under\u0000the spruces \ud800',
    a: shared,
    b: [shared],
  };
  const back = through(value);
  expect(back.f).toBeInstanceOf(Float32Array);
  expect([...back.f]).toEqual([...value.f]);
  expect([...back.u]).toEqual([1, 65535]);
  expect(back.m.get('a')).toBe(1);
  expect([...back.s]).toEqual(['x', 'y']);
  expect(back.n).toEqual([NaN, Infinity, -Infinity, 0, -1.25]);
  expect('u2' in back && back.u2 === undefined).toBe(true);
  expect(back.$ref).toBe('not a reference');
  expect(back.text).toBe(value.text);
  expect(back.a).toEqual(shared);
  // one object again: what the renderer and the director compare by identity
  expect(back.b[0]).toBe(back.a);
  expect(back.m.get(2)).toBe(back.a);
});

test('the codec refuses what isn’t plain data, saying where', () => {
  expect(() => encode({ slices: [{ draw: () => 1 }] })).toThrow('$.slices.0.draw');
  expect(() => encode({ at: new (class Mesh {})() })).toThrow('Mesh at $.at');
});

test('a PNG carries a capture’s text in an iTXt chunk and gives it back', () => {
  // a 1×1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const text = JSON.stringify({ src: '🍄 Pilze im Herbst\n'.repeat(500), lone: '\ud800' });
  const out = withText(png, 'mycelium-capture', text);
  expect(textOf(out, 'mycelium-capture')).toBe(text);
  expect(textOf(out, 'other')).toBeNull();
  expect(textOf(png, 'mycelium-capture')).toBeNull();
  // still ends with IEND
  expect(out.subarray(-8, -4).toString('latin1')).toBe('IEND');
});

const world = (src: string) => ({ words: readWords(src), stream: (name: string) => mulberry32(hash(src) ^ hash(name)) });
const floor = (x: number) => 40 * Math.sin(x / 300);
const spawns = (): Spawn[] =>
  [-1200, -400, 300, 1100].map((cx, i) => ({
    cx,
    cy: 900,
    left: 300,
    right: 340,
    ry: 160,
    round: 2,
    tree: i,
    kind: i,
    season: 2,
    depth: i / 3,
  }));

test('a fall saved and loaded falls on as the one it was saved from', () => {
  const air: FallAir = { ...settled(readClimate(world('autumn storm'), 2)), season: 2 };
  const steps = (f: Fall, a: FallAir, n: number) => {
    for (let i = 0; i < n; i++) {
      a.windTime += 1 / 30;
      f.step(1 / 30, a, floor);
    }
  };
  const f = new Fall();
  const own = spawns();
  f.reset(own, 5, air, floor, false);
  steps(f, air, 90);
  const saved = through<FallState>(f.save());
  const a2 = { ...air };
  steps(f, air, 120);
  const g = new Fall();
  g.load(saved, spawns(), floor);
  steps(g, a2, 120);
  expect(g.shed).toBe(f.shed);
  expect(g.leaves).toEqual(f.leaves);
});

test('glints saved and loaded glint as they would have', () => {
  const pieces = [
    { x: 0, y: 0, r: 40 },
    { x: 300, y: -50, r: 60 },
  ];
  const view = { x: 0, y: 0, hw: 200, hh: 120, aspect: 16 / 9 };
  const a = new Glints(pieces);
  let t = 0;
  const step = (g: Glints, n: number, from: number) => {
    for (let i = 0; i < n; i++) g.step(from + (i + 1) / 60, 1 / 60, view, i % 50 === 0 ? 2 : 0);
  };
  step(a, 200, t);
  t += 200 / 60;
  const saved = through<GlintState>(a.save());
  const b = new Glints(pieces);
  b.load(saved);
  step(a, 300, t);
  step(b, 300, t);
  const out = (g: Glints) => {
    const o = new Float32Array(4);
    g.write(t + 5, o);
    return [...o];
  };
  expect(out(a)[1]).toBeGreaterThan(2);
  expect(out(b)).toEqual(out(a));
});
