// Seeded randomness shared by every mode: the same text always gives the same result.

/** FNV-1a: text -> 32-bit seed */
export function hash(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** small, fast PRNG: seed -> () => [0, 1) */
export function mulberry32(a: number): () => number {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** mulberry32 whose state can be read and set again (MYCELIUM_'s capture saves it): the same numbers as
 * mulberry32(a) */
export interface Rng {
  (): number;
  state: number;
}

export function rng(a: number): Rng {
  const r = (() => {
    const s = (r.state = (r.state + 0x6d2b79f5) | 0);
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  r.state = a | 0;
  return r;
}
