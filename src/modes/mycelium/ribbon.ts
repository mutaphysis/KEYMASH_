// MYCELIUM_'s ribbons: floor-relative polylines (roots, hyphae, a mole's tunnel, worm burrows) as meshes, one builder
// for all of them. Pure and DOM-free; gl.ts uploads them (ribbonMesh, uploadRibbons), shaders/ribbon.glsl is what
// their shaders share.
//
// A line is points of x, depth below the floor, radius, then the consumer's own floats (seed, birth, kind…): the
// soil space's capsule chains (space.ts) are this with no extra floats, so one array can claim the room and draw it.
// Per point a vertex pair across the line, each vertex at the radius times `widen` plus `pad` out from the centre
// (the margin around the line its look needs: a glow, stained earth, a pressed rim), a quad between neighbouring
// pairs; many lines in one buffer, one triangle list, one edge list for the wireframe.
//
// World y is baked here, on the CPU, from the floor's height: the centre at heightAt(x) - depth, then the pair along
// the normal of the line as it lies in the world, so a ribbon is as wide as it says on a slope too (offsetting in x
// and depth and resolving each vertex's y in the shader shears it there). Each vertex carries its own depth below the
// floor, for a look that fades out toward the floor. The floor is heightAt sampled every FLOOR_STEP units once per
// ground, linear between (within 0.01 units of it; the drawn floor is linear between columns 8 units apart):
// heightAt itself, three times a point, was most of the time a rebuild took. While the terrain eases (mixGround), the
// layer's build() runs every frame, and refloor(g) lays every line on the eased floor again: as buried things and
// trunk feet are, so all three agree with the floor and each other.
//
// Nothing is clamped to the floor or the moss: a mole's shaft opens into its hill, a worm's head pokes out of its
// mouth. Where a line may run is its reader's (under SoilSpace.mossDepth); how its look fades toward the floor its
// shader's, by the vertex's depth.

import { WORLD, heightAt } from './ground';
import type { Ground } from './ground';

/** floats per vertex before the consumer's own, and how they split into attributes (gl.ts vao(): locations 0–5):
 *   0 pos     the vertex in the world, at the ribbon's full width (the wire program reads it too)
 *   1 offset  from the centre line to the vertex: along the line's normal, mitred at a bend (pos - offset is the
 *             centre). A vertex stage narrows the ribbon or tapers a tip by moving it in along this
 *   2 across  the distance from the centre line this vertex stands for, signed: -half on the first vertex of a pair,
 *             +half on the second, half = radius * widen + pad; less where a tight bend holds the vertex short (the
 *             margin narrows there, never the line). Interpolated, it is the distance from the centre line
 *   3 along   path length from the line's start (plus its along0: a fork goes on from its parent's), in view units;
 *             with caps, below it before the first point and past the end after the last
 *   4 radius  the line's radius at the point
 *   5 depth   this vertex's depth below the floor (negative: above it)
 * With caps one more (location 6), the same on all of a line's vertices:
 *   6 ends    the path length at its first point and at its last (where ribbonDist rounds it off) */
export const RIBBON_SIZES = [2, 2, 1, 1, 1, 1] as const;
export const RIBBON_FLOATS = 8;
export const CAP_SIZES = [2] as const;
export const CAP_FLOATS = 2;
/** floats per input point before the extra ones: x, depth below the floor (or y, for world lines), radius */
export const POINT_FLOATS = 3;
/** how far a bend's mitre may reach out, in half widths: a sharper bend is cut short there instead of spiking */
export const MITER_LIMIT = 2;
/** 16-bit indices */
const MAX_VERTICES = 65536;
/** shorter segments count as none (duplicate points): the line goes on in the direction it had */
const EPS = 1e-3;
/** a triangle turning the wrong way by less than this (twice its area, view units²) is a rounding error, not a fold */
const FOLD = 1e-6;
/** the floor's height is sampled this many view units apart, out to this far past the world's sides (further out,
 * heightAt itself) */
const FLOOR_STEP = 2;
const FLOOR_MARGIN = 400;
const FLOOR_N = Math.ceil((WORLD.x1 - WORLD.x0 + 2 * FLOOR_MARGIN) / FLOOR_STEP) + 1;
const FLOOR_X0 = WORLD.x0 - FLOOR_MARGIN;

export interface RibbonOptions {
  /** floats per point after x, depth and radius, copied to both of its vertices (after the fixed ones) */
  extra?: number;
  /** a pair past each end, half a width out along the line (along below the start, past the end), and the line's
   * ends on each vertex (CAP_SIZES), so a shader can round them off (ribbonDist); each line takes two more pairs */
  caps?: boolean;
  /** points are x and world y, not depth below the floor: a path over the floor's surface and up the bark (06's
   * snail trails, a walker's path) rather than through the soil. Each vertex's depth is still heightAt under it */
  world?: boolean;
}

/** how far out a line's ribbon reaches from its centre: radius * widen + pad (view units) */
export interface Reach {
  widen: number;
  pad: number;
}

/**
 * A buffer of ribbons, preallocated for `points` points in at most `lines` lines; rebuilding allocates nothing.
 * add() reserves a line's room (`room` points, its count by default: a growing line reserves what it will reach) and
 * writes it; set() writes it again in place (more points, a crawl) without touching the others; refloor() writes
 * every line again on another floor. A line's points past its count repeat its last pair (no area). clear() forgets
 * every line (a new forest). Upload from `verts` the floats between dirtyLo and dirtyHi; the index lists whole when
 * `topology` changed, else the indices between triLo/triHi and edgeLo/edgeHi (a quad's diagonal turned over: see
 * write). gl.ts uploadRibbons does it all.
 */
export class Ribbons {
  /** vertices: RIBBON_FLOATS (+ CAP_FLOATS) + extra floats each, two per point (pair), lines one after the other */
  readonly verts: Float32Array;
  /** triangle indices, two triangles per quad between neighbouring pairs, and edge indices (gl.LINES: per quad its
   * two long sides, its rung and its diagonal; each line's last rung) */
  readonly tris: Uint16Array;
  readonly edges: Uint16Array;
  /** floats per vertex, per input point; where in a vertex the extra floats start; the fixed attributes' sizes
   * (RIBBON_SIZES, then CAP_SIZES with caps): the consumer's follow */
  readonly stride: number;
  readonly pointStride: number;
  readonly extraAt: number;
  readonly sizes: readonly number[];
  readonly caps: boolean;
  readonly world: boolean;
  /** in use: vertices (including each line's spare room), triangle indices, edge indices, lines */
  vertexCount = 0;
  triCount = 0;
  edgeCount = 0;
  lineCount = 0;
  /** written since the last clean(): the floats of verts [dirtyLo, dirtyHi), the indices of tris [triLo, triHi) and
   * of edges [edgeLo, edgeHi) */
  dirtyLo = Infinity;
  dirtyHi = 0;
  triLo = Infinity;
  triHi = 0;
  edgeLo = Infinity;
  edgeHi = 0;
  /** goes up whenever lines are added or cleared: upload the index lists whole */
  topology = 0;

  // per line: its first pair, its pairs (room, and the caps), its first triangle and edge index, its reach, its source
  private readonly linePair: Int32Array;
  private readonly linePairs: Int32Array;
  private readonly lineTri: Int32Array;
  private readonly lineEdge: Int32Array;
  private readonly lineWiden: Float32Array;
  private readonly linePad: Float32Array;
  private readonly srcPts: (ArrayLike<number> | null)[];
  private readonly srcFirst: Int32Array;
  private readonly srcCount: Int32Array;
  private readonly srcAlong: Float64Array;
  private pairCount = 0;
  private readonly pairCap: number;
  // scratch for one line: centres in the world, the segments' directions and lengths (twice: filled from before and
  // from after, write()), path length, radius
  private readonly cx: Float64Array;
  private readonly cy: Float64Array;
  private readonly sx: Float64Array;
  private readonly sy: Float64Array;
  private readonly sl: Float64Array;
  private readonly tx: Float64Array;
  private readonly ty: Float64Array;
  private readonly tl: Float64Array;
  private readonly al: Float64Array;
  private readonly rad: Float64Array;
  // the floor sampled (FLOOR_STEP), for the ground it was sampled from
  private readonly floorY = new Float64Array(FLOOR_N);
  private floorOf: Pick<Ground, 'waves' | 'bumps'> | null = null;
  // the line being written: its ends (path length), for the caps' attribute
  private start = 0;
  private end = 0;

  /** samples the floor of `g`, unless it is the ground sampled last (grounds are never changed, only replaced) */
  private sample(g: Pick<Ground, 'waves' | 'bumps'>): void {
    if (this.floorOf === g) return;
    this.floorOf = g;
    for (let i = 0; i < FLOOR_N; i++) this.floorY[i] = heightAt(g, FLOOR_X0 + i * FLOOR_STEP);
  }

  /** the sampled floor's height at x */
  private floorAt(x: number): number {
    const f = (x - FLOOR_X0) / FLOOR_STEP;
    const i = Math.floor(f);
    if (i < 0 || i >= FLOOR_N - 1) return heightAt(this.floorOf!, x);
    const y = this.floorY;
    return y[i]! + (y[i + 1]! - y[i]!) * (f - i);
  }

  constructor(points: number, lines: number, opts: RibbonOptions = {}) {
    const extra = Math.max(0, Math.floor(opts.extra ?? 0));
    this.caps = opts.caps ?? false;
    this.world = opts.world ?? false;
    this.extraAt = RIBBON_FLOATS + (this.caps ? CAP_FLOATS : 0);
    this.stride = this.extraAt + extra;
    this.pointStride = POINT_FLOATS + extra;
    this.sizes = this.caps ? [...RIBBON_SIZES, ...CAP_SIZES] : RIBBON_SIZES;
    const pairs = points + (this.caps ? 2 * lines : 0);
    this.pairCap = pairs;
    if (2 * pairs > MAX_VERTICES) throw new RangeError(`Ribbons: ${2 * pairs} vertices, 16-bit indices hold ${MAX_VERTICES}`);
    this.verts = new Float32Array(2 * pairs * this.stride);
    this.tris = new Uint16Array(6 * pairs);
    this.edges = new Uint16Array(8 * pairs + 2 * lines);
    this.linePair = new Int32Array(lines);
    this.linePairs = new Int32Array(lines);
    this.lineTri = new Int32Array(lines);
    this.lineEdge = new Int32Array(lines);
    this.lineWiden = new Float32Array(lines);
    this.linePad = new Float32Array(lines);
    this.srcPts = Array.from({ length: lines }, () => null);
    this.srcFirst = new Int32Array(lines);
    this.srcCount = new Int32Array(lines);
    this.srcAlong = new Float64Array(lines);
    this.cx = new Float64Array(points);
    this.cy = new Float64Array(points);
    this.sx = new Float64Array(points);
    this.sy = new Float64Array(points);
    this.sl = new Float64Array(points);
    this.tx = new Float64Array(points);
    this.ty = new Float64Array(points);
    this.tl = new Float64Array(points);
    this.al = new Float64Array(points);
    this.rad = new Float64Array(points);
  }

  /** forgets every line (a new forest); what is in verts stays until written over */
  clear(): void {
    this.vertexCount = this.triCount = this.edgeCount = this.lineCount = this.pairCount = 0;
    this.srcPts.fill(null);
    this.topology++;
  }

  /**
   * Adds a line: `count` points of `pts` from point `first` (pointStride floats each), on floor `g`, reaching
   * `reach` out; `room` points reserved (at least count); path length starting at `along0`. Returns its id, or -1
   * when the buffer is full (the line is left out). `pts` is kept for refloor(): change it only with set().
   */
  add(
    g: Pick<Ground, 'waves' | 'bumps'>,
    pts: ArrayLike<number>,
    first: number,
    count: number,
    reach: Reach,
    room = count,
    along0 = 0,
  ): number {
    room = Math.max(1, room, count);
    const pairs = room + (this.caps ? 2 : 0);
    const id = this.lineCount;
    if (id >= this.linePair.length || room > this.cx.length || this.pairCount + pairs > this.pairCap) return -1;
    this.lineCount++;
    this.linePair[id] = this.pairCount;
    this.linePairs[id] = pairs;
    this.lineTri[id] = this.triCount;
    this.lineEdge[id] = this.edgeCount;
    this.lineWiden[id] = Number.isFinite(reach.widen) ? Math.max(0, reach.widen) : 1;
    this.linePad[id] = Number.isFinite(reach.pad) ? Math.max(0, reach.pad) : 0;
    // a quad between each two neighbouring pairs, split along the diagonal from its first pair's second vertex
    // (write() may turn it over)
    const a0 = 2 * this.pairCount;
    for (let q = 0; q < pairs - 1; q++) this.quad(this.triCount + 6 * q, this.edgeCount + 8 * q, a0 + 2 * q, false);
    this.triCount += 6 * (pairs - 1);
    this.edgeCount += 8 * (pairs - 1);
    const last = a0 + 2 * (pairs - 1);
    this.edges[this.edgeCount++] = last;
    this.edges[this.edgeCount++] = last + 1;
    this.pairCount += pairs;
    this.vertexCount = 2 * this.pairCount;
    this.topology++;
    this.set(id, g, pts, first, count, along0);
    return id;
  }

  /** the quad from vertex a (a, a + 1 one pair, a + 2, a + 3 the next): its triangles at ti, its edges at ei, split
   * along a + 1 … a + 2, or a … a + 3 when `flip` */
  private quad(ti: number, ei: number, a: number, flip: boolean): void {
    const t = this.tris;
    const e = this.edges;
    t[ti] = a;
    t[ti + 1] = a + 1;
    t[ti + 2] = flip ? a + 3 : a + 2;
    t[ti + 3] = flip ? a : a + 1;
    t[ti + 4] = a + 3;
    t[ti + 5] = a + 2;
    e[ei] = a;
    e[ei + 1] = a + 2;
    e[ei + 2] = a + 1;
    e[ei + 3] = a + 3;
    e[ei + 4] = a;
    e[ei + 5] = a + 1;
    e[ei + 6] = flip ? a : a + 1;
    e[ei + 7] = flip ? a + 3 : a + 2;
  }

  /** writes line `id` again: `count` points of `pts` from `first` (at most its room: the rest are left out), the
   * others untouched. Its reach stays as added */
  set(id: number, g: Pick<Ground, 'waves' | 'bumps'>, pts: ArrayLike<number>, first: number, count: number, along0 = 0): void {
    if (id < 0 || id >= this.lineCount) return;
    this.srcPts[id] = pts;
    this.srcFirst[id] = first;
    this.srcCount[id] = count;
    this.srcAlong[id] = along0;
    this.write(id, g);
  }

  /** every line again on floor `g`, from the points it was given (the terrain eased) */
  refloor(g: Pick<Ground, 'waves' | 'bumps'>): void {
    for (let id = 0; id < this.lineCount; id++) this.write(id, g);
  }

  /** the triangle indices of lines `a` … `b` - 1 (added one after the other): the first, how many. A layer drawing a
   * group of lines with something of its own (a tree's roots in its bark) keeps their ids */
  trisOf(a: number, b = a + 1): [number, number] {
    if (a >= b || a < 0 || b > this.lineCount) return [0, 0];
    const end = b < this.lineCount ? this.lineTri[b]! : this.triCount;
    return [this.lineTri[a]!, end - this.lineTri[a]!];
  }

  /** the upload has taken what was written */
  clean(): void {
    this.dirtyLo = this.triLo = this.edgeLo = Infinity;
    this.dirtyHi = this.triHi = this.edgeHi = 0;
  }

  private write(id: number, g: Pick<Ground, 'waves' | 'bumps'>): void {
    const pts = this.srcPts[id];
    if (!pts) return;
    this.sample(g);
    const P = this.pointStride;
    const S = this.stride;
    const extra = P - POINT_FLOATS;
    const caps = this.caps;
    const pairs = this.linePairs[id]!;
    const room = pairs - (caps ? 2 : 0);
    const first = this.srcFirst[id]!;
    // what the array holds of it, at most its room
    const n = Math.max(0, Math.min(this.srcCount[id]!, room, Math.floor(pts.length / P) - first));
    const widen = this.lineWiden[id]!;
    const pad = this.linePad[id]!;
    const { cx, cy, sx, sy, sl, tx, ty, tl, al, rad } = this;
    const v = this.verts;
    const o0 = 2 * this.linePair[id]! * S;
    const o1 = o0 + 2 * pairs * S;
    if (o0 < this.dirtyLo) this.dirtyLo = o0;
    if (o1 > this.dirtyHi) this.dirtyHi = o1;
    if (n === 0) {
      v.fill(0, o0, o1);
      return;
    }

    // the centres in the world; an x or depth not a number keeps the point before's (a duplicate, at the start the
    // floor at 0), a radius not a positive number is 0
    for (let k = 0; k < n; k++) {
      const p = (first + k) * P;
      let x = pts[p]!;
      let d = pts[p + 1]!;
      const r = pts[p + 2]!;
      if (!Number.isFinite(x)) x = k ? cx[k - 1]! : 0;
      if (!Number.isFinite(d)) d = k ? (this.world ? cy[k - 1]! : this.floorAt(x) - cy[k - 1]!) : 0;
      cx[k] = x;
      cy[k] = this.world ? d : this.floorAt(x) - d;
      rad[k] = r > 0 && r < Infinity ? r : 0;
    }
    // the segments' directions and lengths; one too short to have a direction (a duplicate point) is NaN for now
    let firstReal = -1;
    let lastReal = -1;
    for (let k = 0; k < n - 1; k++) {
      const dx = cx[k + 1]! - cx[k]!;
      const dy = cy[k + 1]! - cy[k]!;
      const l = Math.hypot(dx, dy);
      if (l > EPS) {
        sx[k] = dx / l;
        sy[k] = dy / l;
        sl[k] = l;
        if (firstReal < 0) firstReal = k;
        lastReal = k;
      } else {
        sl[k] = 0;
        sx[k] = NaN;
      }
    }
    // path length: real lengths only, so duplicates add nothing
    al[0] = this.srcAlong[id]!;
    for (let k = 0; k < n - 1; k++) al[k + 1] = al[k]! + sl[k]!;
    // where a segment has no direction, the way into a point is the last real one before it (sx), the way out the
    // next real one after it (tx), so a run of points in one place shares one bend and one pair; at the ends the
    // first or last real one, and a line all in one place points along +x
    let lx = lastReal < 0 ? 1 : sx[lastReal]!;
    let ly = lastReal < 0 ? 0 : sy[lastReal]!;
    let ll = lastReal < 0 ? 0 : sl[lastReal]!;
    for (let k = n - 2; k >= 0; k--) {
      if (!Number.isNaN(sx[k]!)) {
        lx = sx[k]!;
        ly = sy[k]!;
        ll = sl[k]!;
      }
      tx[k] = lx;
      ty[k] = ly;
      tl[k] = ll;
    }
    lx = firstReal < 0 ? 1 : sx[firstReal]!;
    ly = firstReal < 0 ? 0 : sy[firstReal]!;
    ll = firstReal < 0 ? 0 : sl[firstReal]!;
    for (let k = 0; k < n - 1; k++) {
      if (Number.isNaN(sx[k]!)) {
        sx[k] = lx;
        sy[k] = ly;
        sl[k] = ll;
      } else {
        lx = sx[k]!;
        ly = sy[k]!;
        ll = sl[k]!;
      }
    }
    // the way out of the first point, into the last
    const fx = n > 1 ? tx[0]! : 1;
    const fy = n > 1 ? ty[0]! : 0;
    const ex = n > 1 ? sx[n - 2]! : 1;
    const ey = n > 1 ? sy[n - 2]! : 0;

    this.start = al[0]!;
    this.end = al[n - 1]!;
    let o = o0;
    if (caps) {
      const r = rad[0]!;
      const half = r * widen + pad;
      o = this.pair(o, cx[0]! - fx * half, cy[0]! - fy * half, -fy * half, fx * half, half, al[0]! - half, r, pts, first * P, extra);
    }
    for (let k = 0; k < n; k++) {
      // the ways in and out of the point (an end: its one segment's), and the lengths of the segments they are
      const ix = k > 0 ? sx[k - 1]! : fx;
      const iy = k > 0 ? sy[k - 1]! : fy;
      const ox = k < n - 1 ? tx[k]! : ex;
      const oy = k < n - 1 ? ty[k]! : ey;
      const short = Math.min(k > 0 ? sl[k - 1]! : Infinity, k < n - 1 ? tl[k]! : Infinity);
      const r = rad[k]!;
      const half = r * widen + pad;
      // the mitre: along the bisector of the two normals, as far out as keeps both edges `half` from the line,
      // no further than MITER_LIMIT half widths
      let bx = -iy - oy;
      let by = ix + ox;
      const bl = Math.hypot(bx, by);
      const cross = ix * oy - iy * ox;
      // how far from the line a vertex is per unit along the bisector (cos of half the turn)
      let cos = 1;
      let m: number;
      let mIn: number;
      let inner = 0;
      if (bl < 1e-9) {
        // it turns right back: both sides are inside the turn
        bx = -iy;
        by = ix;
        m = MITER_LIMIT * half;
        mIn = Math.min(m, Math.max(0.5 * short, r));
        inner = 2;
      } else {
        bx /= bl;
        by /= bl;
        cos = -bx * iy + by * ix;
        m = half / Math.max(cos, 1 / MITER_LIMIT);
        // inside a turn tighter than the ribbon is wide, the vertex stays short of the turn's centre (about half the
        // shorter neighbouring segment over sin of half the turn), else that side folds back over the quads before
        // it; but no closer than the line's radius, so the line itself stays covered (only a line bent tighter
        // than its own radius folds: the margin around it gives way first)
        const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
        const keep = r / Math.max(cos, 1 / MITER_LIMIT);
        mIn = sin > 1e-9 ? Math.min(m, Math.max((0.5 * short) / sin, keep)) : m;
        inner = cross > 0 ? 1 : cross < 0 ? -1 : 0;
      }
      const mNeg = inner === -1 || inner === 2 ? mIn : m;
      const mPos = inner === 1 || inner === 2 ? mIn : m;
      // across: how far from the line the vertex really is (a side held short says so, and its margin narrows
      // there instead of the line squeezing)
      const aNeg = Math.min(half, mNeg * cos);
      const aPos = Math.min(half, mPos * cos);
      o = this.pairAsym(o, cx[k]!, cy[k]!, bx, by, mNeg, mPos, aNeg, aPos, al[k]!, r, pts, (first + k) * P, extra);
    }
    // the spare room repeats the last pair, then the cap past the end
    const lastPair = o - 2 * S;
    const spare = room - n;
    for (let s = 0; s < spare; s++) {
      v.copyWithin(o, lastPair, lastPair + 2 * S);
      o += 2 * S;
    }
    if (caps) {
      const k = n - 1;
      const r = rad[k]!;
      const half = r * widen + pad;
      this.pair(o, cx[k]! + ex * half, cy[k]! + ey * half, -ey * half, ex * half, half, al[k]! + half, r, pts, (first + k) * P, extra);
    }
    this.diagonals(id);
  }

  /**
   * Splits each quad of line `id` along the diagonal that keeps both its triangles turning the ribbon's way
   * (clockwise: a pair's first vertex is on the right of the line's way). At a bend tighter than the ribbon is wide,
   * the inner side's vertex is held short of the turn's centre (write), which dents the quads beside it in; split
   * along the other diagonal they stay unfolded. Only a quad whose split turns over is written (and marked).
   */
  private diagonals(id: number): void {
    const v = this.verts;
    const t = this.tris;
    const S = this.stride;
    const pairs = this.linePairs[id]!;
    const a0 = 2 * this.linePair[id]!;
    const t0 = this.lineTri[id]!;
    const e0 = this.lineEdge[id]!;
    for (let q = 0; q < pairs - 1; q++) {
      const a = a0 + 2 * q;
      const ti = t0 + 6 * q;
      const ax = v[a * S]!;
      const ay = v[a * S + 1]!;
      const bx = v[(a + 1) * S]!;
      const by = v[(a + 1) * S + 1]!;
      const cx = v[(a + 2) * S]!;
      const cy = v[(a + 2) * S + 1]!;
      const dx = v[(a + 3) * S]!;
      const dy = v[(a + 3) * S + 1]!;
      // signed areas (twice): clockwise is negative
      const abc = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const bdc = (dx - bx) * (cy - by) - (dy - by) * (cx - bx);
      const abd = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      const adc = (dx - ax) * (cy - ay) - (dy - ay) * (cx - ax);
      const flip = !(abc <= FOLD && bdc <= FOLD) && abd <= FOLD && adc <= FOLD;
      if (flip === (t[ti + 2] === a + 3)) continue;
      const ei = e0 + 8 * q;
      this.quad(ti, ei, a, flip);
      if (ti < this.triLo) this.triLo = ti;
      if (ti + 6 > this.triHi) this.triHi = ti + 6;
      if (ei < this.edgeLo) this.edgeLo = ei;
      if (ei + 8 > this.edgeHi) this.edgeHi = ei + 8;
    }
  }

  /** a pair at centre (x, y), its vertices at ∓(nx, ny); the rest as pairAsym. Returns the next offset */
  private pair(
    o: number,
    x: number,
    y: number,
    nx: number,
    ny: number,
    half: number,
    along: number,
    r: number,
    pts: ArrayLike<number>,
    p: number,
    extra: number,
  ): number {
    const l = Math.hypot(nx, ny);
    const ux = l > 0 ? nx / l : 0;
    const uy = l > 0 ? ny / l : 1;
    return this.pairAsym(o, x, y, ux, uy, l, l, half, half, along, r, pts, p, extra);
  }

  /** a pair at centre (x, y) along unit (bx, by): its first vertex mNeg back, its second mPos out, standing for
   * aNeg and aPos from the line (across); the point's along, radius and extras (from pts at p). Returns the next
   * offset */
  private pairAsym(
    o: number,
    x: number,
    y: number,
    bx: number,
    by: number,
    mNeg: number,
    mPos: number,
    aNeg: number,
    aPos: number,
    along: number,
    r: number,
    pts: ArrayLike<number>,
    p: number,
    extra: number,
  ): number {
    const v = this.verts;
    for (let side = -1; side <= 1; side += 2) {
      const m = side < 0 ? mNeg : mPos;
      const qx = bx * m * side;
      const qy = by * m * side;
      const px = x + qx;
      const py = y + qy;
      v[o] = px;
      v[o + 1] = py;
      v[o + 2] = qx;
      v[o + 3] = qy;
      v[o + 4] = side < 0 ? -aNeg : aPos;
      v[o + 5] = along;
      v[o + 6] = r;
      v[o + 7] = this.floorAt(px) - py;
      if (this.caps) {
        v[o + 8] = this.start;
        v[o + 9] = this.end;
      }
      const e = o + this.extraAt;
      for (let i = 0; i < extra; i++) v[e + i] = pts[p + POINT_FLOATS + i]!;
      o += this.stride;
    }
    return o;
  }
}
