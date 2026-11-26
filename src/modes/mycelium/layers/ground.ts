// The forest floor: the moss-and-soil strip bent along the curve, handing over to the hex-tiled soil horizons (one
// mesh). Its kind also owns what the others read about the floor (layer.ts, Shared): the strip, the soils, the soil's
// colour and the moss carpets; each slice's layer the floor at any point (shaders/groundat.glsl).
import { WORLD, heightAt, mossAt } from '../ground';
import type { Ground } from '../ground';
import type { Assets } from '../assets';
import type { RGB } from '../climate';
import type { GL } from '../../../engine/gl';
import { texture, textureArray, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, Shared, WireMaterial } from '../layer';
import { COL, COLS, LIFT, MARGIN, STRIP_TILE, inward, rowEdges, rowTriangles } from './curve';
import { gain, meanColor } from './picture';

/** where the moss ends in the strip picture (v, measured off assets/tex-ground.webp: below it, no green) */
const MOSS = 0.57;
/** floats per vertex: position, uv, depth, where the moss ends in its column */
const STRIDE = 6;
/** the strip gives way to the soil from v FADE[0] to FADE[1], the line rising and dipping by up to FADE[2] / 2 */
const FADE: RGB = [0.6, 0.98, 0.5];
/** floats per column of the floor's lookup (shaders/groundat.glsl): the curve's y, u, the strip's height, its moss */
const AT_STRIDE = 4;
const WIRE: Record<'strip' | 'soil', RGBA> = { strip: [0.55, 1, 0.35, 0.85], soil: [1, 0.62, 0.2, 0.85] };

export class GroundKind implements LayerKind {
  readonly id = 'ground';
  readonly anchors: readonly Anchor[] = ['ground'];
  /** the strip's height in view units, as photographed */
  stripH = 1;

  /** `common`: the floor's values in it are this kind's to fill */
  constructor(private common: Shared) {
    common.uCellSeed = 0;
    common.uGroundCols = [WORLD.x0 - MARGIN, COL];
    common.uMossV = MOSS;
  }

  setup(): void {}

  /** the strip, the soils (their scale and colour follow the strip they meet), the moss carpets */
  upload(gl: GL | null, a: Assets): void {
    const c = this.common;
    this.stripH = (STRIP_TILE * a.ground.height) / a.ground.width;
    c.uLift = LIFT * this.stripH;
    // layer i is soil-i; the shader picks horizons by index
    const soils = [a['soil-0'], a['soil-1'], a['soil-2'], a['soil-3']];
    c.uSoilTile = (soils[0]!.width * STRIP_TILE) / a.ground.width;
    // where the strip meets the soil it meets leafy humus (soil-3): match its colour there, the horizons keep their differences
    const s = meanColor(a.ground, FADE[0], 1);
    c.uSoilGain = gain(s, [meanColor(a['soil-3'], 0, 1)], 0.6, 1.6);
    c.uEarth = s;
    const mosses = [a['moss-0'], a['moss-1'], a['moss-2'], a['moss-3']];
    c.uMossTile = (mosses[0]!.width * STRIP_TILE) / a.ground.width;
    if (!gl) return;
    // the strip isn't seamless: shaders/strip.glsl cuts it into cells that never read past its edges
    c.uStrip = texture(gl, a.ground, 'clamp', 'clamp');
    c.uSoil = textureArray(gl, soils);
    c.uMossFill = textureArray(gl, mosses);
  }

  slice(): Layer {
    return new GroundLayer(this);
  }
}

class GroundLayer implements Layer {
  private verts = new Float32Array(COLS * 3 * STRIDE);
  /** the mesh's columns for shaders that need the floor at a point */
  private at = new Float32Array(COLS * AT_STRIDE);
  private atTex: WebGLTexture | null = null;
  private vbo: WebGLBuffer | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private count = 0;
  /** line indices: the strip rows' edges first, then the soil rows' */
  private wireVao: WebGLVertexArrayObject | null = null;
  private wireStrip = 0;
  private wireSoil = 0;

  constructor(private kind: GroundKind) {}

  setup(gl: GL): void {
    // pos xy, uv, depth, where the moss ends; two quads per column pair: strip (rows 0–1) and soil below it (rows
    // 1–2). Its wireframe: row 1's horizontals count as strip
    this.vbo = vertexBuffer(gl, this.verts.byteLength);
    const idx = rowTriangles();
    this.count = idx.length;
    this.mesh = vao(gl, this.vbo, [2, 2, 1, 1], idx);
    const { upper, lower } = rowEdges();
    this.wireStrip = upper.length;
    this.wireSoil = lower.length;
    this.wireVao = vao(gl, this.vbo, [2, 2, 1, 1], new Uint16Array([...upper, ...lower]));
    // the floor at a point: a float texel per column, read exactly (texelFetch), filled by build()
    this.atTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, COLS, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
    if (gl && !gl.isContextLost()) gl.deleteTexture(this.atTex);
  }

  bind(common: Shared): void {
    common.uGroundAt = this.atTex;
  }

  /**
   * The ribbon along the curve: per column the top of the strip, its bottom along the normal, the world's bottom.
   * The moss is stretched or squeezed by mossAt (its soil keeps its size, so the strip grows and shrinks with it);
   * each vertex carries where in its column the moss ends, the shader maps that back onto the picture.
   */
  build(g: Ground, gl: GL | null): void {
    const v = this.verts;
    const H = this.kind.stripH;
    const lift = LIFT * H;
    let arc = 0;
    let u0 = 0;
    let px = 0;
    let py = 0;
    for (let i = 0; i < COLS; i++) {
      const x = WORLD.x0 - MARGIN + i * COL;
      const y = heightAt(g, x) + lift;
      if (i > 0) arc += Math.hypot(x - px, y - py);
      // u counts from x = 0, so an edited ground slides the texture least where the camera starts
      if (x <= 0) u0 = arc;
      px = x;
      py = y;
      const [nx, ny] = inward((x) => heightAt(g, x), x);
      const s = mossAt(g, x);
      const Hc = H * (MOSS * s + 1 - MOSS);
      const m = (MOSS * s) / (MOSS * s + 1 - MOSS);
      const bx = x + nx * Hc;
      const by = y + ny * Hc;
      const o = i * 3 * STRIDE;
      v.set([x, y, arc, 0, -lift, m], o);
      v.set([bx, by, arc, 1, heightAt(g, bx) - by, m], o + STRIDE);
      v.set([bx, WORLD.bottom, arc, 1 + (by - WORLD.bottom) / Hc, heightAt(g, bx) - WORLD.bottom, m], o + 2 * STRIDE);
      this.at.set([y - lift, arc, Hc, m], i * AT_STRIDE);
    }
    // arc length → strip repeats, from x = 0
    for (let i = 0; i < COLS * 3; i++) v[i * STRIDE + 2] = (v[i * STRIDE + 2]! - u0) / STRIP_TILE;
    for (let i = 0; i < COLS; i++) this.at[i * AT_STRIDE + 1] = (this.at[i * AT_STRIDE + 1]! - u0) / STRIP_TILE;
    if (!gl || !this.vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
    gl.bindTexture(gl.TEXTURE_2D, this.atTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, 1, gl.RGBA, gl.FLOAT, this.at);
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    ctx.p.ground.use(ctx.common, { uFade: FADE, uMoss: MOSS });
    gl.bindVertexArray(this.mesh);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
  }

  legend(): WireMaterial[] {
    return [
      { name: 'ground.frag · strip', color: WIRE.strip, tris: (COLS - 1) * 2 },
      { name: 'ground.frag · soil', color: WIRE.soil, tris: (COLS - 1) * 2 },
    ];
  }

  wire(ctx: DrawCtx): void {
    edges(ctx, this.wireVao, WIRE.strip, 0, this.wireStrip);
    edges(ctx, this.wireVao, WIRE.soil, this.wireStrip, this.wireSoil);
  }
}
