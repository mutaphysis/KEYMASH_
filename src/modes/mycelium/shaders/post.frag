// The picture, finished: a gentle contrast curve, a vignette, and fine film grain (it also hides banding in the
// smooth air). The scene was drawn into a target sized by the pixel budget; this stretches it over the canvas: linearly
// up to twice its size on the screen (a pixel per CSS pixel on a 2× screen), through a cubic B-spline from three times
// on. Stretched linearly further (the Apple TV's scene on its 4K screen, 3.7 times; a slow device's), a fine thread's
// pixels showed as steps and beads along it.

#include "noise.glsl"

in vec2 vScreen;

uniform sampler2D uScene;
uniform vec2 uAspect;  // screen width / height, 1
uniform float uSeed;   // the grain's pattern: new every frame, fixed when motion is reduced
uniform float uAfter;  // screen pixels per output pixel after this (1: the canvas is the screen's; the Apple TV's
                       // 1080p is scaled onto its 4K screen: 2)

out vec4 o;

/** stretched this many times and more, the scene goes through the B-spline, mixed in from the first */
const vec2 SMOOTH = vec2(2.0, 3.0);

/** the scene at uv through a cubic B-spline (smooth, no steps, a little softer than linear): its 4 × 4 texels in four
 * linear taps, each placed between two texels in proportion to their weights */
vec3 bspline(vec2 uv, vec2 size) {
  vec2 t = uv * size - 0.5;
  vec2 i = floor(t);
  vec2 f = t - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / size;
  vec2 h1 = (i + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * texture(uScene, h0).rgb + g1.x * texture(uScene, vec2(h1.x, h0.y)).rgb) +
    g1.y * (g0.x * texture(uScene, vec2(h0.x, h1.y)).rgb + g1.x * texture(uScene, h1).rgb);
}

void main() {
  vec2 size = vec2(textureSize(uScene, 0));
  // screen pixels per scene pixel, across
  float stretch = uAfter / max(abs(dFdx(vScreen.x)) * size.x, 1e-6);
  vec3 c = texture(uScene, vScreen).rgb;
  if (stretch > SMOOTH.x) c = mix(c, bspline(vScreen, size), smoothstep(SMOOTH.x, SMOOTH.y, stretch));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.2);
  float v = length((vScreen - 0.5) * uAspect);
  c *= 1.0 - 0.6 * smoothstep(0.4, 1.15, v);
  c += (hash12(gl_FragCoord.xy + uSeed) - 0.5) * 0.03;
  o = vec4(c, 1.0);
}
