// The trees' roots (roots.ts) at the `soil.roots` anchor, over the soil and under the trunks, whose feet hide where
// they leave: one ribbon buffer (ribbon.ts) built at the shadow's width, with caps (so each vertex knows where its
// root starts: roots.frag fades a fork in out of its parent), drawn twice: every root's
// soft shadow first (so no root's shadow darkens another's bark), then the bark, tree by tree from the back, each in
// its own trunk's picture (the trunks' kind holds it: the slice's trunks layer stands the same trees). A forest's
// roots are there whole from the start; the mycelium grows along them.
import { TREE_PAGES } from '../assets';
import type { Ground } from '../ground';
import { ROOT_LINES, ROOT_POINTS, ROOT_STRIDE } from '../roots';
import type { Root } from '../roots';
import { Ribbons } from '../ribbon';
import { trunkFrame } from '../trees';
import { ROOTS, partOf } from '../world';
import type { GL } from '../../../engine/gl';
import { ribbonMesh, uploadRibbons } from '../gl';
import type { RibbonMesh } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import type { TrunkKind } from './trunks';

/** the shadow: this many radii and view units more either side of the line (the ribbons are built this wide), this
 * dark; the bark: one radius and a unit more (room for its edge's antialiasing) */
const SHADOW_WIDEN = 3;
const SHADOW_PAD = 4;
const SHADOW = 0.7;
const BARK_PAD = 1;
/** texels of bark per view unit along a thick root, and the soil's shade they lie in */
const BARK_SCALE = 2.2;
const DIM = 0.8;
const WIRE: RGBA = [1, 0.3, 0.55, 0.85];

export class RootKind implements LayerKind {
  readonly id = 'roots';
  readonly anchors: readonly Anchor[] = ['soil.roots'];
  constructor(private trunks: TrunkKind) {}
  setup(): void {}
  upload(): void {}
  slice(): Layer {
    return new RootLayer(this.trunks);
  }
}

class RootLayer implements Layer {
  private ribbons = new Ribbons(ROOT_POINTS, ROOT_LINES, { extra: ROOT_STRIDE - 3, caps: true });
  private mesh: RibbonMesh | null = null;
  /** the roots laid out (their identity: an edit's ground swaps them halfway), the floor they lie on */
  private roots: readonly Root[] | null = null;
  private floor: Ground | null = null;
  /** per tree its lines (first, end), and the trees from the back */
  private lines: [number, number][] = [];
  private back: number[] = [];

  constructor(private trunks: TrunkKind) {}

  setup(gl: GL): void {
    this.mesh = ribbonMesh(gl, this.ribbons, [ROOT_STRIDE - 3]);
    // a new buffer: lay everything out again
    this.roots = null;
  }

  dispose(gl: GL | null): void {
    if (this.mesh) freeMesh(gl, this.mesh.vbo, this.mesh.tris, this.mesh.edges);
    this.mesh = null;
  }

  /** a new forest's roots, laid out tree by tree; the same roots on an easing floor, laid on it again */
  build(g: Ground, gl: GL | null): void {
    const roots = partOf(g, ROOTS);
    const r = this.ribbons;
    if (roots !== this.roots) {
      this.roots = roots;
      r.clear();
      this.lines = g.trees.map(() => [0, 0]);
      for (const root of roots) {
        const id = r.add(g, root.pts, 0, root.pts.length / ROOT_STRIDE, { widen: SHADOW_WIDEN, pad: SHADOW_PAD }, undefined, root.along0);
        if (id < 0) break;
        const l = this.lines[root.tree]!;
        if (l[1] === l[0]) l[0] = id;
        l[1] = id + 1;
      }
      this.back = g.trees.map((_, i) => i).sort((a, b) => g.trees[b]!.depth - g.trees[a]!.depth);
    } else if (g !== this.floor) r.refloor(g);
    this.floor = g;
    if (gl && this.mesh) uploadRibbons(gl, this.mesh, r);
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const r = this.ribbons;
    if (!r.triCount || !this.mesh) return;
    const gl = ctx.gl;
    const ro = ctx.p.roots;
    ro.use(ctx.common, { uDim: DIM, uBarkScale: BARK_SCALE, uBuilt: [SHADOW_WIDEN, SHADOW_PAD] });
    gl.bindVertexArray(this.mesh.tris);
    ro.set({ uPass: 1, uWiden: SHADOW_WIDEN, uPad: SHADOW_PAD, uDark: SHADOW });
    gl.drawElements(gl.TRIANGLES, r.triCount, gl.UNSIGNED_SHORT, 0);
    ro.set({ uPass: 0, uWiden: 1, uPad: BARK_PAD });
    for (const n of this.back) {
      const [first, count] = r.trisOf(...this.lines[n]!);
      if (!count) continue;
      const t = ctx.ground.trees[n]!;
      const f = trunkFrame(t);
      const page = TREE_PAGES[t.trunk]!;
      // the bark: a band up the trunk's middle, over its anchor, from under the crown down to above the foot's moss
      ro.set({
        uTree: this.trunks.textures(t.trunk).picture,
        uBark: [(f.x + f.ax) / page.w, (f.y + 0.45 * f.h) / page.h, 50 / page.w, (0.4 * f.h) / page.h],
        uGrade: [...t.tint, t.saturation],
      });
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, first * 2);
    }
  }

  legend(): WireMaterial[] {
    // drawn twice: shadow, then bark
    return [{ name: 'roots.frag · roots', color: WIRE, tris: (2 * this.ribbons.triCount) / 3 }];
  }

  wire(ctx: DrawCtx): void {
    if (this.mesh) edges(ctx, this.mesh.edges, WIRE, 0, this.ribbons.edgeCount);
  }
}
