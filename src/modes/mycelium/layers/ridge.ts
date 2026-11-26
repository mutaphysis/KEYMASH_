// The mossy hill behind the floor: rounded moss cushions whose tops clear the floor (ground.ts, ridgeAt), a second
// strip's moss band handing over to a hex-tiled moss carpet below.
import { STRIP_LIFT, STRIP_TILE, WORLD, heightAt, ridgeAt } from '../ground';
import type { Ground } from '../ground';
import type { Assets } from '../assets';
import type { RGB } from '../climate';
import type { GL } from '../../../engine/gl';
import { texture, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, WireMaterial } from '../layer';
import { COL, COLS, MARGIN, inward, rowEdges, rowTriangles } from './curve';
import { gain, meanColor } from './picture';

/** where the moss ends in the hill's strip picture (assets/tex-ground-c.webp: green down to about here, then stones) */
const RIDGE_MOSS = 0.38;
/** how far below the floor's top the hill's moss body reaches: behind the floor's opaque moss, where it is hidden */
const RIDGE_BURY = 30;
/** the hill is a little darker: further back, more shaded */
const RIDGE_SHADE = 0.82;
/** the hill's strip cells are seeded apart from the floor's, so their seams don't line up */
const RIDGE_SEED = 17;
const WIRE: Record<'band' | 'body', RGBA> = { band: [0.25, 1, 0.85, 0.85], body: [0.2, 0.55, 1, 0.85] };

export class RidgeKind implements LayerKind {
  readonly id = 'ridge';
  readonly anchors: readonly Anchor[] = ['ridge'];
  tex: WebGLTexture | null = null;
  /** the strip's height in view units, as photographed */
  stripH = 1;
  /** matches the moss carpets' colour to the band's moss */
  mossGain: RGB = [1, 1, 1];

  setup(): void {}

  /** another strip at the same texel scale, its moss band over the floor's moss carpets (layers/ground.ts), whose
   * colour is matched to the band's moss (rows 15–34 % of the picture: under the tufts, above the stones) */
  upload(gl: GL | null, a: Assets): void {
    this.stripH = (STRIP_TILE * a['ground-c'].height) / a['ground-c'].width;
    const carpets = [a['moss-0'], a['moss-1'], a['moss-2'], a['moss-3']].map((m) => meanColor(m, 0, 1));
    this.mossGain = gain(meanColor(a['ground-c'], 0.15, 0.34), carpets, 0.5, 1.5);
    if (gl) this.tex = texture(gl, a['ground-c'], 'clamp', 'clamp');
  }

  slice(): Layer {
    return new RidgeLayer(this);
  }
}

class RidgeLayer implements Layer {
  /** per column its top, the bottom of its moss band, the bottom of its body; position, uv */
  private verts = new Float32Array(COLS * 3 * 4);
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private count = 0;
  /** line indices: the band rows' edges first, then the body rows' */
  private wireVao: WebGLVertexArrayObject | null = null;
  private wireBand = 0;
  private wireBody = 0;

  constructor(private kind: RidgeKind) {}

  setup(gl: GL): void {
    // pos xy, uv; three rows per column (band, body), two quads per column pair
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const idx = rowTriangles();
    this.count = idx.length;
    this.mesh = vao(gl, this.vbo, [2, 2], idx);
    const { upper, lower } = rowEdges();
    this.wireBand = upper.length;
    this.wireBody = lower.length;
    this.wireVao = vao(gl, this.vbo, [2, 2], new Uint16Array([...upper, ...lower]));
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
  }

  /**
   * Per column the top of its strip on ridgeAt, the bottom of its moss band along the normal, and straight below that
   * the bottom of its body, RIDGE_BURY under the floor's top (or the band's bottom, if that is lower already: then
   * the floor hides it all and the body is empty).
   */
  build(g: Ground, gl: GL | null): void {
    const v = this.verts;
    const lift = STRIP_LIFT * this.kind.stripH;
    const band = RIDGE_MOSS * this.kind.stripH;
    let arc = 0;
    let u0 = 0;
    let px = 0;
    let py = 0;
    for (let i = 0; i < COLS; i++) {
      const x = WORLD.x0 - MARGIN + i * COL;
      const y = ridgeAt(g, x) + lift;
      if (i > 0) arc += Math.hypot(x - px, y - py);
      if (x <= 0) u0 = arc;
      px = x;
      py = y;
      const [nx, ny] = inward((x) => ridgeAt(g, x), x);
      const bx = x + nx * band;
      const by = y + ny * band;
      const fy = Math.min(by, heightAt(g, bx) - RIDGE_BURY);
      v.set([x, y, arc, 0, bx, by, arc, 1, bx, fy, arc, 1 + (by - fy) / band], i * 12);
    }
    for (let i = 0; i < COLS * 3; i++) v[i * 4 + 2] = (v[i * 4 + 2]! - u0) / STRIP_TILE;
    if (!gl || !this.vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    const k = this.kind;
    ctx.p.ridge.use(ctx.common, { uStrip: k.tex, uCellSeed: RIDGE_SEED, uMossEnd: RIDGE_MOSS, uShade: RIDGE_SHADE, uMossGain: k.mossGain });
    gl.bindVertexArray(this.mesh);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
  }

  legend(): WireMaterial[] {
    return [
      { name: 'ridge.frag · moss band', color: WIRE.band, tris: (COLS - 1) * 2 },
      { name: 'ridge.frag · moss body', color: WIRE.body, tris: (COLS - 1) * 2 },
    ];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE.body, this.wireBand, this.wireBody);
    edges(ctx, this.wireVao, WIRE.band, 0, this.wireBand);
  }
}
