// The camera's story through one slice of forest: where the director looks while the
// slice grows, until a hand moves the camera or the journey to the next slice starts. Pure and DOM-free: the shots come
// from the slice's own data, each a place, a zoom and how far the view stands over it; the director (director.ts)
// follows them on a spring, so a new shot is never a cut.
//
//   follow   from one of the spores (the earliest point of the net) along the hyphae as they grow, close up: the
//            camera stays with the newest threads near where it looks (FOLLOW_R), zooming out a little as they spread
//   net      zoomed out over the net as it reaches and joins the trees' roots, its middle as it has grown so far,
//            panning slowly deeper
//   bloom    up again and in, above ground, to a mushroom just before it comes up (its first life, BLOOM_LEAD ahead
//            of it), staying while it grows
// and then one finale of FINALES until the journey, picked per forest (its own stream, world.ts FINALE: a forest has
// the same one every time, the next slice likely another), so trips differ:
//   tour     above ground, zoomed out a little: from mushroom to mushroom and the plants, the nearest next, each held a
//            while
//   trees    above ground, zoomed out wide: from tree to tree, several standing in the view at once
//   treasure under the floor, close: from one buried treasure to the next (only with TREASURE_LEAST of them to visit)
//   web      zoomed out wide over the whole net, drifting slowly, so its threads can be seen answering the music
// The director waits for a finale's FINALE_LEAST before it moves on (done()), unless a hand has the camera.
//
// A forest without mushrooms skips the bloom; one without a net (no points) starts with its finale.
import { heightAt, WORLD } from './ground';
import type { Ground } from './ground';
import { HYPHA_STRIDE } from './hyphae';
import type { Hyphae } from './hyphae';
import { isTreasure, reach } from './buried';
import { GROW, lifeAt } from './undergrowth';
import type { Plant, Shroom } from './undergrowth';
import { FINALE, HYPHAE, MUSHROOMS, PLANTS, partOf } from './world';
import { ramp } from './ease';

/** how a slice's story ends, until the journey */
export type Finale = 'tour' | 'trees' | 'treasure' | 'web';
export type ShotName = 'follow' | 'net' | 'bloom' | Finale;
/** the finales, each as likely; one the forest has nothing for is left out (fewer than TREASURE_LEAST treasures to
 * visit, no net) */
export const FINALES: readonly Finale[] = ['tour', 'trees', 'treasure', 'web'];
/** seconds a finale is shown at the least before the journey (the treasure's: TREASURE_HOLD a stop, TREASURE_LEAST
 * stops); the tour's none, as before the others came */
export const FINALE_LEAST: Readonly<Record<Finale, number>> = { tour: 0, trees: 18, treasure: 0, web: 24 };

/** where the camera wants to be: the world point x, y it looks at, its zoom (render.ts: 1 is VIEW_H tall), and how
 * far above y the view's middle stands, a share of the view's height at that zoom (the floor low in the picture) */
export interface Shot {
  name: ShotName;
  x: number;
  y: number;
  zoom: number;
  lift: number;
}

/** seconds the follow shot lasts, its zoom from the start to its end, how far round where it looks the newest threads
 * count (view units) and how new they must be (seconds) */
export const FOLLOW = 12;
export const FOLLOW_ZOOM: readonly [number, number] = [3, 2];
const FOLLOW_R = 160;
const FOLLOW_NEW = 2;
/** the net shot's zoom, and how far it pans deeper over its first NET_DEEPEN_TIME seconds (view units) */
export const NET_ZOOM = 0.85;
const NET_DEEPEN = 160;
const NET_DEEPEN_TIME = 12;
/** seconds the net shot lasts at the least, unless no mushroom comes up late enough for it */
const NET_LEAST = 6;
/** the bloom: the shot starts BLOOM_LEAD before its mushroom comes up and stays while it grows and BLOOM_STAY more.
 * Its mushroom one coming up between BLOOM_FROM (the net shot NET_LEAST long at the least) and BLOOM_TILL seconds into
 * the slice (else from right after the follow shot), the one nearest the net's middle then, so the camera doesn't fly
 * across the world for it; its zoom, and the floor low in the view. None: the net shot stays NET_HOLD */
export const BLOOM_LEAD = 3;
export const BLOOM_FROM = FOLLOW + BLOOM_LEAD + NET_LEAST;
export const BLOOM_TILL = 40;
const NET_HOLD = 12;
const BLOOM_STAY = 2;
export const BLOOM_ZOOM = 2.6;
const ABOVE = 0.18;
/** the tour: its zoom, each stop's seconds, how far apart its stops are at the least (view units: a pan, not a nudge) */
export const TOUR_ZOOM = 1.4;
export const TOUR_HOLD = 6;
const TOUR_APART = 240;
/** how far from the world's sides a stop stands at the least: half the widest view at TOUR_ZOOM (21:9) and some */
export const TOUR_EDGE = 560;
/** the trees: zoomed out wide (three or four trees across), the floor low in the view, each stop held a while, its
 * stops apart and off the sides as the tour's are (the view is wider: the director keeps it in the world) */
export const TREES_ZOOM = 0.6;
const TREES_LIFT = 0.3;
const TREES_HOLD = 9;
const TREES_APART = 400;
const TREES_EDGE = 1000;
/** the treasure: the TREASURE_STOPS biggest pieces in reach of at least TREASURE_MIN (a chest, a pot, a sword, a
 * geode: a small gem's drawing is a fraction of its frame, a speck even at the closest zoom), each close enough to fill about a third of the view's
 * height (its reach times the zoom: TREASURE_FIT, of render.ts' VIEW_H 720 at zoom 1), within TREASURE_ZOOM (the
 * renderer's closest at most), pushing in by TREASURE_PUSH over its TREASURE_HOLD; TREASURE_LEAST of them shown at the
 * least, and none of the finale with fewer (one or two pieces are no tour of treasure). Each zoomed to its reach: a
 * coin or a small gem would be a speck at one zoom for all */
export const TREASURE_ZOOM: readonly [number, number] = [1.2, 4];
const TREASURE_PUSH = 0.15;
const TREASURE_FIT = 110;
const TREASURE_MIN = 40;
const TREASURE_STOPS = 4;
const TREASURE_HOLD = 6;
const TREASURE_LEAST = 3;
const TREASURE_APART = 200;
/** the web: zoomed out wide over the whole net's middle, drifting WEB_DRIFT either way over WEB_SWAY seconds */
export const WEB_ZOOM = 0.6;
const WEB_DRIFT = 150;
const WEB_SWAY = 48;

/** what the story reads of a slice: its net, mushrooms and plants, where its trees stand, its buried treasure (x,
 * world y, reach), the floor, and its finale's pick (0 … 1, world.ts FINALE) */
interface Sights {
  hyphae: Hyphae;
  shrooms: readonly Shroom[];
  plants: readonly Plant[];
  trees: readonly number[];
  treasures: readonly (readonly [number, number, number])[];
  floorAt: (x: number) => number;
  pick: number;
}

/** a slice's ground as the story reads it */
export function sightsOf(g: Ground): Sights {
  return {
    hyphae: partOf(g, HYPHAE),
    shrooms: partOf(g, MUSHROOMS),
    plants: partOf(g, PLANTS),
    trees: g.trees.map((t) => t.x),
    treasures: g.buried.filter((b) => isTreasure(b.frame)).map((b) => [b.x, heightAt(g, b.x) - b.depth, reach(b.frame, b.scale)] as const),
    floorAt: (x) => heightAt(g, x),
    pick: partOf(g, FINALE),
  };
}

/** stops along the floor (sorted by x) taken back and forth (going round from one end to the other would be a pan
 * across the whole world), from the one nearest `start` a step on if that is within `apart`, toward the side with more */
function backAndForth<T>(stops: readonly T[], xOf: (s: T) => number, start: number, apart: number): T[] {
  let i = 0;
  for (let k = 1; k < stops.length; k++) if (Math.abs(xOf(stops[k]!) - start) < Math.abs(xOf(stops[i]!) - start)) i = k;
  const up = stops.length - 1 - i >= i;
  if (Math.abs(xOf(stops[i]!) - start) < apart && stops.length > 1) i += up ? 1 : -1;
  const n = stops.length;
  const loop = Math.max(1, 2 * (n - 1));
  const t0 = up ? i : (loop - i) % loop;
  return Array.from({ length: loop }, (_, k) => {
    const t = (t0 + k) % loop;
    return stops[t < n ? t : loop - t]!;
  });
}

/** of sorted `xs`, those at least `apart` after the last one kept */
function spaced<T>(xs: readonly T[], xOf: (s: T) => number, apart: number): T[] {
  const out: T[] = [];
  for (const x of xs) if (!out.length || xOf(x) - xOf(out.at(-1)!) >= apart) out.push(x);
  return out;
}

/** what a story works out as it goes (the rest comes from its sights): capture/ saves it */
export interface StoryState {
  front: [number, number];
  grown: number;
  sum: number[];
  stops: (readonly [number, number, number])[] | null;
  web: [number, number];
}

export class Story {
  private sights: Sights;
  /** the net's points by birth: their world places, births (sorted), so a window of them is a range */
  private px: Float32Array;
  private py: Float32Array;
  private births: Float32Array;
  /** where the follow shot looks now (it moves with the newest threads near it) */
  private front: [number, number];
  /** the grown net's sums so far (points up to `grown` of the sorted ones), for its middle */
  private grown = 0;
  private sum = [0, 0];
  /** the bloom shot's mushroom (null: none to watch) and when its first life starts */
  private bloom: Shroom | null;
  /** how the story ends, and the treasure finale's stops (x, world y, reach; the biggest in reach, along the floor) */
  readonly finale: Finale;
  private treasures: (readonly [number, number, number])[];
  /** the finale's stops in the order visited (x, world y, zoom), worked out when it starts */
  private stops: (readonly [number, number, number])[] | null = null;
  /** the whole net's middle (the web's) */
  private web: [number, number] = [0, 0];

  /** `finale`: the one to end with if the forest has something for it, instead of its pick (tests) */
  constructor(sights: Sights, finale?: Finale) {
    this.sights = sights;
    const h = sights.hyphae;
    const n = h.pts.length / HYPHA_STRIDE;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => h.pts[a * HYPHA_STRIDE + 3]! - h.pts[b * HYPHA_STRIDE + 3]!);
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.births = new Float32Array(n);
    order.forEach((i, k) => {
      const x = h.pts[i * HYPHA_STRIDE]!;
      this.px[k] = x;
      this.py[k] = sights.floorAt(x) - h.pts[i * HYPHA_STRIDE + 1]!;
      this.births[k] = h.pts[i * HYPHA_STRIDE + 3]!;
    });
    // the spore it starts from: the net's first point (the one nearest the world's middle among the first born)
    let start = 0;
    for (let k = 1; k < n && this.births[k]! <= this.births[0]! + 0.01; k++)
      if (Math.abs(this.px[k]!) < Math.abs(this.px[start]!)) start = k;
    this.front = n ? [this.px[start]!, this.py[start]!] : [0, sights.floorAt(0)];
    // the mushroom to watch come up: of those whose first life starts within BLOOM_FROM … BLOOM_TILL, the one nearest
    // the net's middle as it has grown by then; else the last to come up after the follow shot (the net shot as long
    // as it can be)
    const near = this.middle(BLOOM_FROM)[0];
    const by = (from: number) => sights.shrooms.filter((m) => m.delay >= from && m.delay <= BLOOM_TILL);
    const nearest = by(BLOOM_FROM).reduce<Shroom | null>((b, m) => (!b || Math.abs(m.x - near) < Math.abs(b.x - near) ? m : b), null);
    this.bloom = nearest ?? by(FOLLOW + BLOOM_LEAD).reduce<Shroom | null>((b, m) => (!b || m.delay > b.delay ? m : b), null);
    // the finale: one the forest has something for
    const inReach = sights.treasures.filter(([x, , r]) => r >= TREASURE_MIN && x >= WORLD.x0 + TOUR_EDGE && x <= WORLD.x1 - TOUR_EDGE);
    const biggest = [...inReach].sort((a, b) => b[2] - a[2]).slice(0, TREASURE_STOPS);
    this.treasures = spaced(
      biggest.sort((a, b) => a[0] - b[0]),
      (t) => t[0],
      TREASURE_APART,
    );
    const can = FINALES.filter((f) => (f !== 'treasure' || this.treasures.length >= TREASURE_LEAST) && (f !== 'web' || n > 0));
    this.finale = finale && can.includes(finale) ? finale : can[Math.min(can.length - 1, Math.floor(sights.pick * can.length))]!;
    if (n) this.web = this.middle(Infinity);
  }

  /** when the finale starts: after the bloom (at once without a net) */
  private get finaleAt(): number {
    return this.px.length ? this.bloomAt[1] : 0;
  }

  /** whether the story has had its say at `age`: its finale shown FINALE_LEAST (the director waits for it) */
  done(age: number): boolean {
    const least = this.finale === 'treasure' ? TREASURE_HOLD * TREASURE_LEAST : FINALE_LEAST[this.finale];
    return age - this.finaleAt >= least;
  }

  /** the middle of the net as it has grown by `age` (the world's middle while nothing has) */
  private middle(age: number): [number, number] {
    const to = lowerBound(this.births, age);
    let x = 0;
    let y = 0;
    for (let k = 0; k < to; k++) {
      x += this.px[k]!;
      y += this.py[k]!;
    }
    return to ? [x / to, y / to] : [0, 0];
  }

  /** when the bloom shot starts and ends (none: both when the net shot ends) */
  private get bloomAt(): [number, number] {
    const m = this.bloom;
    return m ? [m.delay - BLOOM_LEAD, m.delay + GROW + BLOOM_STAY] : [FOLLOW + NET_HOLD, FOLLOW + NET_HOLD];
  }

  /** what it has worked out so far (capture/) */
  save(): StoryState {
    return structuredClone({ front: this.front, grown: this.grown, sum: this.sum, stops: this.stops, web: this.web });
  }

  load(s: StoryState): void {
    ({ front: this.front, grown: this.grown, sum: this.sum, stops: this.stops, web: this.web } = structuredClone(s));
  }

  /** the shot at `age` seconds into the slice's life (asked frame by frame, `age` never going back) */
  at(age: number): Shot {
    const [bloom0, bloom1] = this.bloomAt;
    if (!this.px.length) return this.end(age, 0);
    if (age < Math.min(FOLLOW, bloom0)) return this.follow(age);
    if (age < bloom0) return this.net(age);
    if (age < bloom1) {
      const m = this.bloom!;
      return { name: 'bloom', x: m.x, y: this.sights.floorAt(m.x), zoom: BLOOM_ZOOM, lift: ABOVE };
    }
    return this.end(age, bloom1);
  }

  /** the finale, from `from` on */
  private end(age: number, from: number): Shot {
    const s = this.sights;
    const since = Math.max(0, age - from);
    if (this.finale === 'web') {
      const drift = WEB_DRIFT * Math.sin((2 * Math.PI * since) / WEB_SWAY);
      return { name: 'web', x: this.web[0] + drift, y: this.web[1], zoom: WEB_ZOOM, lift: 0 };
    }
    if (this.finale === 'tour') return this.tour(age, from);
    const start = this.bloom?.x ?? 0;
    if (this.finale === 'trees') {
      if (!this.stops) {
        const lo = WORLD.x0 + TREES_EDGE;
        const hi = WORLD.x1 - TREES_EDGE;
        const xs = spaced(
          s.trees.filter((x) => x >= lo && x <= hi).sort((a, b) => a - b),
          (x) => x,
          TREES_APART,
        );
        if (!xs.length) xs.push(Math.min(hi, Math.max(lo, start)));
        this.stops = backAndForth(xs, (x) => x, start, TREES_APART).map((x) => [x, s.floorAt(x), TREES_ZOOM] as const);
      }
      const [x, y] = this.stops[Math.floor(since / TREES_HOLD) % this.stops.length]!;
      return { name: 'trees', x, y, zoom: TREES_ZOOM, lift: TREES_LIFT };
    }
    const [lo, hi] = TREASURE_ZOOM;
    this.stops ??= backAndForth(this.treasures, (t) => t[0], start, TREASURE_APART).map(
      ([x, y, r]) => [x, y, Math.min(hi, Math.max(lo, TREASURE_FIT / r))] as const,
    );
    const [x, y, zoom] = this.stops[Math.floor(since / TREASURE_HOLD) % this.stops.length]!;
    const push = 1 - TREASURE_PUSH * (1 - ramp(since % TREASURE_HOLD, 0, TREASURE_HOLD));
    return { name: 'treasure', x, y, zoom: zoom * push, lift: 0 };
  }

  /** the newest threads near where it looks, close up */
  private follow(age: number): Shot {
    const lo = lowerBound(this.births, age - FOLLOW_NEW);
    const hi = lowerBound(this.births, age);
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let k = lo; k < hi; k++) {
      const dx = this.px[k]! - this.front[0];
      const dy = this.py[k]! - this.front[1];
      if (dx * dx + dy * dy > FOLLOW_R * FOLLOW_R) continue;
      sx += this.px[k]!;
      sy += this.py[k]!;
      n++;
    }
    if (n) this.front = [sx / n, sy / n];
    const k = ramp(age, 0, FOLLOW);
    return { name: 'follow', x: this.front[0], y: this.front[1], zoom: FOLLOW_ZOOM[0] + (FOLLOW_ZOOM[1] - FOLLOW_ZOOM[0]) * k, lift: 0 };
  }

  /** the net's middle as it has grown so far, panning deeper */
  private net(age: number): Shot {
    const to = lowerBound(this.births, age);
    for (; this.grown < to; this.grown++) {
      this.sum[0]! += this.px[this.grown]!;
      this.sum[1]! += this.py[this.grown]!;
    }
    const n = Math.max(1, this.grown);
    const deeper = NET_DEEPEN * ramp(age, FOLLOW, NET_DEEPEN_TIME);
    return { name: 'net', x: this.sum[0]! / n, y: this.sum[1]! / n - deeper, zoom: NET_ZOOM, lift: 0 };
  }

  /** from mushroom to mushroom and the plants above ground, nearest first, each held TOUR_HOLD */
  private tour(age: number, from: number): Shot {
    const s = this.sights;
    if (!this.stops) {
      // what stands on the floor then: the mushrooms come up by then, the floor's plants (the hill's stand behind), not
      // within TOUR_EDGE of the world's sides (the camera can't stand over them: it would sit pressed against the
      // side), along the floor TOUR_APART apart at the least; back and forth from the bloom's mushroom
      const lo = WORLD.x0 + TOUR_EDGE;
      const hi = WORLD.x1 - TOUR_EDGE;
      const xs = [...s.shrooms.filter((m) => lifeAt(m, age, false)).map((m) => m.x), ...s.plants.filter((p) => !p.hill).map((p) => p.x)]
        .filter((x) => x >= lo && x <= hi)
        .sort((a, b) => a - b);
      const stops = spaced(xs, (x) => x, TOUR_APART);
      const start = this.bloom?.x ?? 0;
      if (!stops.length) stops.push(Math.min(hi, Math.max(lo, start)));
      this.stops = backAndForth(stops, (x) => x, start, TOUR_APART).map((x) => [x, s.floorAt(x), TOUR_ZOOM] as const);
    }
    const [x, y] = this.stops[Math.floor(Math.max(0, age - from) / TOUR_HOLD) % this.stops.length]!;
    return { name: 'tour', x, y, zoom: TOUR_ZOOM, lift: ABOVE };
  }
}

/** the first index in sorted `a` whose value is at least v */
function lowerBound(a: Float32Array, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
