// Drawing for the lab: WebGL2 like the game, the atlas uploaded premultiplied and mipmapped by the game's own texture()
// (src/modes/mycelium/gl.ts), blended ONE, ONE_MINUS_SRC_ALPHA. A view is a window on a strip of forest floor: the air,
// the moss behind, the mushrooms (strips of quads, crossfading between two pictures as growth.frag does, a touch more
// saturated: its uDrawn), then the moss in front over their feet along a ragged line, and the quads' outlines on top.
import { texture } from '../../../src/modes/mycelium/gl';
import { ATLAS, VERT } from './rig';
import type { Strip } from './rig';

const SPRITE_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in vec2 aUV2;
uniform vec4 uView; // centre x, y (view units), pixels per unit, 0
uniform vec2 uSize; // the viewport, pixels
uniform vec2 uAtlas;
out vec2 vUV;
out vec2 vUV2;
void main() {
  vUV = aUV / uAtlas;
  vUV2 = aUV2 / uAtlas;
  gl_Position = vec4((aPos - uView.xy) * uView.z / (uSize * 0.5), 0.0, 1.0);
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vUV2;
uniform sampler2D uTex; // premultiplied
uniform float uMix;
uniform float uAlpha;
uniform vec4 uLine;     // a line's colour, or a = 0: the picture
out vec4 o;
void main() {
  if (uLine.a > 0.0) {
    o = vec4(uLine.rgb * uLine.a, uLine.a);
    return;
  }
  vec4 c = texture(uTex, vUV);
  if (uMix > 0.0) c = mix(c, texture(uTex, vUV2), uMix);
  c *= uAlpha;
  if (c.a < 0.003) discard;
  vec3 rgb = c.rgb / c.a;
  float l = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  // growth.frag's uDrawn (saturation 1.08), and about the light of the floor's shade
  rgb = max(mix(vec3(l), rgb, 1.08), 0.0) * 0.9;
  o = vec4(rgb * c.a, c.a);
}`;

const FLOOR_VS = `#version 300 es
out vec2 vClip;
void main() {
  vClip = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(vClip, 0.0, 1.0);
}`;

const FLOOR_FS = `#version 300 es
precision highp float;
in vec2 vClip;
uniform vec4 uView;
uniform vec2 uSize;
uniform float uFront; // 0 the air and the moss behind, 1 the moss in front of the feet
uniform float uCover; // how far up the feet the moss in front reaches (view units)
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.1) + 0.2 * vnoise(p * 4.3); }
vec3 moss(vec2 w, float dark) {
  float n = fbm(w / 3.0), m = fbm(w / 14.0 + 5.0);
  vec3 c = mix(vec3(0.13, 0.17, 0.07), vec3(0.27, 0.33, 0.12), n);
  c = mix(c, vec3(0.2, 0.15, 0.08), 0.4 * m);
  return c * dark;
}
void main() {
  vec2 w = uView.xy + vClip * uSize * 0.5 / uView.z;
  if (uFront > 0.5) {
    // the moss in front: up to uCover over the feet, ragged by tufts a few units across (growth.frag RAG)
    float top = uCover + 4.0 * (2.0 * fbm(vec2(w.x / 4.0, 7.3)) - 1.0);
    if (w.y > top) discard;
    vec3 c = moss(w, mix(0.75, 1.0, smoothstep(top - 30.0, top, w.y)));
    o = vec4(c, 1.0);
    return;
  }
  // the air over the floor, darker up into the shade; the moss behind, a hump of tufts; the soil under it
  vec3 air = mix(vec3(0.085, 0.1, 0.07), vec3(0.05, 0.06, 0.05), smoothstep(0.0, 400.0, w.y));
  float back = 14.0 + 10.0 * fbm(vec2(w.x / 40.0, 1.7)) + 5.0 * (fbm(vec2(w.x / 5.0, 3.1)) - 0.5);
  vec3 c = air;
  if (w.y < back) c = moss(w * 1.3, 0.62);
  if (w.y < -60.0 + 8.0 * fbm(vec2(w.x / 20.0, 9.0))) c = mix(vec3(0.12, 0.08, 0.05), vec3(0.18, 0.12, 0.07), fbm(w / 6.0)) * 0.7;
  o = vec4(c, 1.0);
}`;

/** a window on the floor: where its middle is (view units), pixels per view unit; and in the canvas, which rect it
 * takes (CSS pixels from its top left; the whole canvas when left out) */
export interface View {
  cx: number;
  cy: number;
  ppu: number;
  rect?: [number, number, number, number];
}

/** a mushroom to draw: its strips, where its foot stands (x) */
export interface Item {
  x: number;
  strips: Strip[];
}

const COLORS: Record<Strip['part'], [number, number, number, number]> = {
  stem: [1, 0.2, 1, 0.95],
  cap: [1, 0.2, 1, 0.95],
  frame: [0.4, 0.9, 1, 0.8],
};

export class Painter {
  private gl: WebGL2RenderingContext;
  private sprite: WebGLProgram;
  private floor: WebGLProgram;
  private tex: WebGLTexture;
  private vbo: WebGLBuffer;
  private vao: WebGLVertexArrayObject;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private f: Record<string, WebGLUniformLocation | null> = {};

  constructor(
    readonly canvas: HTMLCanvasElement,
    atlas: ImageBitmap,
  ) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true })!;
    this.gl = gl;
    this.sprite = program(gl, SPRITE_VS, SPRITE_FS);
    this.floor = program(gl, FLOOR_VS, FLOOR_FS);
    for (const n of ['uView', 'uSize', 'uAtlas', 'uTex', 'uMix', 'uAlpha', 'uLine']) this.u[n] = gl.getUniformLocation(this.sprite, n);
    for (const n of ['uView', 'uSize', 'uFront', 'uCover']) this.f[n] = gl.getUniformLocation(this.floor, n);
    this.tex = texture(gl, atlas, 'clamp', 'clamp');
    this.vbo = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 2, gl.FLOAT, false, VERT * 4, i * 8);
    }
    gl.bindVertexArray(null);
  }

  /** sizes the canvas to its CSS box (device pixels) and clears it */
  begin(): void {
    const c = this.canvas;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** one view: the floor, the mushrooms, the moss in front (`cover` view units up their feet), the outlines */
  draw(view: View, items: Item[], cover: number, outline: boolean): void {
    const gl = this.gl;
    const c = this.canvas;
    const dpr = c.width / Math.max(1, c.clientWidth);
    const [rx, ry, rw, rh] = view.rect ?? [0, 0, c.clientWidth, c.clientHeight];
    const px = [Math.round(rx * dpr), Math.round(c.height - (ry + rh) * dpr), Math.round(rw * dpr), Math.round(rh * dpr)] as const;
    gl.viewport(...px);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...px);
    const v = [view.cx, view.cy, view.ppu * dpr, 0] as const;
    const size = [px[2], px[3]] as const;
    const floor = (front: number) => {
      gl.useProgram(this.floor);
      gl.uniform4f(this.f.uView!, ...v);
      gl.uniform2f(this.f.uSize!, ...size);
      gl.uniform1f(this.f.uFront!, front);
      gl.uniform1f(this.f.uCover!, cover);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    gl.disable(gl.BLEND);
    floor(0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // every strip's vertices into one buffer, offset to its item's foot
    const all: number[] = [];
    const runs: { strip: Strip; first: number }[] = [];
    for (const it of items)
      for (const s of it.strips) {
        runs.push({ strip: s, first: all.length / VERT });
        for (let o = 0; o < s.verts.length; o += VERT) all.push(s.verts[o]! + it.x, ...s.verts.slice(o + 1, o + VERT));
      }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.STREAM_DRAW);
    gl.useProgram(this.sprite);
    gl.uniform4f(this.u.uView!, ...v);
    gl.uniform2f(this.u.uSize!, ...size);
    gl.uniform2f(this.u.uAtlas!, ATLAS.w, ATLAS.h);
    gl.uniform1i(this.u.uTex!, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.bindVertexArray(this.vao);
    gl.uniform4f(this.u.uLine!, 0, 0, 0, 0);
    for (const { strip, first } of runs) {
      gl.uniform1f(this.u.uMix!, strip.mix);
      gl.uniform1f(this.u.uAlpha!, strip.alpha);
      gl.drawArrays(gl.TRIANGLE_STRIP, first, strip.rows * 2);
    }
    floor(1);
    if (outline) {
      gl.useProgram(this.sprite);
      gl.bindVertexArray(this.vao);
      for (const { strip, first } of runs) {
        gl.uniform4f(this.u.uLine!, ...COLORS[strip.part]);
        // its outline (left side up, right side down) and its rows
        gl.drawArrays(gl.LINES, first, strip.rows * 2);
        const loop: number[] = [];
        for (let r = 0; r < strip.rows; r++) loop.push(first + r * 2);
        for (let r = strip.rows - 1; r >= 0; r--) loop.push(first + r * 2 + 1);
        this.lineLoop(loop);
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  }

  private idx: WebGLBuffer | null = null;

  /** a closed line through these vertices of the buffer */
  private lineLoop(ids: number[]): void {
    const gl = this.gl;
    if (!this.idx) this.idx = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ids), gl.STREAM_DRAW);
    gl.drawElements(gl.LINE_LOOP, ids.length, gl.UNSIGNED_SHORT, 0);
  }
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}
