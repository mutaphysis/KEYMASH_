// The trees' roots, grown from each trunk's foot down into the soil (after mycelium/04-roots, as 08 merged it). Pure
// and DOM-free. A few thick main roots leave the foot, the outer ones spreading out under the floor, the middle ones
// sinking; each wanders, tapers and forks into thinner ones, slides along the stones and treasure in its way (the
// soil's one rule, SoilSpace.steer) and keeps under the moss. Points are floor-relative (x, depth below the floor), so
// an easing floor carries them along; each root claims its room in the soil, so what comes later (tunnels, burrows)
// can keep clear of it.
import { TREE_SINK, WORLD } from './ground';
import type { SoilKind, SoilSpace } from './space';
import { TREE_SCALE } from './trees';
import type { Tree } from './trees';

/** one root: its tree; per point x, depth below the floor, radius, and how deep the moss reaches above it (its shader
 * fades the root in as it leaves the moss); its path length at its first point (a fork goes on from its parent's) */
export interface Root {
  tree: number;
  pts: Float32Array;
  along0: number;
}

/** floats per point in Root.pts: what ribbon.ts reads (x, depth, radius) and the moss's depth there */
export const ROOT_STRIDE = 4;
/** at most this many points over every root, in at most this many roots (a ribbon buffer of their own: ribbon.ts) */
export const ROOT_POINTS = 12000;
export const ROOT_LINES = 2400;
/** how fast the roots grow in (view units of path a second), and how long a growing tip tapers: a root is whole at
 * path length l after (l + ROOT_TIP) / ROOT_GROW seconds of its slice's age; the fungus follows by that */
export const ROOT_GROW = 170;
export const ROOT_TIP = 60;
const TREE_POINTS = ROOT_POINTS / 8;
/** where the main roots leave the foot: this far under the trunk's sunk foot (TREE_SINK), in the moss that hides it.
 * Added in readRoots: ground.ts reads the world, which reads this, so nothing of ground.ts is read at the top level */
const START = 3;
/** how far under the moss a root's course keeps (its top, view units): one running up turns down within this */
const CLEAR = 25;
const DEEPEST = 1150;
/** thinner than this, a root ends */
const TIP = 0.9;
/** what a root goes around */
const AROUND: readonly SoilKind[] = ['stone', 'treasure'];

/** the roots of every tree, in the trees' order, from stream `r`; each claims its room in `soil` */
export function readRoots(r: () => number, trees: readonly Tree[], soil: SoilSpace): Root[] {
  const span = (a: number, b: number) => a + (b - a) * r();
  const out: Root[] = [];
  const pts: number[] = [];
  let total = 0;
  trees.forEach((t, n) => {
    const s = TREE_SCALE * t.scale;
    let budget = TREE_POINTS;
    // [x, depth, angle (0 along +x, π/2 straight down), radius, path length, how fast it tapers, its course]
    const queue: [number, number, number, number, number, number, number][] = [];
    const mains = 6 + Math.floor(r() * 4);
    for (let i = 0; i < mains; i++) {
      // (clamped: the jitter takes the outermost past ±1, where the dip's power below would be NaN)
      const o = Math.max(-1, Math.min(1, (i / (mains - 1)) * 2 - 1 + span(-0.12, 0.12)));
      const side = Math.abs(o) < 0.15 ? (r() < 0.5 ? -1 : 1) : Math.sign(o);
      // the outer ones flare out nearly level (they hold the tree), the middle ones dive; each leaves the foot
      // steeper than its course, so it bends out of the moss into the soil before it runs on
      const dip = 0.1 + (1 - Math.abs(o)) ** 1.5 * span(0.8, 1.25);
      const aim = side > 0 ? dip : Math.PI - dip;
      const rad = (10 + 9 * (1 - Math.abs(o)) + span(0, 6)) * s;
      queue.push([t.x + o * 85 * s, TREE_SINK + START + span(0, 12), aim + side * 0.7, rad, 0, span(420, 600) * s, aim]);
    }
    while (queue.length && budget > 0 && total < ROOT_POINTS && out.length < ROOT_LINES) {
      const next = queue.shift()!;
      const decay = next[5];
      let [x, d, a, rad, len, , aim] = next;
      const along0 = len;
      pts.length = 0;
      pts.push(x, d, rad, soil.mossDepth(x));
      // a slow wander of its own: the bend keeps turning the same way a while, so the course curves instead of
      // jittering
      let bend = 0;
      while (rad > TIP && budget-- > 0) {
        const step = Math.min(9, Math.max(3, rad * 0.7));
        bend = bend * 0.8 + (r() - 0.5) * 0.11;
        aim += bend * 0.5;
        // gravity on the course: thin ends droop, thick ones mostly hold it
        aim += turn(aim, Math.PI / 2) * 0.002 * (1 + 12 / rad);
        // keep under the moss: a course running up turns down near it
        if (d - rad < soil.mossDepth(x) + CLEAR && Math.sin(aim) < 0.15) aim += turn(aim, Math.PI / 2) * 0.06;
        a += turn(a, aim) * 0.07 + bend * 0.5;
        // a stone in the way: along it, to the side the root already leans to, so it wraps the stone
        a = soil.steer(x, d, a, rad, AROUND);
        x += Math.cos(a) * step;
        d += Math.sin(a) * step;
        len += step;
        // tapering by its share, and by a little more however thin, so thin ends stop instead of trailing on
        rad = rad * Math.exp(-step / decay) - step * 0.006;
        if (d > DEEPEST || x < WORLD.x0 || x > WORLD.x1) break;
        // the main roots flare where they leave the trunk, as a buttress does
        pts.push(x, d, Math.max(rad, 0) * (1 + 0.8 * Math.exp(-len / 45)), soil.mossDepth(x));
        // forks: a thinner root off to one side, the parent a little thinner for it
        if (rad > 2.2 && r() < step / 75) {
          const share = span(0.4, 0.72);
          const off = a + span(0.35, 0.95) * (r() < 0.5 ? -1 : 1);
          queue.push([x, d, off, rad * share, len, decay * span(0.45, 0.8), off]);
          rad *= 0.88;
        } else if (rad < 5 && r() < step / 45) {
          // rootlets: short hairs off the thin ends
          const off = a + span(0.6, 1.3) * (r() < 0.5 ? -1 : 1);
          queue.push([x, d, off, Math.min(rad, 1.6), len, span(20, 45), off]);
        }
      }
      const count = Math.min(pts.length / ROOT_STRIDE, ROOT_POINTS - total);
      if (count < 2) continue;
      const root: Root = { tree: n, pts: new Float32Array(pts.slice(0, count * ROOT_STRIDE)), along0 };
      total += count;
      out.push(root);
      soil.claim('root', 'roots', { kind: 'capsules', pts: capsules(root.pts) });
    }
  });
  return out;
}

/** a root's points as the soil's capsule chain: x, depth, radius each */
function capsules(pts: Float32Array): Float32Array {
  const n = pts.length / ROOT_STRIDE;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(pts.subarray(i * ROOT_STRIDE, i * ROOT_STRIDE + 3), i * 3);
  return c;
}

/** the turn from angle `from` to `to`, the short way round (-π … π) */
function turn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
