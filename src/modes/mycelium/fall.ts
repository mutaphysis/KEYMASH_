// Falling leaves: now and then a leaf lets go of a crown's underside and comes down on the
// one wind (wind.ts), swinging from side to side like a pendulum (gliding at the ends of each swing, dropping through
// the middle), or tumbling over and over; under a turning maple a seed spins down. Each gust shakes more loose, a
// storm a flurry; rain knocks them down faster, swinging less. What lands lies in the moss for a while, then sinks
// into it. Pure and DOM-free: layers/fall.ts gives it the crowns' undersides and the floor, and draws what it holds.
// The season decides how many fall: a few in summer, a flurry in autumn, the last dry ones in winter. With reduced
// motion nothing moves: the leaves only lie on the floor.
import { rng } from '../../lang/rng';
import type { ClimateNow } from './climate';
import { smooth, smoothstep } from './ease';
import { WORLD } from './ground';
import { CALM_WIND, gustAt, windAt } from './wind';
import type { WindNow } from './wind';

/** the litter sprites on the ground atlas (atlas-ground-0) the kinds of leaves fall as (trees.ts: LEAVES), and the
 * maple's seed; the second of two is the dry one, for late in the year */
export const FALL_FRAMES = {
  birch: ['litter/04'],
  oak: ['litter/00', 'litter/01'],
  beech: ['litter/02', 'litter/05'],
  maple: ['litter/03'],
  seed: 'litter/11',
} as const;
/** at most this many leaves at once, in the air and on the floor */
export const FALL_MAX = 1100;

/** a crown piece's underside, where leaves let go: its centre, half widths left and right, depth and roundness of its
 * superellipse (slice.ts placePieces), whose tree, its kind of leaves (trees.ts: LEAVES), that tree's season now
 * (0 … 3, crown.ts treeSeason: the layer keeps it up with the climate's) and how far back it stands (0 … 1) */
export interface Spawn {
  cx: number;
  cy: number;
  left: number;
  right: number;
  ry: number;
  round: number;
  tree: number;
  kind: number;
  season: number;
  depth: number;
}

export interface Leaf {
  x: number;
  y: number;
  /** its tree's kind of leaves; its sprite of FALL_FRAMES: its kind's leaf (0 or 1: the dry one), or the maple's
   * seed (2) */
  kind: number;
  frame: 0 | 1 | 2;
  /** its colour's season (season.glsl): a fallen leaf is a little further on than its crown */
  season: number;
  /** its size against the library's (in front bigger, behind smaller), turned in the picture's plane, and how wide it
   * shows (cos of how far it has turned about its own long axis: below 0 its back shows) */
  size: number;
  rot: number;
  turn: number;
  /** lying on the floor: how flat it lies (squashed), how far into the moss its middle is (0 … 1) */
  squash: number;
  sink: number;
  /** in front of the trunks (drawn after them) or behind (before them); a near one is big and out of focus */
  front: boolean;
  near: boolean;
  /** how far it has faded into the air (its tree's depth) */
  haze: number;
  /** 0 … 1: how much of it shows (letting go, sinking away) */
  alpha: number;

  // its flight
  resting: boolean;
  phase: number;
  swing: number;
  rate: number;
  speed: number;
  spin: number;
  tumble: boolean;
  /** seconds lived, on the floor; how long it lies there */
  age: number;
  rest: number;
  /** above the floor where it lies */
  above: number;
  /** landed: how far it has settled into lying, 0 … 1 (its pose eased from the one it landed in to the one it lies
   * in, its light from the air's to the floor's: layers/fall.ts), and the two poses (turned, how wide it shows,
   * squashed) */
  settle: number;
  landed: [rot: number, turn: number];
  lies: [rot: number, turn: number, squash: number];
}

/** what of the climate the leaves fall in: the wind (and its clock), the rain, the snow falling and lying, the forest's
 * season */
export type FallAir = WindNow & Pick<ClimateNow, 'rain' | 'snow' | 'pack' | 'season'>;

/** leaves per second over the whole world in each season (0 summer, 1 turning, 2 autumn's peak, 3 winter), and how
 * many more at a calm gust's peak */
const RATE = [1.5, 7, 12, 3.5];
const GUST_RATE = 3.5;
/** a storm's flurry: this many times more again at a full storm's gusts (wind.gust 1; 0 in calm air's 0.5) */
const FLURRY = 2;
/** no leaves let go while there is snow (the crowns don't go bare in winter, but none fall in snow): fewer as it
 * starts snowing or lies, none from this much of either (the climate's snow, pack: 0 … 1). Those lying lie on and
 * sink away */
const SNOW_STOP = 0.15;
/** how fast a leaf drops, how wide it swings (view units a second) */
const FALL_SPEED: [number, number] = [30, 52];
const SWING: [number, number] = [18, 46];
/** rain knocks them down: in a downpour this much faster, swinging this much less */
const RAIN_DROP = 1.2;
const RAIN_SWING = 0.6;
/** this share of the leaves passes close to the eye, big and out of focus: one in 25 */
const NEAR = 0.04;
/** and fades out over this much of its way down to the floor (view units), as it passes below the view */
const NEAR_FADE = 240;
/** how long one lies on the floor before it has sunk away (seconds), and how long sinking takes */
const REST: [number, number] = [20, 45];
const SINK_AWAY = 4;
/** seconds a landed leaf takes to settle into lying (its pose and its light eased, so it doesn't snap) */
const SETTLE = 0.7;
/** this close to FALL_MAX the oldest lying leaf starts sinking away early, so room comes without one vanishing */
const ROOM = 120;
/** so the scene opens on a forest that has been shedding a while: this many seconds run before the first frame */
const PREWARM = 70;
const STEP = 1 / 15;

/** how strong the gust at x is, against a calm gust's peak: 1 there, 2 at a full storm's */
const gust = (air: WindNow, x: number) => gustAt(air, x) / CALM_WIND.gust;

/** leaves per second now: by the season, more in a gust (g against a calm gust's peak), a flurry in a storm, none in
 * snow */
function rateOf(air: FallAir, g: number): number {
  const s = Math.max(0, Math.min(3, air.season));
  const a = Math.min(2, Math.floor(s));
  const base = RATE[a]! + (RATE[a + 1]! - RATE[a]!) * (s - a);
  const storm = Math.max(0, (air.wind.gust - CALM_WIND.gust) / (1 - CALM_WIND.gust));
  const bare = 1 - smoothstep(0, SNOW_STOP, Math.max(air.snow, air.pack));
  return base * (1 + GUST_RATE * g) * (1 + FLURRY * storm) * bare;
}

/** the leaves falling with no forest under them (shaders/fallfar.frag: the far woods', the journey's): as many as
 * would let go here, 0 … 1, all of them from FAR_FULL leaves a second (autumn in calm air about half) */
const FAR_FULL = 60;
export const fallShare = (air: FallAir): number => Math.min(1, rateOf(air, gust(air, 0)) / FAR_FULL);

/** a fall as capture.ts saves it: plain data */
export interface FallState {
  leaves: Leaf[];
  shed: number;
  rng: number;
  due: number;
  warming: { air: FallAir; t: number } | null;
}

export class Fall {
  readonly leaves: Leaf[] = [];
  /** how many have let go since the last reset (prewarm included) */
  shed = 0;
  private spawns: Spawn[] = [];
  private r = rng(1);
  private due = 0;
  /** the prewarm still to run: the air it runs in, the floor, how far it has got (s) */
  private warming: { air: FallAir; floor: (x: number) => number; t: number } | null = null;

  /** a new forest: its crowns' undersides; runs PREWARM seconds of `air` so leaves lie and fall already, at once or,
   * `later`, as warm() is called. `still` (reduced motion): only leaves lying on the floor, none falling */
  reset(spawns: Spawn[], seed: number, air: FallAir, floor: (x: number) => number, still: boolean, later = false): void {
    this.spawns = spawns;
    this.r = rng(seed);
    this.leaves.length = 0;
    this.due = 0;
    this.shed = 0;
    this.warming = null;
    if (!spawns.length) return;
    if (still) {
      const n = Math.round(rateOf(air, 0) * (REST[0] + REST[1]) * 0.5);
      for (let i = 0; i < n && this.leaves.length < FALL_MAX; i++) {
        const l = this.spawn(floor);
        l.x = WORLD.x0 + this.r() * (WORLD.x1 - WORLD.x0);
        this.land(l, floor);
        this.lie(l, 1);
        l.age = this.r() * l.rest * 0.8;
      }
      return;
    }
    // the wind as it blew before: the same, its clock run back
    this.warming = { air: { ...air, windTime: air.windTime - PREWARM }, floor, t: 0 };
    if (!later) this.warm();
  }

  /** whether the prewarm has run */
  get ready(): boolean {
    return this.warming === null;
  }

  /** where it stands (capture.ts): the leaves, the random state, what is due and what is left of the prewarm */
  save(): FallState {
    const w = this.warming;
    return {
      leaves: structuredClone(this.leaves),
      shed: this.shed,
      rng: this.r.state,
      due: this.due,
      warming: w && { air: { ...w.air }, t: w.t },
    };
  }

  /** as saved, falling from `spawns` (its layer's, whose seasons it moves on) to `floor` */
  load(s: FallState, spawns: Spawn[], floor: (x: number) => number): void {
    this.spawns = spawns;
    this.leaves.splice(0, this.leaves.length, ...structuredClone(s.leaves));
    this.shed = s.shed;
    this.r = rng(s.rng);
    this.due = s.due;
    this.warming = s.warming && { air: { ...s.warming.air }, floor, t: s.warming.t };
  }

  /** runs the prewarm on for about `ms` milliseconds (at least a step; all of it without). A journey's next forest
   * warms a few ms a frame while it is still unseen: all at once, as its flight began, it took up to 90 ms in an
   * autumn storm (M4), a stall right as the camera moved fastest */
  warm(ms = Infinity): void {
    const w = this.warming;
    if (!w) return;
    const end = performance.now() + ms;
    while (w.t < PREWARM) {
      w.air.windTime += STEP;
      this.advance(STEP, w.air, w.floor);
      w.t += STEP;
      if (performance.now() >= end) break;
    }
    if (w.t >= PREWARM) this.warming = null;
  }

  /** dt seconds on (what is left of the prewarm first: a fall half warmed never goes on) */
  step(dt: number, air: FallAir, floor: (x: number) => number): void {
    this.warm();
    this.advance(dt, air, floor);
  }

  private advance(dt: number, air: FallAir, floor: (x: number) => number): void {
    if (!this.spawns.length) return;
    // a leaf now and then, more in a gust (the gust where the crowns are: the middle of the world will do)
    this.due += dt * rateOf(air, gust(air, 0) * 0.6 + gust(air, WORLD.x0 * 0.5) * 0.4);
    while (this.due >= 1) {
      this.due -= 1;
      // full, none is spawned; nearly full, the oldest lying leaf starts sinking away now (never one taken at once)
      if (this.leaves.length < FALL_MAX) this.spawn(floor);
      if (this.leaves.length > FALL_MAX - ROOM) this.hasten();
    }
    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const l = this.leaves[i]!;
      l.age += dt;
      if (l.resting) {
        if (l.settle < 1) this.lie(l, Math.min(1, l.settle + dt / SETTLE));
        l.alpha = 1 - Math.max(0, Math.min(1, (l.age - l.rest) / SINK_AWAY));
        if (l.alpha <= 0) this.leaves.splice(i, 1);
        continue;
      }
      l.alpha = Math.min(1, l.age / 0.6);
      this.fly(l, dt, air);
      const over = l.y - floor(l.x);
      if (l.near) {
        // one close to the eye passes below the view before it lands (it would land in front of the soil's cut face)
        // (fading out over its last NEAR_FADE, eased, so it never just goes)
        l.alpha = Math.min(l.alpha, smoothstep(0, NEAR_FADE, over));
        if (over <= 0) this.leaves.splice(i, 1);
      } else if (over <= l.above) this.land(l, floor);
    }
  }

  private fly(l: Leaf, dt: number, air: FallAir): void {
    const r = this.r;
    // a near one passes closer, so it crosses the view faster
    const par = l.near ? 1.6 : l.front ? 1 : 0.8;
    const w = windAt(air, l.x);
    const drop = 1 + RAIN_DROP * air.rain;
    const swing = l.swing * (1 - RAIN_SWING * air.rain);
    if (l.frame === 2) {
      // the seed: its wing spins it, so it drops slowly and almost straight, the wind carrying it
      l.turn += l.spin * dt;
      l.x += w * 0.8 * par * dt;
      l.y -= l.speed * 0.55 * drop * par * dt;
      return;
    }
    l.phase += l.rate * dt * (1 + 0.6 * gust(air, l.x));
    const sw = Math.sin(l.phase);
    const cw = Math.cos(l.phase);
    if (l.tumble) {
      // over and over: it drops faster, turning about its long axis, wheeling slowly in the plane
      l.turn += l.spin * dt;
      l.rot += l.spin * 0.25 * dt;
      l.x += (w + 0.3 * swing * l.rate * cw) * par * dt;
      l.y -= l.speed * 1.25 * drop * par * dt;
    } else {
      // a pendulum: fastest through the middle of a swing, where it also drops fastest; it tips into each swing and
      // turns a little about its long axis
      l.x += (w + swing * l.rate * cw) * par * dt;
      l.y -= l.speed * (0.35 + 1.1 * cw * cw) * drop * par * dt;
      l.rot += (0.75 * sw - (l.rot - l.spin)) * Math.min(1, 6 * dt);
      l.turn = 0.3 + 0.85 * Math.sin(l.phase * 0.5 + l.spin) * sw;
    }
    // the wind roughens it a little
    l.x += (r() - 0.5) * 6 * dt * par;
  }

  /** a new leaf just under a crown's underside */
  private spawn(floor: (x: number) => number): Leaf {
    const r = this.r;
    const s = this.spawns[Math.floor(r() * this.spawns.length)]!;
    const side = r() < 0.5 ? -1 : 1;
    const f = r();
    const half = side < 0 ? s.left : s.right;
    // under the superellipse, a little inside its hanging edge (the canopy is drawn from there in)
    const x = s.cx + side * f * half * 0.9;
    const y = s.cy - (1 - f ** s.round) ** (1 / s.round) * s.ry - 30 - r() * 40;
    const near = r() < NEAR;
    const front = near || r() < 0.55 - 0.3 * s.depth;
    const late = s.season + 0.25 + 0.6 * r();
    const seed = s.kind === 3 && s.season > 0.7 && r() < 0.3;
    const two = s.kind === 1 || s.kind === 2;
    const l: Leaf = {
      x,
      y: Math.max(y, floor(x) + 60),
      kind: s.kind,
      frame: seed ? 2 : two && late > 2.3 && r() < 0.7 ? 1 : 0,
      season: Math.min(3, late),
      size: (near ? 2.6 + 0.8 * r() : front ? 1 + 0.35 * r() : 0.75 + 0.2 * r()) * (seed ? 1.3 : 1),
      rot: (r() - 0.5) * 1.2,
      turn: 1,
      squash: 1,
      sink: 0,
      front,
      near,
      haze: near ? 0 : front ? 0.15 * s.depth : 0.15 + 0.3 * s.depth,
      alpha: 0,
      resting: false,
      phase: r() * Math.PI * 2,
      swing: SWING[0] + (SWING[1] - SWING[0]) * r(),
      rate: 1.3 + 1.2 * r(),
      speed: FALL_SPEED[0] + (FALL_SPEED[1] - FALL_SPEED[0]) * r(),
      spin: seed ? (r() < 0.5 ? -1 : 1) * (14 + 6 * r()) : r() < 0.25 ? (r() < 0.5 ? -1 : 1) * (4 + 4 * r()) : (r() - 0.5) * 0.8,
      tumble: false,
      age: 0,
      rest: REST[0] + (REST[1] - REST[0]) * r(),
      // where it will lie: on the moss's top or down among its cushions, which hide more of it the deeper it lies
      above: -30 + 34 * r(),
      settle: 0,
      landed: [0, 1],
      lies: [0, 1, 1],
    };
    l.tumble = !seed && Math.abs(l.spin) > 2;
    this.leaves.push(l);
    this.shed++;
    return l;
  }

  /** it comes to rest: lying flat in the moss, so seen from the side squashed, tipped with the floor's slope */
  private land(l: Leaf, floor: (x: number) => number): void {
    const r = this.r;
    l.resting = true;
    l.age = 0;
    l.alpha = 1;
    l.y = floor(l.x) + l.above;
    const slope = Math.atan2(floor(l.x + 8) - floor(l.x - 8), 16);
    // lying, seen from a little above: its long side along the floor, foreshortened across, tipped with the slope;
    // the deeper among the cushions, the more their tufts cover it. It settles into that from the pose it landed in:
    // the turn its way round the shorter way, how wide it showed as it flew (a seed's and a tumbling leaf's turn is
    // an angle)
    const lies = Math.PI / 2 + slope + (r() - 0.5) * 1.1;
    l.lies = [lies + 2 * Math.PI * Math.round((l.rot - lies) / (2 * Math.PI)), r() < 0.75 ? 1 : -1, 0.5 + 0.35 * r()];
    l.landed = [l.rot, showsOf(l)];
    l.sink = 0.3 + 0.6 * Math.max(0, Math.min(1, -l.above / 30));
    l.settle = 0;
  }

  /** a landed leaf `settle` of the way into lying */
  private lie(l: Leaf, settle: number): void {
    const e = smooth(settle);
    l.settle = settle;
    l.rot = l.landed[0] + (l.lies[0] - l.landed[0]) * e;
    l.turn = l.landed[1] + (l.lies[1] - l.landed[1]) * e;
    l.squash = 1 + (l.lies[2] - 1) * e;
  }

  /** the oldest lying leaf not yet sinking away starts to */
  private hasten(): void {
    let o: Leaf | null = null;
    for (const l of this.leaves) if (l.resting && l.age < l.rest && (!o || l.age > o.age)) o = l;
    if (o) o.rest = o.age;
  }
}

/** how wide leaf l shows, -1 … 1 (below 0 its back): a seed's and a tumbling leaf's turn is an angle in flight */
export const showsOf = (l: Leaf): number =>
  !l.resting && (l.frame === 2 || l.tumble) ? Math.cos(l.turn) : Math.max(-1, Math.min(1, l.turn));
