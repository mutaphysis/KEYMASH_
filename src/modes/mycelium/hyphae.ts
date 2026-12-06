// The mycelium under the forest floor: a mycorrhizal network living on the trees' fine roots (after
// mycelium/01-hyphae, as 08 merged it with the roots). Pure and DOM-free. The fungus follows the roots (roots.ts) as
// they grow: it sheathes each fine root's last stretch in a weave of threads, and from its tip strands spread into
// the soil. It starts from a few spores: each lands just under the moss and digs down to the nearest sheathed root,
// and from there the fungus spreads, along that tree's roots, over the links to its neighbours, through every strand
// it is joined to (spreading()); a piece of the net joined to none a spore started grows a strand to it, so every
// piece in sight is reached through threads that show. Each strand is a wandering walk that branches as it goes, keeps to the upper
// horizons where the humus is, slides along what lies buried (the soil's one rule, SoilSpace.steer), and fuses into another strand when it runs
// into one (anastomosis: what turns threads into a net). Between neighbouring trees two cords grow toward each other
// from facing root tips until they meet: the links of the wood wide web, along which the bigger tree feeds the
// smaller. Where a sheathed tip lies shallow, a strand rises from it to just under the moss: where the net comes up,
// and mushrooms will (integration.md F2). The net's shape is grown first, its time after: every point carries the
// second the spread from the spores reaches it, so the net grows out from where they landed and fruits only once it
// has, and how much of it has grown is a function of its slice's age (coverage).
import { ROOT_STRIDE } from './roots';
import type { Root } from './roots';
import type { SoilKind, SoilSpace } from './space';
import type { Tree } from './trees';

export interface Hyphae {
  /** per point HYPHA_STRIDE floats: x in the world, view units below the forest floor, the thread's radius (as
   * ribbon.ts reads a line), then the second it grows at, how far along the net from its root it lies (view units:
   * the pulses run along it), its strand's own number 0 … 1, 1 on a link between two trees (its arc runs from the
   * feeding tree to the fed one), how deep the moss reaches above it, how far its strand fades in from its start
   * (view units of path: a thread leaving a root softly, a fork hardly), and which place the net comes up at it leads
   * to (1 + its index in `rises`; 0 none): the cord rising there and its knot, where the build-up runs to a mushroom */
  pts: Float32Array;
  /** the strands: each its first point and how many; a strand's points are consecutive. A branch starts at the point
   * of its parent it forks from (a copy of it), so every strand draws as one ribbon */
  strands: [number, number][];
  /** when the last point has grown: the net is whole from then on */
  grown: number;
  /** every point's birth, sorted: coverage() counts them */
  births: Float32Array;
  /** where the net has come up under the moss, and when: where mushrooms come up (F2). A strand rising there swells
   * into a cord near its top, fine threads climbing off its top stretch toward the moss */
  rises: { x: number; birth: number }[];
}

/** floats per point in Hyphae.pts */
export const HYPHA_STRIDE = 10;
/** at most this many points and strands: a ribbon buffer of their own, two vertices a point and two more pairs a
 * strand (its caps: its glow ends round), in 16-bit indices. The largest of 300 nets had 1005 strands, 23,565 points (6 Dec) */
export const HYPHAE_POINTS = 28000;
export const HYPHAE_STRANDS = 2300;
/** at most this many places the net comes up, this far apart at the least */
export const RISES = 12;
const RISE_APART = 150;
/** and this far from the world's sides (view units, 80 cm): a troop fruits around where the net comes up, and none
 * may stand at the edge or reach past it (user, 29 Nov; undergrowth.ts SHROOM_EDGE) */
export const RISE_EDGE = 300;
/** the net keeps off the world's sides: no root nearer a side than SIDE (view units, 70 cm) is sheathed, so no strand
 * sets out there, and a free strand nearer than that bends back in, harder the nearer (at most SIDE_BEND of a step's
 * direction). Strands ran on into a side and ended there, as if they went out of the world (user, 29 Nov) */
const SIDE = 260;
const SIDE_BEND = 0.45;
/** view units a tip grows per step */
const STEP = 6;
/** the band they keep to: from this far under the moss (view units) down to DEEP, mostly in the leafy and dark
 * horizons */
const UNDER_MOSS = 15;
const DEEP = 820;
/** a few loose strands leave the net's lower part and wander deeper, down to HYPHAE_DEEPEST: this many a net (at
 * most), from tips at least DIVE_FROM deep, a fork's chance to be one, how long one runs (steps) */
export const HYPHAE_DEEPEST = 1500;
const DIVERS = [3, 6] as const;
const DIVE_FROM = 420;
const DIVE = 0.3;
const DIVE_STEPS = [110, 200] as const;
/** how far a strand fades in from its start (view units of path). Whatever is joined at its start starts whole, so
 * the net is one piece from the roots to where it comes up: a strand on from a root's tip, a link's cord, one rising,
 * a fork off another strand (a fade opens a hole there). Only a sheath, lying along a root's bark, and a spore's,
 * starting under the moss, fade in */
const LEAD_SHEATH = 12;
const LEAD_SPORE = 10;
const LEAD_JOINED = 0;
/** how fast the fungus grows along a strand (view units a second), slower the further it branched; a link's cords
 * grow faster */
const SPEED = 100;
const LINK_SPEED = 1.4;
/** a step's chance to fork */
const FORK = 0.13;
/** how much a tip's turning changes per step, and the most it turns (radians per step): a tip keeps turning the way it
 * turned, so strands sweep in curves instead of jittering */
const WANDER = 0.09;
const TURN = 0.1;
/** how far a tip looks for another strand to fuse into */
const FUSE = 5;
const CELL = 8;
/** thickness of a strand leaving a root tip, and what each fork keeps of its parent's; a link's cords are thicker */
const THICK = 1.2;
const THIN = 0.7;
const CORD = 2.3;
/** the fungus sheathes a root's last SHEATH units of path in two threads wrapping it every WRAP units, and runs along
 * a tree's roots ALONG view units a second (from where it reached one, to the trunk and out along the others: the
 * roots are there whole from the start); at most SHEATHED roots a tree, each at least BARE long of its own */
const SHEATH = 170;
const ALONG = 170;
const WRAP = 64;
/** the spores the net starts from: this many a forest, one in each stretch of the world between its sides (SIDE in),
 * the first landing SPORE_FIRST seconds into its slice, each next SPORE_GAP later, none within SPORE_TRUNK of a trunk,
 * of SPORE_SPOTS spots the one whose nearest sheath lies nearest SPORE_DIG away (view units). Each sends a strand down
 * to that sheath, and SPORE_LOOSE more spreading out down and aside, which fuse into whatever they meet (user, 2 Dec:
 * a few spores at moss level dig down and join the roots, then it fruits) */
const SPORES: readonly [number, number] = [2, 4];
const SPORE_FIRST = 0.5;
const SPORE_GAP: readonly [number, number] = [1, 2.5];
const SPORE_TRUNK = 90;
const SPORE_SPOTS = 8;
const SPORE_DIG = 220;
/** how fast a spore's strands and their forks grow (view units a second): a slow dig, until the fungus reaches the
 * roots it lives on; the net grows at SPEED from there */
const SPORE_SPEED = 40;
const SPORE_LOOSE: readonly [number, number] = [1, 2];
/** where nothing of the spores' spread reaches a tree (a link whose cords never met, no spore's strand nor fusion
 * there), it still gets there through the soil out of sight, from tree to tree this many view units a second: late,
 * but the net ends up whole */
const CREEP = 25;
/** how much slower than the speeds and seconds above the whole net grows: every second of its spread (a spore
 * landing, a stretch of strand, a tree's roots, the soil between trees) this many times as long, so everything timed
 * from it (where it comes up, the mushrooms, coverage) follows (user, 2 Dec: more time before the mushrooms come up) */
const PACE = 1.35;
/** spreading() sorts the seconds the fungus reaches points at into slices this long (its bucket queue; exact anyway) */
const SLOT = 1 / 120;
const SHEATHED = 14;
const BARE = 50;
/** a guided strand steers this much of the way to its goal per step, and gives up after this many steps */
const STEER = 0.16;
const GUIDED = 260;
/** a piece of the net in sight that nothing joins to what a spore started grows a guided strand to the nearest point
 * of the rest within JOIN_REACH (view units), in at most JOIN_ROUNDS rounds: one may stop short, or reach another
 * piece on its own */
const JOIN_REACH = 600;
const JOIN_ROUNDS = 3;
/** the cells the search for the nearest pair goes through, ring by ring (view units) */
const JOIN_CELL = 32;
/** a sheathed tip at most this deep can send a strand up; none this close to a trunk (it would hide the mushrooms) */
const RISE_DEEP = 330;
const RISE_TRUNK = 130;
/** a rising strand swells over its last RISE_SWELL view units to RISE_CORD thick (a cord, as fungi form toward where
 * they fruit), and from its last KNOT_FROM view units KNOT fine threads climb up toward the moss, KNOT_STEPS long, up
 * to where it begins (the net never reaches into the moss): the knot a mushroom grows from */
const RISE_SWELL = 160;
const RISE_CORD = 2.8;
const KNOT: readonly [number, number] = [6, 9];
const KNOT_STEPS: readonly [number, number] = [4, 10];
const KNOT_FROM = 60;
/** a thread keeps this far from what lies buried (view units, past its own radius) */
const KEEP = 4;
const AROUND: readonly SoilKind[] = ['stone', 'treasure'];
/** a strand's corner turning more sharply than this (the cosine between its two segments: about 35°) is cut, up to
 * SOFTEN times: a tip that steered round a stone or turned to fuse bent at once, and drawn that is a hard angle */
const SHARP = 0.82;
const SOFTEN = 3;
/** floats per point while the strands are laid out and softened: x, depth, birth, arc, width, link, the rise it
 * leads to, pinned */
const ROW = 8;

/** a sheathed root tip: where it is, the way the root ran (up is + sin), the root's path length there, its tree, its
 * sheath's threads' last points (what a strand setting out there is joined to) */
interface Tip0 {
  x: number;
  d: number;
  heading: number;
  arc: number;
  tree: number;
  at: number[];
}

/**
 * The net for a forest: `r` its own random stream, its trees and their roots (roots.ts), the soil it grows through
 * (it goes around what lies buried, keeps under the moss, and claims its threads' room), the world's sides x0 … x1.
 */
export function readHyphae(
  r: () => number,
  trees: readonly Tree[],
  roots: readonly Root[],
  soil: SoilSpace,
  x0: number,
  x1: number,
): Hyphae {
  const span = (a: number, b: number) => a + (b - a) * r();
  const top = (x: number) => soil.mossDepth(x) + UNDER_MOSS;
  const X: number[] = [];
  const D: number[] = [];
  const A: number[] = [];
  const W: number[] = [];
  const L: number[] = [];
  // which rise a point leads to (1 + its index in rises; 0 none)
  const R: number[] = [];
  const owner: number[] = [];
  // each strand's points in growing order (tips grow in turns, so they interleave in X …; flattened at the end)
  const lists: number[][] = [];
  const grid = new Map<number, number[]>();
  const key = (x: number, d: number) => Math.floor(x / CELL) * 4096 + Math.floor(d / CELL);

  interface Tip {
    x: number;
    d: number;
    heading: number;
    arc: number;
    w: number;
    gen: number;
    left: number;
    strand: number;
    turn: number;
    since: number;
    /** a guided strand: the tip it grows to meet (a link's other cord), or a fixed goal (a place to come up) */
    partner?: Tip;
    goal?: [number, number];
    link: number;
    done?: boolean;
    /** a strand rising to just under the moss: it comes up there when it arrives; and which rise a strand leads to
     * (1 + index), a knot's thread from the start, a rising one once it has arrived */
    rise?: boolean;
    toward?: number;
    /** one of the loose strands wandering below the net, and how far its strand fades in from its start */
    deep?: boolean;
    /** a knot's thread: it climbs up toward the moss, the band doesn't bend it back, and fuses into nothing */
    up?: boolean;
    lead?: number;
    /** a spore's strand or a fork of one (it grows at SPORE_SPEED); a strand guided onto a point of the net (a
     * spore's digging down to its sheath, one joining a piece on its own to the rest): that point, joined to it once
     * there */
    spore?: boolean;
    onto?: number;
  }
  const tips: Tip[] = [];
  const push = (strand: number, x: number, d: number, arc: number, w: number, link = 0, toward = 0) => {
    X.push(x);
    D.push(d);
    A.push(arc);
    W.push(w);
    L.push(link);
    R.push(toward);
    owner.push(strand);
    lists[strand]!.push(X.length - 1);
    const k = key(x, d);
    const cell = grid.get(k);
    if (cell) cell.push(X.length - 1);
    else grid.set(k, [X.length - 1]);
  };
  // per strand: how far it fades in, and the seconds the fungus takes along a view unit of it
  const leads: number[] = [];
  const paces: number[] = [];
  const strand = (lead: number, pace: number) => {
    lists.push([]);
    leads.push(lead);
    paces.push(pace);
    return lists.length - 1;
  };
  // what the spread crosses besides each strand's own stretches (a, b, seconds; both ways): where two strands are joined
  // (a fork and its parent, a fused end, a strand set out from a root's tip and the sheath there), `wait` seconds on
  const edges: number[] = [];
  const join = (a: number, b: number, wait = 0) => edges.push(a, b, wait * PACE);
  const full = () => X.length >= HYPHAE_POINTS - 2 || lists.length >= HYPHAE_STRANDS;
  /** a new strand from x, d, joined at its start to the points `from` (none: a spore's), `wait` seconds after them */
  const sprout = (
    from: readonly number[],
    x: number,
    d: number,
    heading: number,
    arc: number,
    w: number,
    gen: number,
    extra: Partial<Tip> = {},
    wait = 0,
  ) => {
    if (full()) return null;
    const s = strand(
      extra.lead ?? LEAD_JOINED,
      1 / (extra.spore ? SPORE_SPEED : SPEED * Math.pow(0.88, gen) * (extra.link ? LINK_SPEED : 1)),
    );
    push(s, x, d, arc, w, extra.link ?? 0, extra.toward ?? 0);
    for (const j of from) join(j, X.length - 1, wait);
    const left = Math.round((gen === 0 ? span(90, 170) : span(25, 90) * Math.pow(0.8, gen - 1)) * (1 + 0.15 * (5 - gen)) * 0.7);
    const tip: Tip = { x, d, heading, arc, w, gen, left, strand: s, turn: 0, since: 0, link: 0, ...extra };
    tips.push(tip);
    return tip;
  };

  // the sheaths: on each tree's fine roots that end in the band, two threads wrapping the root's last stretch. The
  // fungus runs along a tree's roots through its trunk: a node of its own per tree after the points, joined to each
  // sheath's start as many seconds away as it lies along the roots (tree, point, seconds)
  const ends: Tip0[] = [];
  const trunks: number[] = [];
  // every sheath's points: where a spore's strand goes to
  const sheathed: number[] = [];
  // a point of a root: x, depth, radius, path length (from its along0, a point's distance from the last)
  const lens = new Map<Root, Float32Array>();
  const lenOf = (root: Root) => {
    let l = lens.get(root);
    if (l) return l;
    const p = root.pts;
    const n = p.length / ROOT_STRIDE;
    l = new Float32Array(n);
    l[0] = root.along0;
    for (let k = 1; k < n; k++) {
      const o = k * ROOT_STRIDE;
      l[k] = l[k - 1]! + Math.hypot(p[o]! - p[o - ROOT_STRIDE]!, p[o + 1]! - p[o + 1 - ROOT_STRIDE]!);
    }
    lens.set(root, l);
    return l;
  };
  trees.forEach((_, n) => {
    const own = roots.filter((root) => {
      if (root.tree !== n) return false;
      const p = root.pts;
      const k = p.length - ROOT_STRIDE;
      const l = lenOf(root);
      // its sheathed stretch ends at its tip: none in reach of a side
      const side = p[k]! < x0 + SIDE || p[k]! > x1 - SIDE;
      return !side && l.at(-1)! - l[0]! > BARE && p[k + 1]! < DEEP - 80 && p[k + 1]! > top(p[k]!);
    });
    // the longest first: the far-reaching fine roots, where trees meet
    own.sort((a, b) => lenOf(b).at(-1)! - lenOf(a).at(-1)!);
    for (const root of own.slice(0, SHEATHED)) {
      const p = root.pts;
      const l = lenOf(root);
      const count = p.length / ROOT_STRIDE;
      const tipLen = l[count - 1]!;
      let first = count - 1;
      while (first > 0 && l[first - 1]! > tipLen - SHEATH) first--;
      if (count - first < 3) continue;
      // two threads, each winding at its own pace (not a tidy helix), hugging the root as close as it is thick
      const threads: number[][] = [];
      for (let thread = 0; thread < 2 && !full(); thread++) {
        const s = strand(LEAD_SHEATH, 1 / ALONG);
        const phase = span(0, Math.PI * 2);
        const wrap = span(0.6, 1.4) * WRAP;
        let wound = 0;
        for (let k = first; k < count; k++) {
          const o = k * ROOT_STRIDE;
          const a = Math.max(first, k - 1) * ROOT_STRIDE;
          const b = Math.min(count - 1, k + 1) * ROOT_STRIDE;
          const tx = p[b]! - p[a]!;
          const td = p[b + 1]! - p[a + 1]!;
          const tl = Math.hypot(tx, td) || 1;
          if (k > first) wound += (l[k]! - l[k - 1]!) / (wrap * (1 + 0.45 * Math.sin(l[k]! / 23 + phase)));
          // across the root and back: seen from the side, a thread wound round it
          const across = (p[o + 2]! * 0.8 + 0.5) * Math.sin(wound * Math.PI * 2 + phase);
          const x = Math.max(x0, Math.min(x1, p[o]! - (td / tl) * across));
          const d = Math.max(top(x) - 10, Math.min(DEEP, p[o + 1]! + (tx / tl) * across));
          push(s, x, d, l[k]!, 0.6 + 0.3 * Math.min(1, p[o + 2]! / 3));
        }
        const own = lists[s]!;
        threads.push(own);
        sheathed.push(...own);
        trunks.push(n, own[0]!, l[first]! / ALONG);
      }
      // both threads of a root grow along it side by side, whichever end the fungus comes from
      if (threads.length === 2) threads[0]!.forEach((j, k) => join(j, threads[1]![k]!));
      const k = (count - 1) * ROOT_STRIDE;
      const j = (count - 2) * ROOT_STRIDE;
      ends.push({
        x: p[k]!,
        d: p[k + 1]!,
        heading: Math.atan2(-(p[k + 1]! - p[j + 1]!), p[k]! - p[j]!),
        arc: tipLen,
        tree: n,
        at: threads.map((own) => own.at(-1)!),
      });
    }
  });
  // from every sheathed tip, a strand on into the soil: the net between the roots. Not from most: a sheath with none,
  // that nothing fused into, lit up all alone as the fungus reached its tree along the roots (user, 6 Dec)
  for (const e of ends) sprout(e.at, e.x, e.d, e.heading + span(-0.6, 0.6), e.arc, THICK * span(0.8, 1.1), 2);
  // the links: between each two neighbouring trees, a cord from each one's root tip nearest the gap between them
  // (on its own side of it, if it has one there: so the cords bridge it), the two growing to meet; the arc of both runs
  // from the bigger tree (it feeds the smaller) to the other
  const byX = trees.map((_, i) => i).sort((a, b) => trees[a]!.x - trees[b]!.x);
  const links: [Tip, Tip][] = [];
  for (let i = 0; i + 1 < byX.length; i++) {
    const [a, b] = [byX[i]!, byX[i + 1]!];
    const mid = (trees[a]!.x + trees[b]!.x) / 2;
    const from = (tree: number, side: number) => {
      const own = ends.filter((e) => e.tree === tree && e.d < 520);
      const near = own.filter((e) => (e.x - mid) * side > 60);
      return (near.length ? near : own).sort((p, q) => Math.abs(p.x - mid) + p.d * 0.3 - (Math.abs(q.x - mid) + q.d * 0.3))[0];
    };
    const ea = from(a, -1);
    const eb = from(b, 1);
    if (!ea || !eb) continue;
    const feeds = trees[a]!.scale >= trees[b]!.scale;
    const ta = sprout(ea.at, ea.x, ea.d, ea.heading, ea.arc, CORD, 0, { link: 1, left: GUIDED }, 0.3);
    const tb = sprout(eb.at, eb.x, eb.d, eb.heading, eb.arc, CORD, 0, { link: 1, left: GUIDED }, 0.3);
    if (!ta || !tb) continue;
    ta.partner = tb;
    tb.partner = ta;
    links.push(feeds ? [ta, tb] : [tb, ta]);
  }
  // strands rising to just under the moss, from the shallow sheathed tips away from the trunks
  const nearTrunk = (x: number) => trees.some((t) => Math.abs(t.x - x) <= RISE_TRUNK);
  const nearEdge = (x: number) => x < x0 + RISE_EDGE || x > x1 - RISE_EDGE;
  const spots = ends.filter((e) => e.d < RISE_DEEP && !nearTrunk(e.x));
  let risen = 0;
  for (let k = 0; k < 60 && spots.length && risen < RISES; k++) {
    const e = spots.splice(Math.floor(r() * spots.length), 1)[0]!;
    const gx = e.x + span(-50, 50);
    if (nearEdge(gx) || nearTrunk(gx) || tips.some((t) => t.goal && Math.abs(t.goal[0] - gx) < RISE_APART)) continue;
    risen++;
    sprout(e.at, e.x, e.d, Math.PI / 2, e.arc, THICK, 1, { goal: [gx, top(gx) - 3], left: GUIDED, rise: true });
  }
  // the spores the net starts from, landing one after another just under the moss, one in each stretch of the world.
  // Of a few spots there, off the trunks and where nothing lies buried, the one whose nearest sheath lies nearest
  // SPORE_DIG away (the sheaths reach up under the moss: one landing on a root would join it at once, nothing to see
  // dig). Each digs a strand down to that sheath, and sends a loose one or two out down and aside. The spread starts
  // at them: a spore's point and the second it lands. They land best dig first (nearest SPORE_DIG from its sheath),
  // as the camera's story starts at the first: left to right, that was always the world's leftmost, and in a forest
  // whose roots reach up everywhere it could be one landing on a root, nothing to see dig (user, 4 Dec)
  const landed: { spore: number; miss: number }[] = [];
  const landings: number[] = [];
  const spores = SPORES[0] + Math.floor(r() * (SPORES[1] - SPORES[0] + 1));
  const stretch = (x1 - x0 - 2 * SIDE) / spores;
  let lands = SPORE_FIRST;
  for (let i = 0; i < spores; i++) {
    let [x, d, onto, miss] = [0, 0, -1, Infinity];
    for (let k = 0; k < SPORE_SPOTS; k++) {
      const sx = x0 + SIDE + stretch * (i + r());
      const sd = top(sx);
      if (k > 0 && (trees.some((t) => Math.abs(t.x - sx) < SPORE_TRUNK) || !soil.free(sx, sd, KEEP, AROUND))) continue;
      // (squared: thousands of sheath points, a few spots each)
      let to = -1;
      let near = Infinity;
      for (const j of sheathed) {
        const dx = X[j]! - sx;
        const dd = D[j]! - sd;
        if (dx * dx + dd * dd < near) {
          to = j;
          near = dx * dx + dd * dd;
        }
      }
      const off = Math.abs(Math.sqrt(near) - SPORE_DIG);
      if (k === 0 || off < miss) [x, d, onto, miss] = [sx, sd, to, off];
    }
    const dig = sprout(
      [],
      x,
      d,
      -Math.PI / 2 + span(-0.3, 0.3),
      0,
      THICK * span(0.8, 1),
      1,
      onto < 0 ? { lead: LEAD_SPORE, spore: true } : { goal: [X[onto]!, D[onto]!], left: GUIDED, lead: LEAD_SPORE, spore: true, onto },
    );
    if (!dig) break;
    const spore = X.length - 1;
    landed.push({ spore, miss });
    landings.push(lands * PACE);
    const loose = Math.round(span(...SPORE_LOOSE));
    for (let k = 0; k < loose; k++)
      sprout([spore], x, d, -Math.PI / 2 + (k % 2 ? 1 : -1) * span(0.6, 1.2), 0, THICK * span(0.6, 0.8), 2, {
        lead: LEAD_SPORE,
        spore: true,
      });
    lands += span(...SPORE_GAP);
  }
  const seeds = landed.sort((a, b) => a.miss - b.miss).flatMap((l, i) => [l.spore, landings[i]!]);
  // how many loose strands this net sends deeper
  const divers = DIVERS[0] + Math.floor(r() * (DIVERS[1] - DIVERS[0] + 1));
  let dived = 0;

  const rises: { x: number; birth: number }[] = [];
  // the point each rising strand came up at
  const risesAt: number[] = [];
  // points another strand is joined at (a fork's start, a fused end, where a link's cords met): kept where they are
  // when corners are cut, so the joins stay whole
  const pinned = new Set<number>();
  // every live tip steps once per round, so strands grown earlier are there to fuse into
  const grow = () => {
    while (tips.length && X.length < HYPHAE_POINTS - 2) {
      for (let i = tips.length - 1; i >= 0; i--) {
        const p = tips[i]!;
        if (p.done) {
          tips.splice(i, 1);
          continue;
        }
        p.turn = Math.max(-TURN, Math.min(TURN, p.turn * 0.9 + (r() - 0.5) * 2 * WANDER));
        let h = p.heading + p.turn;
        const goal = p.partner ? ([p.partner.x, p.partner.d] as const) : p.goal;
        const shallow = top(p.x);
        if (goal) {
          // steered toward its goal, still wandering a little; harder when close, so it can't circle round it
          const want = Math.atan2(-(goal[1] - p.d), goal[0] - p.x);
          const near = Math.hypot(goal[0] - p.x, goal[1] - p.d) < 80 ? 0.6 : STEER;
          h += Math.atan2(Math.sin(want - h), Math.cos(want - h)) * near;
        } else {
          // keep to the band: bend back near its edges (up is +sin), and level out a little: hyphae spread more than dive.
          // A loose strand below the net keeps going down a little instead
          let dy = Math.sin(h) * 0.96;
          if (p.d < shallow + 25 && !p.up) dy -= 0.3 * (1 - (p.d - shallow) / 25);
          if (p.deep) dy -= 0.15;
          else if (p.d > DEEP - 200) dy += 0.25 * ((p.d - DEEP + 200) / 200);
          // and back in from the world's sides
          let dx = Math.cos(h);
          if (p.x < x0 + SIDE) dx += SIDE_BEND * (1 - (p.x - x0) / SIDE);
          else if (p.x > x1 - SIDE) dx -= SIDE_BEND * (1 - (x1 - p.x) / SIDE);
          h = Math.atan2(dy, dx);
        }
        // something buried in the way: along it, toward whichever way the tip already leans (steer's angles point
        // down, these up)
        h = -soil.steer(p.x, p.d, -h, p.w / 2 + KEEP, AROUND);
        const nx = p.x + Math.cos(h) * STEP;
        let nd = p.d - Math.sin(h) * STEP;
        // a guided strand is not stopped by the band (it stays in it) nor by a stone (it tries again next round)
        if (goal) nd = Math.max(top(nx) - 10, Math.min(DEEP, nd));
        const stuck = nx < x0 || nx > x1 || !soil.free(nx, nd, p.w / 2, AROUND);
        const ceiling = p.up ? shallow - UNDER_MOSS + 1 : shallow - 15;
        const dead = p.left <= 0 || (goal ? false : stuck || nd < ceiling || nd > (p.deep ? HYPHAE_DEEPEST : DEEP));
        if (dead) {
          tips.splice(i, 1);
          continue;
        }
        if (goal && stuck) {
          p.left--;
          p.heading += (r() < 0.5 ? -1 : 1) * 0.5;
          continue;
        }
        p.arc += STEP;
        p.x = nx;
        p.d = nd;
        p.heading = h;
        p.left--;
        p.since++;
        if (p.partner && Math.hypot(p.partner.x - nx, p.partner.d - nd) < STEP * 2.5) {
          // the two cords meet: both end at the other's tip, a link between two trees
          const q = p.partner;
          const met = lists[q.strand]!.at(-1)!;
          pinned.add(met);
          push(p.strand, q.x, q.d, p.arc, p.w, 1);
          join(X.length - 1, met);
          p.done = q.done = true;
          continue;
        }
        if (p.goal && Math.hypot(p.goal[0] - nx, p.goal[1] - nd) < STEP * 2) {
          const [gx, gd] = p.goal;
          push(p.strand, gx, gd, p.arc, p.rise ? RISE_CORD : p.w);
          p.done = true;
          // a spore's strand has reached a root: joined to its sheath there (a joining strand: to the net)
          if (p.onto !== undefined) {
            join(X.length - 1, p.onto);
            pinned.add(p.onto);
          }
          if (!p.rise) continue;
          // (when, once the spread is known)
          rises.push({ x: gx, birth: 0 });
          risesAt.push(X.length - 1);
          // the cord leads to this rise, all of it; and from its top stretch fine threads climb up toward the moss, each
          // leaning a little out to its side, born after the cord has arrived: the knot it fruits from
          const toward = rises.length;
          const cord = lists[p.strand]!;
          for (const j of cord) R[j] = toward;
          pinned.add(X.length - 1);
          const from = cord.filter((j) => D[j]! < gd + KNOT_FROM);
          const n = Math.round(span(...KNOT));
          for (let k = 0; k < n; k++) {
            // more of them near the top
            const j = from[from.length - 1 - Math.floor(r() ** 2 * from.length)]!;
            pinned.add(j);
            const side = k % 2 ? 1 : -1;
            sprout(
              [j],
              X[j]!,
              D[j]!,
              Math.PI / 2 + side * span(0.1, 0.6),
              A[j]!,
              THICK * span(0.35, 0.6),
              6,
              { left: Math.round(span(...KNOT_STEPS)), toward, up: true },
              span(0.1, 0.9),
            );
          }
          continue;
        }
        // a strand fading toward its tip; a rising one swelling into a cord near the top
        let w = p.w * (!goal && p.left < 12 ? 0.55 + 0.45 * (p.left / 12) : 1);
        if (p.rise && p.goal) w += (RISE_CORD - w) * Math.max(0, 1 - Math.hypot(p.goal[0] - nx, p.goal[1] - nd) / RISE_SWELL);
        // another strand within reach: fuse into it and end here (a guided one keeps on to its goal; a loose one below
        // the net runs on, past its own forks)
        let fuse = -1;
        if (!goal && !p.deep && !p.up && p.since > 4) {
          const cx = Math.floor(nx / CELL);
          const cd = Math.floor(nd / CELL);
          for (let a = -1; a <= 1 && fuse < 0; a++)
            for (let b = -1; b <= 1 && fuse < 0; b++) {
              const cell = grid.get((cx + a) * 4096 + cd + b);
              if (!cell) continue;
              for (const j of cell) {
                const dx = X[j]! - nx;
                const dd = D[j]! - nd;
                // most points in the cells are further: the square rules them out, hypot decides the rest as before
                if (dx * dx + dd * dd > FUSE * FUSE * (1 + 1e-9) || owner[j] === p.strand || Math.hypot(dx, dd) >= FUSE) continue;
                fuse = j;
                break;
              }
            }
        }
        if (fuse >= 0) {
          pinned.add(fuse);
          push(p.strand, X[fuse]!, D[fuse]!, p.arc, w, 0, p.toward ?? 0);
          join(X.length - 1, fuse);
          tips.splice(i, 1);
          continue;
        }
        push(p.strand, nx, nd, p.arc, w, p.link, p.toward ?? 0);
        const at = X.length - 1;
        // a loose strand below the net forks only now and then: a few long threads, not a second net
        if (p.gen < 7 && p.since > 4 && r() < FORK * (goal ? 0.4 : p.deep ? 0.06 : 1)) {
          p.since = 0;
          pinned.add(at);
          const side = r() < 0.5 ? -1 : 1;
          if (!goal && !p.deep && !p.link && dived < divers && p.d > DIVE_FROM && r() < DIVE) {
            // a loose strand off down into the soil below the net, thin, running long
            dived++;
            const steps = Math.round(span(...DIVE_STEPS));
            sprout([at], nx, nd, -Math.PI / 2 + span(-0.4, 0.4), p.arc, Math.max(0.9, p.w), Math.min(p.gen + 1, 5), {
              deep: true,
              left: steps,
            });
          } else
            sprout([at], nx, nd, h + side * span(0.4, 1.1), p.arc, Math.max(0.55, (p.link ? THICK : p.w) * THIN), p.gen + 1, {
              deep: p.deep,
              spore: p.spore,
              toward: p.toward,
              up: p.up,
            });
        }
      }
    }
  };
  grow();
  // every piece of the net in sight hangs together with what the spores started. A piece nothing joins to one (a
  // tree's sheaths and the strands off them, reached only along its roots, which hardly show) grows a strand from its
  // point nearest the rest of the net to there, guided, and joined once it arrives (user, 6 Dec: lone sheaths lit up
  // on their own, sad little standalone bits). Only between points in the band a guided strand keeps to, none on a
  // rise's cord or knot
  const sporeAt = new Set(landed.map((l) => l.spore));
  const joinable = (j: number) => !R[j] && D[j]! <= DEEP && D[j]! >= top(X[j]!) - 10;
  for (let round = 0; round < JOIN_ROUNDS && !full(); round++) {
    const piece = piecesOf(X.length, lists, edges);
    const started = new Set<number>();
    for (const j of sporeAt) started.add(piece[j]!);
    // each loose piece's joinable points by JOIN_CELL cell (its column and row in a key), then every one's
    const cellOf = (j: number) => Math.floor(X[j]! / JOIN_CELL) * 4096 + Math.floor(D[j]! / JOIN_CELL);
    const add = (map: Map<number, number[]>, c: number, j: number) => {
      const own = map.get(c);
      if (own) own.push(j);
      else map.set(c, [j]);
    };
    const loose = new Map<number, Map<number, number[]>>();
    for (let j = 0; j < X.length; j++) {
      if (started.has(piece[j]!) || !joinable(j)) continue;
      let own = loose.get(piece[j]!);
      if (!own) loose.set(piece[j]!, (own = new Map()));
      add(own, cellOf(j), j);
    }
    if (!loose.size) break;
    const cells = new Map<number, number[]>();
    for (let j = 0; j < X.length; j++) if (joinable(j)) add(cells, cellOf(j), j);
    // a piece one of this round's strands goes to waits for the next round: two pieces nearest each other would
    // otherwise each send one to the other
    const planned = new Set<number>();
    for (const [at, own] of loose) {
      if (planned.has(at)) continue;
      // the nearest pair: from each of its cells, ring after ring of cells around it, until a ring lies further
      // than the nearest found so far
      let [from, to, best] = [-1, -1, JOIN_REACH * JOIN_REACH];
      for (const mine of own.values()) {
        const [ci, cd] = [Math.floor(X[mine[0]!]! / JOIN_CELL), Math.floor(D[mine[0]!]! / JOIN_CELL)];
        for (let ring = 0; (ring - 1) * JOIN_CELL < Math.sqrt(best); ring++)
          for (let i = -ring; i <= ring; i++)
            for (let k = -ring; k <= ring; k += Math.abs(i) === ring ? 1 : 2 * ring) {
              for (const b of cells.get((ci + i) * 4096 + cd + k) ?? [])
                if (piece[b] !== at)
                  for (const j of mine) {
                    const dx = X[b]! - X[j]!;
                    const dd = D[b]! - D[j]!;
                    if (dx * dx + dd * dd < best) [from, to, best] = [j, b, dx * dx + dd * dd];
                  }
            }
      }
      if (from < 0) continue;
      const tip = sprout([from], X[from]!, D[from]!, Math.atan2(-(D[to]! - D[from]!), X[to]! - X[from]!), A[from]!, THICK * THIN, 3, {
        goal: [X[to]!, D[to]!],
        left: GUIDED,
        onto: to,
      });
      if (!tip) break;
      pinned.add(from);
      planned.add(at).add(piece[to]!);
    }
    grow();
  }
  // a link's arc, so its beads run all the way from the feeding tree to the fed one: on the feeder's cord as it grew,
  // on the other's backwards from where they met
  for (const [feed, fed] of links) {
    const a = lists[feed.strand]!;
    const b = lists[fed.strand]!;
    const meet = A[a.at(-1)!]!;
    const back = A[b.at(-1)!]!;
    for (const j of b) A[j] = meet + back - A[j]!;
    if (!feed.done) for (const j of [...a, ...b]) L[j] = 0;
  }
  // when each point grows: the spread from the spores along every strand at its own pace and across its joins, through
  // each tree's roots (its node after the points), and from tree to tree through the soil where nothing else got there
  // first
  const n = X.length;
  for (let s = 0; s < lists.length; s++) {
    const l = lists[s]!;
    for (let k = 1; k < l.length; k++) join(l[k - 1]!, l[k]!, Math.hypot(X[l[k]!]! - X[l[k - 1]!]!, D[l[k]!]! - D[l[k - 1]!]!) * paces[s]!);
  }
  for (let k = 0; k < trunks.length; k += 3) join(n + trunks[k]!, trunks[k + 1]!, trunks[k + 2]!);
  for (let i = 0; i + 1 < byX.length; i++) join(n + byX[i]!, n + byX[i + 1]!, (trees[byX[i + 1]!]!.x - trees[byX[i]!]!.x) / CREEP);
  const spread = spreading(n + trees.length, edges);
  const B = spread(seeds);
  // and a place comes up only once the net there is joined to the roots it lives on: the spread again, from each
  // sheath as the fungus reached it (a spore's own strands near the moss fruit no sooner than that)
  const rooted = spread(sheathed.flatMap((j) => [j, B[j]!]));
  risesAt.forEach((j, i) => (rises[i]!.birth = rooted[j]!));
  // too few rose: the net also comes up where it reached up under the moss away from the trunks
  if (rises.length < 8) {
    const up: number[] = [];
    for (let j = 0; j < X.length; j++) if (D[j]! < top(X[j]!) + 4 && !nearTrunk(X[j]!) && !nearEdge(X[j]!)) up.push(j);
    for (let k = 0; k < 100 && up.length && rises.length < RISES; k++) {
      const j = up[Math.floor(r() * up.length)]!;
      if (rises.some((f) => Math.abs(f.x - X[j]!) < RISE_APART)) continue;
      rises.push({ x: X[j]!, birth: rooted[j]! });
      // its strand's last stretch up to there leads to it
      for (const i of lists[owner[j]!]!) if (A[i]! <= A[j]! && A[i]! > A[j]! - RISE_SWELL) R[i] = rises.length;
    }
  }
  // strand after strand, each one's points consecutive, its sharp corners cut (as long as the buffer has room); each
  // claims its threads' room in the soil. A strand's rows: ROW floats each, as soften() reads them
  const keep = lists.map((l, s) => ({ l, lead: leads[s]! })).filter(({ l }) => l.length > 1);
  let rest = keep.reduce((s, { l }) => s + l.length, 0);
  let count = 0;
  const rows = keep.map(({ l }) => {
    const raw = new Float64Array(l.length * ROW);
    l.forEach((j, k) => {
      const q = k * ROW;
      raw[q] = X[j]!;
      raw[q + 1] = D[j]!;
      raw[q + 2] = B[j]!;
      raw[q + 3] = A[j]!;
      raw[q + 4] = W[j]!;
      raw[q + 5] = L[j]!;
      raw[q + 6] = R[j]!;
      raw[q + 7] = pinned.has(j) ? 1 : 0;
    });
    rest -= l.length;
    const soft = soften(raw);
    const take = count + soft.length / ROW + rest <= HYPHAE_POINTS ? soft : raw;
    count += take.length / ROW;
    return take;
  });
  const pts = new Float32Array(count * HYPHA_STRIDE);
  const births = new Float32Array(count);
  const strands: [number, number][] = [];
  let o = 0;
  keep.forEach(({ lead }, s) => {
    const seed = (s * 0.618034) % 1;
    const strand = rows[s]!;
    const n = strand.length / ROW;
    const chain = new Float32Array(n * 3);
    strands.push([o, n]);
    for (let k = 0; k < n; k++) {
      const q = k * ROW;
      const x = strand[q]!;
      const v = (o + k) * HYPHA_STRIDE;
      pts[v] = x;
      pts[v + 1] = strand[q + 1]!;
      pts[v + 2] = strand[q + 4]! / 2;
      pts[v + 3] = strand[q + 2]!;
      pts[v + 4] = strand[q + 3]!;
      pts[v + 5] = seed;
      pts[v + 6] = strand[q + 5]!;
      pts[v + 7] = soil.mossDepth(x);
      pts[v + 8] = lead;
      pts[v + 9] = Math.round(strand[q + 6]!);
      chain[k * 3] = x;
      chain[k * 3 + 1] = strand[q + 1]!;
      chain[k * 3 + 2] = strand[q + 4]! / 2;
      births[o + k] = strand[q + 2]!;
    }
    soil.claim('hypha', 'hyphae', { kind: 'capsules', pts: chain });
    o += n;
  });
  births.sort();
  // the last birth as the shader and coverage() read it: in 32-bit floats
  return { pts, strands, grown: births.at(-1) ?? 0, births, rises };
}

/** which piece each of `count` points belongs to (a point of it, the same for all): joined along each strand of
 * `lists` and by `edges` (two points and the seconds between them, …) */
function piecesOf(count: number, lists: readonly number[][], edges: readonly number[]): Int32Array {
  const up = new Int32Array(count).map((_, i) => i);
  const find = (i: number) => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const unite = (a: number, b: number) => {
    up[find(a)] = find(b);
  };
  for (const l of lists) for (let k = 1; k < l.length; k++) unite(l[k - 1]!, l[k]!);
  for (let e = 0; e < edges.length; e += 3) unite(edges[e]!, edges[e + 1]!);
  for (let i = 0; i < count; i++) up[i] = find(i);
  return up;
}

/** the fungus spreading over `count` nodes along `edges` (two nodes and the seconds between them, …; either way): a
 * function giving the second it reaches each node from `seeds` (a node and the second it starts there, …), whichever
 * way gets there first (Dijkstra). A node nothing reaches gets the last second anything else is reached at, so the net
 * still ends up whole. The graph is laid out once for every spread over it */
function spreading(count: number, edges: readonly number[]): (seeds: readonly number[]) => Float64Array {
  // each node's edges, one after the other (compressed rows)
  const start = new Int32Array(count + 1);
  for (let e = 0; e < edges.length; e += 3) {
    start[edges[e]! + 1]! += 1;
    start[edges[e + 1]! + 1]! += 1;
  }
  for (let i = 0; i < count; i++) start[i + 1]! += start[i]!;
  const to = new Int32Array(start[count]!);
  const cost = new Float64Array(start[count]!);
  const fill = start.slice(0, count);
  for (let e = 0; e < edges.length; e += 3) {
    const a = edges[e]!;
    const b = edges[e + 1]!;
    to[fill[a]!] = b;
    cost[fill[a]!] = edges[e + 2]!;
    fill[a]! += 1;
    to[fill[b]!] = a;
    cost[fill[b]!] = edges[e + 2]!;
    fill[b]! += 1;
  }
  let longest = 0;
  for (const c of cost) longest = Math.max(longest, c);
  return (seeds) => {
    const t = new Float64Array(count).fill(Infinity);
    // a bucket queue (Dial's): each entry (node, second) in the bucket of its SLOT of seconds, buckets round a ring as
    // long as the longest edge and the seeds' span, so no two pending seconds share one; a bucket's entries come out
    // in any order, and a node reached sooner within it is taken again, so the seconds are exact. An entry later than
    // its node's best is stale and skipped. A binary heap's sifting took readGround past its budget (integration.md §7)
    let [first, latest] = [Infinity, 0];
    for (let k = 1; k < seeds.length; k += 2) [first, latest] = [Math.min(first, seeds[k]!), Math.max(latest, seeds[k]!)];
    const ring = Math.ceil((longest + latest - Math.min(first, latest)) / SLOT) + 2;
    const head = new Int32Array(ring).fill(-1);
    let cap = to.length + seeds.length;
    let node = new Int32Array(cap);
    let when = new Float64Array(cap);
    let next = new Int32Array(cap);
    let used = 0;
    let pending = 0;
    const put = (s: number, v: number) => {
      if (used === cap) {
        cap *= 2;
        const grow = <A extends Int32Array | Float64Array>(a: A, b: A) => (b.set(a), b);
        node = grow(node, new Int32Array(cap));
        when = grow(when, new Float64Array(cap));
        next = grow(next, new Int32Array(cap));
      }
      const b = Math.floor(s / SLOT) % ring;
      node[used] = v;
      when[used] = s;
      next[used] = head[b]!;
      head[b] = used++;
      pending++;
    };
    for (let k = 0; k < seeds.length; k += 2)
      if (seeds[k + 1]! < t[seeds[k]!]!) {
        t[seeds[k]!] = seeds[k + 1]!;
        put(seeds[k + 1]!, seeds[k]!);
      }
    for (let at = Math.floor(first / SLOT); pending; at++) {
      const b = at % ring;
      while (head[b]! >= 0) {
        const e = head[b]!;
        head[b] = next[e]!;
        pending--;
        const v = node[e]!;
        const s = when[e]!;
        if (s > t[v]!) continue;
        for (let k = start[v]!; k < start[v + 1]!; k++) {
          const u = to[k]!;
          const su = s + cost[k]!;
          if (su < t[u]!) {
            t[u] = su;
            put(su, u);
          }
        }
      }
    }
    let last = 0;
    for (const s of t) if (s < Infinity && s > last) last = s;
    for (let i = 0; i < count; i++) if (t[i] === Infinity) t[i] = last;
    return t;
  };
}

/** a strand's rows, ROW floats each (x, depth, then what goes along, the last one 1 where another strand is joined)
 * with its sharp corners cut: each corner turning more than SHARP gives way to two points a quarter of the way to its
 * neighbours (Chaikin's corner cutting, only where it is sharp), up to SOFTEN times; a pinned one stays, so a join
 * stays whole */
function soften(rows: Float64Array): Float64Array {
  for (let pass = 0; pass < SOFTEN; pass++) {
    const n = rows.length / ROW;
    // at most two rows for each but the ends
    const out = new Float64Array(Math.max(2, 2 * n - 2) * ROW);
    for (let i = 0; i < ROW; i++) out[i] = rows[i]!;
    let m = ROW;
    let cut = false;
    for (let k = 1; k + 1 < n; k++) {
      const a = (k - 1) * ROW;
      const p = k * ROW;
      const b = (k + 1) * ROW;
      const ux = rows[p]! - rows[a]!;
      const ud = rows[p + 1]! - rows[a + 1]!;
      const vx = rows[b]! - rows[p]!;
      const vd = rows[b + 1]! - rows[p + 1]!;
      const lu = Math.hypot(ux, ud);
      const lv = Math.hypot(vx, vd);
      if (rows[p + ROW - 1] || lu < 1e-6 || lv < 1e-6 || (ux * vx + ud * vd) / (lu * lv) > SHARP) {
        for (let i = 0; i < ROW; i++) out[m + i] = rows[p + i]!;
        m += ROW;
        continue;
      }
      // a quarter of the way to each neighbour, unpinned
      for (let side = 0; side < 2; side++) {
        const q = side ? b : a;
        for (let i = 0; i < ROW - 1; i++) out[m + i] = rows[p + i]! + (rows[q + i]! - rows[p + i]!) * 0.25;
        out[m + ROW - 1] = 0;
        m += ROW;
      }
      cut = true;
    }
    for (let i = 0; i < ROW; i++) out[m + i] = rows[(n - 1) * ROW + i]!;
    m += ROW;
    if (!cut) break;
    rows = out.subarray(0, m);
  }
  return rows;
}

/** how much of the net has grown by `age` seconds of its slice, 0 … 1 (its points born by then): what decides when
 * the forest moves on (integration.md §9) */
export function coverage(h: Hyphae, age: number): number {
  const b = h.births;
  if (!b.length) return 1;
  let lo = 0;
  let hi = b.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (b[mid]! <= age) lo = mid + 1;
    else hi = mid;
  }
  return lo / b.length;
}
