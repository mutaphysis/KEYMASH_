// The forest floor: the moss-and-soil strip bent along the curve, handing over to the hex-tiled soil horizons (one
// mesh). Its kind also owns what the others read about the floor (layer.ts, Shared): the strip, the soils, the soil's
// colour and the moss carpets; each slice's layer the floor at any point (shaders/groundat.glsl).
import { SOIL_TILE, STRIP_H, STRIP_LIFT, STRIP_MOSS, STRIP_TILE, WORLD, heightAt, mossAt } from '../ground';
import { HORIZON } from '../space';
import type { Ground } from '../ground';
import type { Assets } from '../assets';
import type { RGB } from '../climate';
import type { GL } from '../../../engine/gl';
import { texture, textureArray, vao, vertexBuffer } from '../gl';
import { edges, freeMesh } from '../layer';
import type { Anchor, DrawCtx, Layer, LayerKind, RGBA, Shared, WireMaterial } from '../layer';
import { COL, COLS, MARGIN, inward, rowEdges, rowTriangles } from './curve';
import { gain, meanColor } from './picture';

/** floats per vertex: position, uv, depth, where the moss ends in its column */
const STRIDE = 6;
/** the strip gives way to the soil from v FADE[0] to FADE[1], the line rising and dipping by up to FADE[2] / 2 */
const FADE: RGB = [0.6, 0.98, 0.5];
/** floats per column of the floor's lookup (shaders/groundat.glsl): the curve's y, u, the strip's height, its moss */
const AT_STRIDE = 4;
const WIRE: Record<'strip' | 'soil', RGBA> = { strip: [0.55, 1, 0.35, 0.85], soil: [1, 0.62, 0.2, 0.85] };

/**
 * The hex vertices the floor's mesh can reach, as soil.glsl's hexGrid finds them from a pixel's uv (with a repeat
 * to spare round the mesh's box): the first and how many either way. The bend is baked for these (soilbend.frag)
 */
const BEND = (() => {
  const k = HORIZON.hexK / HORIZON.patch / SOIL_TILE;
  let [i0, j0, i1, j1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const x of [WORLD.x0 - MARGIN - SOIL_TILE, WORLD.x1 + MARGIN + SOIL_TILE])
    for (const y of [WORLD.bottom - SOIL_TILE, WORLD.top + SOIL_TILE]) {
      const [sx, sy] = [x * k, -y * k];
      const [i, j] = [sx - 0.57735027 * sy, 1.15470054 * sy];
      [i0, j0, i1, j1] = [Math.min(i0, i), Math.min(j0, j), Math.max(i1, i), Math.max(j1, j)];
    }
  const at: [number, number] = [Math.floor(i0) - 1, Math.floor(j0) - 1];
  return { at, w: Math.ceil(i1) + 2 - at[0], h: Math.ceil(j1) + 2 - at[1] };
})();

export class GroundKind implements LayerKind {
  readonly id = 'ground';
  readonly anchors: readonly Anchor[] = ['ground'];

  /** `common`: the floor's values in it are this kind's to fill */
  constructor(private common: Shared) {
    common.uCellSeed = 0;
    common.uGroundCols = [WORLD.x0 - MARGIN, COL];
    common.uMossV = STRIP_MOSS;
    common.uLift = STRIP_LIFT * STRIP_H;
    common.uSoilTile = SOIL_TILE;
  }

  setup(): void {}

  /** the strip, the soils (their colour follows the strip they meet), the moss carpets */
  upload(gl: GL | null, a: Assets): void {
    const c = this.common;
    // layer i is soil-i; the shader picks horizons by index
    const soils = [a['soil-0'], a['soil-1'], a['soil-2'], a['soil-3']];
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
    return new GroundLayer();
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
  /** the soil horizons' bend per hex vertex (BEND) and its framebuffer; the program it was baked with (none yet, or
   * a relinked one: baked again at the next draw) */
  private bend: WebGLTexture | null = null;
  private bendFbo: WebGLFramebuffer | null = null;
  private bakedWith: WebGLProgram | null = null;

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
    // the bend: four bytes a vertex, read exactly (texelFetch), baked at the first draw
    this.bend = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.bend);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, BEND.w, BEND.h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.bendFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bendFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.bend, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bakedWith = null;
  }

  dispose(gl: GL | null): void {
    freeMesh(gl, this.vbo, this.mesh, this.wireVao);
    if (!gl || gl.isContextLost()) return;
    gl.deleteTexture(this.atTex);
    gl.deleteTexture(this.bend);
    gl.deleteFramebuffer(this.bendFbo);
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
    const H = STRIP_H;
    const lift = STRIP_LIFT * H;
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
      const Hc = H * (STRIP_MOSS * s + 1 - STRIP_MOSS);
      const m = (STRIP_MOSS * s) / (STRIP_MOSS * s + 1 - STRIP_MOSS);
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

  /**
   * The bend baked into its texture: once per ground, again after a relink. At the first draw rather than in
   * prepare(), which a slice drawn only as a journey's forest never runs; so it puts back the framebuffer and the
   * state the slice's pass had (once, the queries cost nothing that matters)
   */
  private bake(ctx: DrawCtx): void {
    const gl = ctx.gl;
    const p = ctx.p.soilBend;
    const fbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const view = gl.getParameter(gl.VIEWPORT) as Int32Array;
    const blend = gl.isEnabled(gl.BLEND);
    const depth = gl.isEnabled(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bendFbo);
    gl.viewport(0, 0, BEND.w, BEND.h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    p.use(ctx.common, { uSoilBendAt: BEND.at });
    gl.bindVertexArray(ctx.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(view[0]!, view[1]!, view[2]!, view[3]!);
    if (blend) gl.enable(gl.BLEND);
    if (depth) gl.enable(gl.DEPTH_TEST);
    this.bakedWith = p.prog;
  }

  draw(_at: Anchor, ctx: DrawCtx): void {
    const gl = ctx.gl;
    if (this.bakedWith !== ctx.p.soilBend.prog) this.bake(ctx);
    ctx.p.ground.use(ctx.common, { uFade: FADE, uMoss: STRIP_MOSS, uSoilBend: this.bend, uSoilBendAt: BEND.at });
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
