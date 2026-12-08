// What grows out of MYCELIUM_'s moss: clumps of the library's plants (ferns, grasses,
// bilberry, bramble, heather, holly, a young spruce, wood sorrel…) along the floor and a few on the hill behind, and
// mushrooms where the mycelium comes up under the moss (hyphae.ts: rises). A mushroom comes up once the strand under
// it has reached the moss, opens, stands, rots and comes back somewhere near: the net fruiting. Pure and DOM-free:
// where everything stands is read once per slice (world.ts: PLANTS, MUSHROOMS); how it sways, how far it has browned
// with the season and where a mushroom is in its life are worked out as it is drawn (layers/growth.ts, growth.vert,
// lifeAt).
import { frames, sequences } from './assets/manifest.json';
import { ramp } from './ease';
import { heightAt, ridgeAt } from './ground';
import type { Terrain } from './ground';
import type { Surface } from './space';
import type { Tree } from './trees';

export type GrowthFrame = keyof typeof frames;

export interface Plant {
  /** the picture in the plants atlas */
  frame: GrowthFrame;
  /** where its foot stands: x in the world; on the hill behind the floor or on the floor itself */
  x: number;
  hill: boolean;
  /** times its size in the library, mirrored, leaning (radians, counter-clockwise) */
  scale: number;
  flip: boolean;
  tilt: number;
  /** how far the wind bends its top (0 a stiff holly … 1 a grass), and its own phase in the wind */
  sway: number;
  phase: number;
  /** how far it browns with the season (0 an evergreen … about 1 a grass), and whether it is gone in winter */
  turns: number;
  summer: boolean;
}

export interface Shroom {
  /** an index into SHROOMS */
  kind: number;
  /** the place the net comes up at that it fruits from: its index in the hyphae's rises */
  rise: number;
  /** where it first comes up; each life after that a little to the side (lifeAt) */
  x: number;
  scale: number;
  flip: boolean;
  /** how deep in the moss its foot stands: a share of the moss's depth there (MOSS_DEEP), some at the front of the
   * carpet, some further in, the moss in front covering its foot (layers/growth.ts) */
  deep: number;
  /** seconds into its slice's life that its first life starts (after the net has reached the moss under it), and
   * how long it stands grown */
  delay: number;
  hold: number;
  /** its own random stream for its later lives */
  seed: number;
}

/** at most this many plants and mushrooms (the layer's buffers hold this many) */
export const PLANTS_MAX = 140;
export const SHROOMS_MAX = 40;

/** a plant of the library: its frame, how much larger it is drawn, how it sways, how far it browns in autumn, whether
 * it is gone in winter */
interface Kind {
  frame: GrowthFrame;
  size: [number, number];
  sway: number;
  turns: number;
  summer: boolean;
}

const K = (frame: GrowthFrame, size: [number, number], sway: number, turns: number, summer = false): Kind => ({
  frame,
  size,
  sway,
  turns,
  summer,
});

/** clumps of plants that grow together; a clump takes its plants from one of these */
const CLUMPS: Kind[][] = [
  // a fern brake: the big fern, single fronds, an unrolling fiddlehead, wood sorrel at their feet
  [
    K('bushes/02', [1.25, 1.6], 0.55, 1),
    K('plants/03', [1.5, 1.9], 0.7, 1),
    K('plants/04', [1.2, 1.45], 0.4, 1, true),
    K('plants/06', [1, 1.2], 0.3, 0.6),
    K('plants/05', [1, 1.15], 0.3, 0.6),
  ],
  // grasses and rushes, a horsetail
  [
    K('plants/08', [1.3, 1.7], 1, 1),
    K('plants/02', [1.2, 1.5], 0.9, 1),
    K('plants/00', [1.2, 1.5], 1, 1),
    K('plants/01', [1.2, 1.5], 1, 1),
    K('plants/10', [1.3, 1.6], 0.5, 1, true),
  ],
  // the shrubs: bilberry, bramble, heather, now and then holly or a young spruce
  [
    K('bushes/00', [0.85, 1.1], 0.35, 0.8),
    K('bushes/01', [0.9, 1.15], 0.35, 0.45),
    K('bushes/07', [0.9, 1.1], 0.3, 0.2),
    K('bushes/03', [0.85, 1.15], 0.18, 0),
    K('bushes/04', [1, 1.35], 0.25, 0),
  ],
  // the litter of the floor: a mossy stump with ferns, a seedling, sorrel, a dandelion, bare twigs, an anemone
  [
    K('bushes/06', [0.95, 1.2], 0.12, 0.3),
    K('plants/09', [1.1, 1.35], 0.5, 1),
    K('plants/06', [1, 1.2], 0.3, 0.6),
    K('plants/07', [1, 1.2], 0.25, 0.7, true),
    K('bushes/05', [0.9, 1.15], 0.2, 0),
    K('plants/11', [1.05, 1.25], 0.6, 1, true),
  ],
];

/** frames of the library's life sequences left out, each a step back as it grows: the inkcap's 04 has its cap flared
 * open at the rim, 05 closed again (its sides would open, then close); the amethyst's 06 a
 * smaller, upturned cap between two domed ones; the corkscrew's 04 a wide loop between two tight ones; the bonnets' 01
 * two buttons after three */
const SKIP: readonly string[] = ['life-inkcap/04', 'life-amethyst/06', 'life-corkscrew/04', 'life-bonnets/01'];

/** how much less often than the wood's own a made-up kind fruits (`rare`): a troop of one now and then, about one
 * forest in four */
export const RARE = 0.04;

/** the mushrooms: their life sequences in the mushrooms atlas (grow: button to open cap; decay: open cap to rot), how
 * much larger they are drawn, how many stand in a troop at most, how likely each fruits in the seasons (summer,
 * turning, autumn's peak, winter), and whether it is made up (`rare`: RARE as likely). Every frame carries its view
 * units a texel (`s`), so the sizes are the kinds' own however many texels their pictures have */
export const SHROOMS = [
  { name: 'amanita', size: [1.3, 1.7], troop: 3, seasons: [0.3, 1, 1, 0], rare: false },
  { name: 'porcini', size: [1.4, 1.8], troop: 3, seasons: [0.6, 1, 0.8, 0], rare: false },
  { name: 'parasol', size: [1.15, 1.45], troop: 2, seasons: [0.4, 1, 0.6, 0], rare: false },
  { name: 'inkcap', size: [1.5, 1.9], troop: 4, seasons: [0.5, 1, 1, 0.5], rare: false },
  { name: 'bonnets', size: [1.7, 2.1], troop: 2, seasons: [0.4, 1, 1, 0.7], rare: false },
  { name: 'ghost', size: [1.8, 2.2], troop: 2, seasons: [0.3, 1, 1, 0.4], rare: false },
  // the amethyst deceiver and the chanterelle (the library's imports)
  { name: 'amethyst', size: [1.6, 2], troop: 4, seasons: [0.3, 1, 1, 0.2], rare: false },
  { name: 'chanterelle', size: [1.6, 2], troop: 3, seasons: [0.8, 1, 0.6, 0], rare: false },
  // made up: a corkscrew that uncoils, one with an eye that opens, a jellyfish with trailing threads, a pagoda of caps,
  // a skull, a unicorn's horn
  { name: 'corkscrew', size: [1.4, 1.7], troop: 2, seasons: [0.5, 1, 1, 0.3], rare: true },
  { name: 'eye', size: [1.5, 1.8], troop: 1, seasons: [0.5, 1, 1, 0.3], rare: true },
  { name: 'jellyfish', size: [1.5, 1.8], troop: 2, seasons: [0.5, 1, 1, 0.3], rare: true },
  { name: 'pagoda', size: [1.25, 1.5], troop: 1, seasons: [0.5, 1, 1, 0.3], rare: true },
  { name: 'skull', size: [1.6, 1.9], troop: 1, seasons: [0.3, 1, 1, 0.5], rare: true },
  { name: 'unicorn', size: [1.4, 1.7], troop: 1, seasons: [0.6, 1, 0.8, 0.2], rare: true },
].map((s) => {
  const grow = (sequences[`life-${s.name}.grow` as keyof typeof sequences] as GrowthFrame[]).filter((f) => !SKIP.includes(f));
  const decay = sequences[`life-${s.name}.decay` as keyof typeof sequences] as GrowthFrame[];
  return { ...s, size: s.size as [number, number], grow, decay, reach: reachOf([...grow, ...decay]) };
});

/** how far a picture of these frames reaches either side of its foot at scale 1 (view units): its widest frame's
 * wider side, a mirrored one either way */
function reachOf(life: readonly GrowthFrame[]): number {
  return Math.max(...life.map((f) => Math.max(frames[f].ax, frames[f].w - frames[f].ax) * frames[f].s));
}

/** how likely a place where the net comes up fruits, by season (summer, turning, autumn's peak, winter): the wood
 * fruits most in autumn, hardly in winter */
const FRUITS = [0.5, 0.9, 1, 0.3];
/** but every forest has at least this many troops, whatever the season: it is a mode about mushrooms, and the camera's
 * story comes up to one. Where chance leaves fewer, the earliest places that didn't fruit do */
export const FRUIT_LEAST = 2;

/** a mushroom's life, seconds: coming up through its grow frames, then (after it has stood `hold`) rotting through its
 * decay frames and sinking away, gone a while, then the next one comes up a little to the side */
export const GROW = 9;
export const DECAY = 7;
const GONE = [6, 16] as const;
/** a frame is held, then crosses over into the next in the last CROSS of its time: a growing mushroom, not a slow
 * dissolve; the rot plays out over ROT of the decay, then the remains sink into the moss */
const CROSS = 0.4;
const ROT = 0.75;
/** how far from where it first came up a later one may come up (view units) */
const WANDER = 70;
/** seconds after the net has reached the moss that a troop's first mushroom starts to come up: the strand spreads
 * under it first */
const FRUIT_LAG: readonly [number, number] = [0.8, 2.5];
/** how deep in the moss a mushroom's foot stands, a share of the moss's depth there (ground.ts: the strip's moss,
 * 36–95 view units): never on top of it, never below it */
export const MOSS_DEEP: readonly [number, number] = [0.15, 0.55];

/** the floor's clumps: one per this many view units, give or take */
const CLUMP_SPACING = 115;
/** plants on the hill behind: about one per this many view units where it shows over the floor (by HILL_CLEAR) */
const HILL_SPACING = 260;
const HILL_CLEAR = 35;
/** they stand this much smaller than on the floor: further back */
export const HILL_SHRINK = 0.72;
/** a plant keeps clear of a trunk's middle by this much (times the tree's scale): it would only stand hidden behind it */
const TRUNK_CLEAR = 45;
/** how wide a plant's and a mushroom's foot takes the floor (view units either side, times its scale) */
const PLANT_FOOT = 12;
const SHROOM_FOOT = 8;
/** no part of a mushroom comes closer to the world's sides than this (view units), wherever it comes up in its life
 * (WANDER aside, leaning in the wind): none at the very edge, none reaching past it */
export const SHROOM_EDGE = 120;

/** what a season's weight is between its four values (summer, turning, autumn's peak, winter), 0 … 3 */
function bySeason(w: readonly number[], season: number): number {
  const s = Math.max(0, Math.min(3, season));
  const i = Math.min(2, Math.floor(s));
  return w[i]! + (w[i + 1]! - w[i]!) * (s - i);
}

/** how far the season browns what turns: green in summer, the most at autumn's peak, still dry in winter */
export function browned(season: number): number {
  return Math.min(1, Math.max(0, (season - 0.4) / 1.6)) * (season > 2.6 ? 0.85 : 1);
}

/** how much of a summer plant stands in `season`: gone in winter */
export function summerShows(season: number): number {
  const k = Math.min(1, Math.max(0, (season - 2.45) / 0.3));
  return 1 - k * k * (3 - 2 * k);
}

/**
 * The plants of a forest: `r` its own random stream, the trees standing in it, its terrain (the hill behind: where it
 * clears the floor a few plants stand on it), the world's sides x0 … x1. Each floor plant takes its foot's room on
 * the floor (`surface`).
 */
export function readPlants(r: () => number, trees: readonly Tree[], terrain: Terrain, surface: Surface, x0: number, x1: number): Plant[] {
  const span = (a: number, b: number) => a + (b - a) * r();
  const clear = (x: number) => trees.every((t) => Math.abs(t.x - x) > TRUNK_CLEAR * t.scale);
  const hillShows = (x: number) => ridgeAt(terrain, x) - heightAt(terrain, x) > HILL_CLEAR;
  const plant = (k: Kind, x: number, hill: boolean, shrink: number): Plant => ({
    frame: k.frame,
    x,
    hill,
    scale: span(...k.size) * shrink * (hill ? HILL_SHRINK : 1),
    flip: r() < 0.5,
    tilt: span(-0.06, 0.06),
    sway: k.sway * span(0.8, 1.2),
    phase: span(0, 6.3),
    turns: k.turns * span(0.75, 1.15),
    summer: k.summer,
  });

  const plants: Plant[] = [];
  // the hill: single plants, smaller, where it clears the floor
  for (let x = x0 + span(0, HILL_SPACING); x < x1 && plants.length < PLANTS_MAX / 5; x += HILL_SPACING * span(0.6, 1.4)) {
    if (!hillShows(x) || r() < 0.25) continue;
    const c = CLUMPS[Math.floor(r() * CLUMPS.length)]!;
    plants.push(plant(c[Math.floor(r() * c.length)]!, x, true, 1));
  }
  // the floor: clumps of a kind, 1–6 plants each, the biggest at its middle drawn first, smaller ones around it in
  // front; a gap now and then, so the moss shows bare too
  for (let x = x0 + span(0, CLUMP_SPACING); x < x1; x += CLUMP_SPACING * span(0.65, 1.5)) {
    if (r() < 0.15) continue;
    const c = CLUMPS[Math.floor(r() * CLUMPS.length)]!;
    const n = 1 + Math.floor(r() ** 1.2 * 6);
    for (let i = 0; i < n && plants.length < PLANTS_MAX; i++) {
      const px = x + (i === 0 ? 0 : span(-70, 70));
      if (px < x0 || px > x1 || !clear(px)) continue;
      // the first is the clump's main plant (one of its first two kinds: the big ones), the rest anything of it
      const k = i === 0 ? c[Math.floor(r() * Math.min(2, c.length))]! : c[Math.floor(r() * c.length)]!;
      const p = plant(k, px, false, i === 0 ? 1 : span(0.75, 0.95));
      plants.push(p);
      surface.claim('plant', 'plants', px - PLANT_FOOT * p.scale, px + PLANT_FOOT * p.scale);
    }
  }
  return plants;
}

/**
 * The mushrooms of a forest: a troop of one kind where its net comes up (`rises`, hyphae.ts), as the forest's season
 * has them (many in autumn, a few in summer, hardly any in winter; each kind in its own seasons), and FRUIT_LEAST
 * troops at least. The places that fruit by chance are drawn first, so a forest with enough keeps its numbers. A troop's first
 * mushroom starts to come up a moment after the strand under it reached the moss, the others a little after it,
 * beside it, never on a trunk's foot. Each takes its foot's room on the floor (`surface`).
 */
export function readShrooms(
  r: () => number,
  rises: readonly { x: number; birth: number }[],
  season: number,
  surface: Surface,
  x0: number,
  x1: number,
): Shroom[] {
  const span = (a: number, b: number) => a + (b - a) * r();
  const shrooms: Shroom[] = [];
  const fruits = bySeason(FRUITS, season);
  const order = rises.map((rise, i) => ({ ...rise, i })).sort((a, b) => a.birth - b.birth);
  // a troop at a rise; whether any of it found room
  const troop = (rise: (typeof order)[number]): boolean => {
    const before = shrooms.length;
    // a kind of the season: weighed by how likely each fruits now (in deep winter some kinds don't), a made-up one
    // RARE as likely
    const weights = SHROOMS.map((k) => bySeason(k.seasons, season) * (k.rare ? RARE : 1));
    const sum = weights.reduce((s, w) => s + w, 0);
    if (sum <= 0) return false;
    let pick = r() * sum;
    const kind = Math.max(
      0,
      weights.findIndex((w) => (pick -= w) < 0),
    );
    const k = SHROOMS[kind]!;
    const n = Math.min(SHROOMS_MAX - shrooms.length, 1 + Math.floor(r() * k.troop));
    const delay = rise.birth + span(...FRUIT_LAG);
    for (let i = 0; i < n; i++) {
      // the biggest at the rise, the others either side of it
      const x = rise.x + (i === 0 ? 0 : span(18, 45) * (i % 2 ? 1 : -1) * Math.ceil(i / 2));
      const scale = span(...k.size) * (i === 0 ? 1 : span(0.6, 0.85));
      const foot = SHROOM_FOOT * scale;
      const reach = k.reach * scale + WANDER;
      if (x - reach < x0 + SHROOM_EDGE || x + reach > x1 - SHROOM_EDGE || !surface.free(x - foot, x + foot, ['trunk'])) continue;
      surface.claim('mushroom', 'mushrooms', x - foot, x + foot);
      shrooms.push({
        kind,
        rise: rise.i,
        x,
        scale,
        flip: r() < 0.5,
        deep: span(...MOSS_DEEP),
        delay: delay + (i === 0 ? 0 : span(0.8, 4)),
        hold: span(25, 45),
        seed: Math.floor(r() * 2 ** 31),
      });
    }
    return shrooms.length > before;
  };
  const fruited = new Set<number>();
  for (const rise of order) {
    if (shrooms.length >= SHROOMS_MAX) break;
    if (r() >= fruits) continue;
    if (troop(rise)) fruited.add(rise.i);
  }
  for (const rise of order) {
    if (fruited.size >= FRUIT_LEAST || shrooms.length >= SHROOMS_MAX) break;
    if (!fruited.has(rise.i) && troop(rise)) fruited.add(rise.i);
  }
  return shrooms;
}

/** a mushroom at a moment: two frames of its life and how far it has gone from the first to the second, where it
 * stands, and how far it has sunk back into the moss (0 standing … 1 gone); null while none is there */
export interface Life {
  a: GrowthFrame;
  b: GrowthFrame;
  k: number;
  x: number;
  sink: number;
}

/** a small hash of a life's number: where it comes up and how long it waits */
function hashed(seed: number, n: number): number {
  let h = Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}

/** at most this many lives a mushroom has (13 hours of its slice at the shortest), so a huge time walks no further */
const LIVES = 1000;

/** how long life n lasts, until the next comes up: each waits its own while before the next */
const lasts = (m: Shroom, n: number) => GROW + m.hold + DECAY + GONE[0] + (GONE[1] - GONE[0]) * hashed(m.seed, n);

/** where life n comes up: the first where the net did, each after it a little to the side */
const wandered = (m: Shroom, n: number) => (n === 0 ? m.x : m.x + (hashed(m.seed, n + 1000) * 2 - 1) * WANDER);

/** per mushroom when its lives start, summed as far as asked so far: lives differ in length (each its own wait), so
 * no sum jumps to one; but each start is summed once, and a time is found by bisection, forward or back */
const starts = new WeakMap<Shroom, number[]>();

/** the latest life of m started by `t` (its number and when), at most the last (LIVES); null before its delay or on a
 * time that isn't finite. Starts summed as lifeStarts sums them, so the two agree to the bit */
function lifeBy(m: Shroom, t: number): { n: number; t: number } | null {
  if (!Number.isFinite(t) || !Number.isFinite(m.delay) || !Number.isFinite(m.hold) || t < m.delay) return null;
  let s = starts.get(m);
  if (!s) starts.set(m, (s = [m.delay]));
  while (s.length < LIVES && s[s.length - 1]! <= t) s.push(s[s.length - 1]! + lasts(m, s.length - 1));
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  return { n: lo, t: s[lo]! };
}

/** when a mushroom's lives start between `from` and `to` (seconds of its slice's life), and where: the moments it
 * comes up (the sound answers them). Into `out` if given (emptied first): asked every frame, it makes no array */
export function lifeStarts(
  m: Shroom,
  from: number,
  to: number,
  out: { n: number; t: number; x: number }[] = [],
): { n: number; t: number; x: number }[] {
  out.length = 0;
  if (!(from < to)) return out;
  const first = from > m.delay ? lifeBy(m, from) : null;
  let n = first?.n ?? 0;
  let t = first?.t ?? m.delay;
  if (!Number.isFinite(t) || !Number.isFinite(m.hold)) return out;
  for (; t < to && n < LIVES; n++) {
    if (t >= from) out.push({ n, t, x: wandered(m, n) });
    t += lasts(m, n);
  }
  return out;
}

/**
 * Mushroom m at `t` seconds into its slice's life: before its delay nothing, then lives one after the other, each
 * grow → stand → decay → gone a while, the next a little to the side. `still` (reduced motion): it stands grown.
 */
export function lifeAt(m: Shroom, t: number, still: boolean): Life | null {
  const k = SHROOMS[m.kind]!;
  const grown = k.grow[k.grow.length - 1]!;
  if (still) return { a: grown, b: grown, k: 0, x: m.x, sink: 0 };
  const life = lifeBy(m, t);
  if (!life) return null;
  const x = wandered(m, life.n);
  let s = t - life.t;
  const play = (seq: GrowthFrame[], u: number) => {
    const f = Math.min(seq.length - 1, Math.max(0, u * (seq.length - 1)));
    const i = Math.min(seq.length - 2, Math.floor(f));
    return { a: seq[i]!, b: seq[i + 1]!, k: ramp(f - i, 1 - CROSS, CROSS) };
  };
  if (s < GROW) return { ...play(k.grow, s / GROW), x, sink: 0 };
  s -= GROW;
  if (s < m.hold) return { a: grown, b: grown, k: 0, x, sink: 0 };
  s -= m.hold;
  if (s < DECAY) {
    const u = s / DECAY;
    return { ...play(k.decay, Math.min(1, u / ROT)), x, sink: Math.max(0, (u - ROT) / (1 - ROT)) };
  }
  return null;
}

/** how much of a forest has fruited at `t` seconds into its life: the share of its mushrooms whose first one has
 * come up whole (1 without any) */
export function fruited(shrooms: readonly Shroom[], t: number): number {
  if (!shrooms.length) return 1;
  return shrooms.filter((m) => t >= m.delay + GROW).length / shrooms.length;
}
