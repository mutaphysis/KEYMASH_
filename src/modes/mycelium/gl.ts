// The rest of the little WebGL2 that MYCELIUM_ needs (programs: src/engine/gl.ts): meshes, an offscreen target,
// textures from decoded pictures. Everything is 2D (a side view panned in x and y), so no matrices.
import type { GL } from '../../engine/gl';
import type { Ribbons } from './ribbon';
/** a float vertex buffer of `bytes`, refilled with bufferSubData as the meshes change */
export function vertexBuffer(gl: GL, bytes: number): WebGLBuffer {
  const vbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
  return vbo;
}

/**
 * A vertex array over `vbo`, interleaved floats: attribute i (the shaders' `layout(location = i)`) takes `sizes[i]`
 * of them, one after the other, so a vertex is their sum. `indices` become its element buffer. A wireframe is a second
 * one over the same buffer with line indices (its shader reads location 0 only). `instanced`: the floats are per
 * instance, and `indices` one instance's corners (its vertex shader builds them from gl_VertexID).
 */
export function vao(gl: GL, vbo: WebGLBuffer, sizes: readonly number[], indices: Uint16Array, instanced = false): WebGLVertexArrayObject {
  const v = gl.createVertexArray()!;
  gl.bindVertexArray(v);
  sizes.forEach((_, i) => {
    gl.enableVertexAttribArray(i);
    if (instanced) gl.vertexAttribDivisor(i, 1);
  });
  pointAt(gl, vbo, sizes, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return v;
}

/** points the bound vertex array's attributes (laid out as vao() does) at vertex or instance `first` of `vbo`: WebGL2
 * has no base instance, so an instanced draw of a later range starts there */
export function pointAt(gl: GL, vbo: WebGLBuffer, sizes: readonly number[], first: number): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  const stride = sizes.reduce((s, n) => s + n, 0) * 4;
  let at = first * stride;
  sizes.forEach((n, i) => {
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, at);
    at += n * 4;
  });
}

/** a Ribbons' GL side (ribbon.ts): its vertex buffer, a vertex array over it for its triangles and one for its edges
 * (the wireframe), and which of its index lists they hold */
export interface RibbonMesh {
  vbo: WebGLBuffer;
  tris: WebGLVertexArrayObject;
  edges: WebGLVertexArrayObject;
  topology: number;
}

/** the GL side of `r`, sized for all of it; `extra` how its own floats split into attributes (after r.sizes: from
 * location 6, or 7 with caps) */
export function ribbonMesh(gl: GL, r: Ribbons, extra: readonly number[] = []): RibbonMesh {
  const sizes = [...r.sizes, ...extra];
  if (sizes.reduce((s, n) => s + n, 0) !== r.stride) throw new Error(`ribbonMesh: attributes for ${r.stride} floats a vertex`);
  const vbo = vertexBuffer(gl, r.verts.byteLength);
  return { vbo, tris: vao(gl, vbo, sizes, new Uint16Array(0)), edges: vao(gl, vbo, sizes, new Uint16Array(0)), topology: -1 };
}

/** what changed in `r` since the last upload: the vertices it wrote, its index lists if lines were added or cleared
 * (a length of 0 uploads the whole list: harmless, nothing of it is drawn) */
export function uploadRibbons(gl: GL, m: RibbonMesh, r: Ribbons): void {
  if (r.dirtyHi > r.dirtyLo) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, r.dirtyLo * 4, r.verts, r.dirtyLo, r.dirtyHi - r.dirtyLo);
    r.clean();
  }
  if (m.topology === r.topology) return;
  m.topology = r.topology;
  gl.bindVertexArray(m.tris);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, r.tris, gl.DYNAMIC_DRAW, 0, r.triCount);
  gl.bindVertexArray(m.edges);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, r.edges, gl.DYNAMIC_DRAW, 0, r.edgeCount);
  gl.bindVertexArray(null);
}

export interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  /** painter's order as depth (render.ts), so opaque layers in front hide what is behind them before it is shaded */
  depth: WebGLRenderbuffer;
  w: number;
  h: number;
}

/** RGBA8 colour, linear filter, clamped; a 16-bit depth buffer beside it */
export function target(gl: GL, w: number, h: number): Target {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, depth, w, h };
}

/** the bound target cleared, colour and depth (the depth mask on, as a depth clear needs) */
export function clearTarget(gl: GL): void {
  gl.clearColor(0, 0, 0, 0);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
}

export function freeTarget(gl: GL, t: Target): void {
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
  gl.deleteRenderbuffer(t.depth);
}

export type Wrap = 'clamp' | 'repeat' | 'mirror';

const MAX_LEVELS = (w: number, h: number) => Math.floor(Math.log2(Math.max(w, h))) + 1;

/**
 * A mipmapped texture from a premultiplied bitmap (the preloader decodes with premultiplyAlpha), so blending and
 * mipmaps never bleed the colour of transparent texels into edges. `wrapS`/`wrapT` as GL wraps.
 */
export function texture(gl: GL, src: ImageBitmap, wrapS: Wrap, wrapT: Wrap): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texStorage2D(gl.TEXTURE_2D, MAX_LEVELS(src.width, src.height), gl.RGBA8, src.width, src.height);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, glWrap(gl, wrapS));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, glWrap(gl, wrapT));
  return tex;
}

/** pictures of one size as the layers of a repeating, mipmapped array texture (the soil horizons) */
export function textureArray(gl: GL, layers: ImageBitmap[]): WebGLTexture {
  const { width: w, height: h } = layers[0]!;
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, MAX_LEVELS(w, h), gl.RGBA8, w, h, layers.length);
  layers.forEach((b, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, b));
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

function glWrap(gl: GL, w: Wrap): number {
  return w === 'mirror' ? gl.MIRRORED_REPEAT : w === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
}
