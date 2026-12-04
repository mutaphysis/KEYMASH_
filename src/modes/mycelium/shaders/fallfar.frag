// Falling leaves without a forest under them (layers/fall.ts): the far woods' and the journey's. Like the far snow
// (flakes.frag), layers of cells falling at a depth of their own, one leaf (or none) per cell, swinging and turning
// inside it, so a pixel looks at one cell per layer; a layer at scale s pans s times as fast as the forest. Carried by
// the breeze (uWindDrift); they drop in real time as the near leaves do (uTime), and swing on the wind's clock
// (uWindTime: quicker in a storm). Each leaf one of the four kinds' photographs (the ground atlas'
// litter), recoloured in its kind's season now (season.glsl), lit by the key light (the moon's by night), into the air
// by its depth. How many: the climate's (uFallShare: the season, the gusts, a storm's flurry: fall.ts fallShare).
//   FAR, at the far anchor over the far rows: two layers just behind the forest, faded into the sky behind as the far
//     rows are; the slice's background, so they fall on through a journey as the far beams shine on
//   otherwise the journey's (render.ts, while no forest stands whole): two nearer layers, `uShare` of them, so the
//     leaves of the forest left behind carry on into the next one's

#include "camera.glsl"
#include "air.glsl"
#include "noise.glsl"
#include "season.glsl"
#ifdef FAR
#include "far.glsl"
#include "fardepth.glsl"
#endif

in vec2 vScreen;
in vec2 vWorld;

uniform sampler2D uAtlas;  // premultiplied
uniform vec4 uSprites[4];  // per kind of leaves its leaf in the atlas: uv x, y, width, height
uniform vec4 uLook[4];     // and its half width, half height (view units, as near leaves are), mean brightness, texels high
uniform vec4 uSeasons;     // each kind's season now
uniform float uFallShare;  // how many fall, 0 … 1
uniform float uTime;       // seconds: how far they have dropped
#ifndef FAR
uniform float uShare;      // the journey's: how much of the forest's air no forest shows
#endif

out vec4 o;

/** how far the breeze carries them against the fog (flakes.frag: 4) */
const float CARRY = 2.5;

/** one layer: scale, its cells' spacing on screen (view units), how fast they drop on screen, how big against a near
 * leaf, how far into the air, how many cells hold a leaf when the most fall */
vec4 leaves(float s, float spacing, float fall, float size, float haze, float density, float seed, float px) {
  float cell = spacing / s;
  vec2 d = vWorld - uCam.xy;
  vec2 q = d / s + uCam.xy + vec2(-CARRY * uWindDrift / s, fall / s * uTime) + seed * 151.0;
  vec2 id = floor(q / cell);
  vec2 f = q / cell - id;
  vec4 h = vec4(hash22(id + seed), hash22(id * 1.37 + seed + 4.0));
  if (h.z > density * uFallShare) return vec4(0.0);
  int k = min(int(h.w * 4.0), 3);
  vec4 look = uLook[k];
  vec2 half_ = look.xy * size * (0.8 + 0.4 * h.x) * s;
  float r = length(half_);
  // swinging inside its cell as a pendulum, dropping through the middle of each swing; it may not leave the cell
  float room = max(0.0, 0.5 - r / spacing - 0.02);
  float phase = uWindTime * (1.3 + 1.2 * h.y) + h.x * 40.0;
  vec2 c = 0.5 + (h.xy - 0.5) * room * vec2(0.8, 0.5) + vec2(sin(phase), -0.35 * cos(2.0 * phase)) * room * vec2(0.7, 0.4);
  vec2 v = (f - c) * spacing;
  // tipped into each swing, turning about its long axis (its back showing past edge-on)
  float rot = 0.75 * sin(phase) + (h.y - 0.5) * 1.2;
  float turn = 0.3 + 0.85 * sin(phase * 0.5 + h.x * 9.0) * sin(phase);
  v = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * v;
  vec2 uv = v / (half_ * vec2(max(abs(turn), 0.08) * sign(turn + 1e-4), 1.0)) * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
  // as many texels as it covers pixels: a mip level instead of derivatives (a cell's edge breaks them)
  float lod = clamp(log2(look.w * px / (2.0 * half_.y)), 0.0, 3.0);
  vec4 t = textureLod(uAtlas, uSprites[k].xy + vec2(uv.x, 1.0 - uv.y) * uSprites[k].zw, lod);
  if (t.a <= 0.0) return vec4(0.0);
  vec3 straight = t.rgb / t.a;
  vec3 col = seasonColorOf(k, uSeasons[k], clamp(0.5 * luma(straight) / look.z, 0.0, 1.0));
  if (turn < 0.0) col = mix(col, vec3(luma(col)), 0.3) * 0.8;
  // the key light as lit() has it, the moon's by night, wet leaves darker; then the air between
  col *= uTint * mix(vec3(1.0), uMoon, uNight) * (1.0 - 0.3 * uWet);
#ifdef FAR
  // into the sky right behind it, as the far trunks at its depth fade (and more in fog)
  col = mix(col, skyBehind(vScreen), haze);
#else
  col = mix(col, airAt(vWorld.y), haze);
#endif
  return vec4(col, 1.0) * t.a;
}

#ifdef FAR
/** how far a leaf at depth d has faded into the sky behind */
float farHaze(float d) {
  float f = farFog(d);
  return f + (1.0 - f) * 0.4 * uFog;
}

#endif
void main() {
  float px = fwidth(vWorld.x);
  // the back layer first, the nearer one over it
#ifdef FAR
  // just behind the forest, 1.7 and 1.3 deep (user, 2 Dec: as big as the leaves falling behind the trunks), faded
  // by their depth as the far rows are (farFog), more in fog
  vec4 back = leaves(0.6, 60.0, 24.0, 1.1, farHaze(1.7), 0.2, 1.0, px);
  vec4 front = leaves(0.77, 75.0, 30.0, 1.1, farHaze(1.3), 0.2, 2.0, px);
  o = front + back * (1.0 - front.a);
#else
  // at the trees' distance and a little nearer, as the forest's own
  vec4 back = leaves(0.9, 90.0, 38.0, 1.1, 0.1, 0.2, 3.0, px);
  vec4 front = leaves(1.3, 130.0, 52.0, 1.2, 0.0, 0.15, 4.0, px);
  o = (front + back * (1.0 - front.a)) * uShare;
#endif
}
