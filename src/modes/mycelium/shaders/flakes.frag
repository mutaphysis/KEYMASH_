// Falling snow (mycelium/17-snow; layers/snow.ts), as hard as the climate's snow. Layers of flakes at different
// distances, each a grid of cells falling and carried by the breeze, one flake (or none) per cell, wobbling inside it,
// so a pixel looks at one cell per layer. A layer at scale s looks s times as large and pans s times as fast as the
// forest (parallax). FAR, right after the sky: tiny, dense, hazy flakes far behind the trees. The rest by uPart:
//   0 at air.back, behind every trunk and leaf: small sharp flakes at the trees' distance
//   1 at air.front, in front of everything: bigger ones, up to soft blurs right in front of the eye, few of them
//   2 the journey's (render.ts, while no forest stands whole): both
// Under the crowns they lie in the canopy's shade, a little greyer; by night the moon lights them; none below the floor.

#include "camera.glsl"
#include "air.glsl"
#include "shademap.glsl"
#ifndef FAR
#include "floorat.glsl"
#endif

in vec2 vScreen;
in vec2 vWorld;

uniform float uSnow; // how hard it snows, 0 … 1
uniform float uTime; // seconds (0 with reduced motion: they hang still)
#ifndef FAR
uniform int uPart;
#endif

out vec4 o;

/** how far the breeze carries the flakes against how far it carries the fog: they are light, and drift */
const float CARRY = 4.0;

/** one layer: scale, how far apart its cells are on screen (view units), fall speed (view units/s on screen), flake
 * radius (view units on screen), how soft its edge is (share of the radius), how opaque, how many cells hold a flake
 * at full snow; px a pixel's width (view units), worked out in main(): not after a cell's early return */
vec4 layer(float s, float spacing, float fall, float r, float soft, float alpha, float density, float seed, float px) {
  float cell = spacing / s;
  float speed = fall / s;
  vec2 d = vWorld - uCam.xy;
  vec2 q = d / s + uCam.xy + vec2(-CARRY * uWindDrift / s, speed * uTime) + seed * 137.0;
  vec2 id = floor(q / cell);
  vec2 f = q / cell - id;
  vec3 h = vec3(hash22(id + seed), hash12(id * 1.37 + seed + 4.0));
  if (h.z > density * uSnow) return vec4(0.0);
  float size = r * (0.55 + 0.9 * h.x * h.x);
  float edge = max(soft * size, px);
  // the flake keeps inside its cell however it wobbles: a pixel needs to look at its own cell only
  float room = max(0.0, 0.5 - (size + edge) / spacing - 0.02);
  // wobble side to side and a little up and down, each flake at its own pace
  float w = uTime * (0.6 + 1.2 * h.y) + h.x * 30.0;
  vec2 c = 0.5 + (h.xy - 0.5) * room + vec2(sin(w), 0.4 * sin(w * 1.7 + 1.0)) * room * 0.5;
  // tumbling: the flake turns edge on and back, a clump of crystals glinting as it does
  vec2 v = (f - c) * cell * s;
  float turn = 0.6 + 0.4 * abs(sin(uTime * (1.0 + 2.0 * h.y) + h.x * 9.0));
  v = mat2(cos(h.x * 6.3), sin(h.x * 6.3), -sin(h.x * 6.3), cos(h.x * 6.3)) * v;
  float dist = length(v / vec2(1.0, turn));
  float a = alpha * (1.0 - smoothstep(size - edge, size + edge, dist));
  // a big soft flake is spread thin: its light over a wider disc
  a *= min(1.0, (size * size) / ((size + edge) * (size + edge)) * 1.6);
  return vec4(vec3(0.94 + 0.12 * turn - 0.06), 1.0) * a;
}

void main() {
  vec4 c = vec4(0.0);
  float px = 1.5 * fwidth(vWorld.x);
  // the key light as lit() has it: the moon's by night
  vec3 key = uTint * mix(vec3(1.0), uMoon, uNight);
#ifdef FAR
  c += layer(0.28, 7.0, 40.0, 0.9, 0.5, 0.55, 0.6, 1.0, px);
  c += layer(0.42, 10.0, 60.0, 1.1, 0.4, 0.65, 0.55, 2.0, px);
  c += layer(0.62, 14.0, 85.0, 1.4, 0.35, 0.75, 0.5, 3.0, px);
  // far away they are lost in the air
  c.rgb = mix(c.rgb * key, airAt(vWorld.y) * c.a * 1.15, 0.45);
#else
  if (uPart != 1) {
    c += layer(0.9, 26.0, 110.0, 2.2, 0.3, 0.95, 0.45, 4.0, px);
    c += layer(1.4, 44.0, 160.0, 3.2, 0.35, 0.95, 0.4, 5.0, px);
  }
  if (uPart != 0) {
    c += layer(2.3, 80.0, 230.0, 5.5, 0.5, 0.8, 0.35, 6.0, px);
    c += layer(3.8, 150.0, 320.0, 10.0, 0.9, 0.5, 0.3, 7.0, px);
    c += layer(6.0, 260.0, 420.0, 18.0, 1.0, 0.3, 0.25, 8.0, px);
  }
  c.rgb *= key * mix(floorShadeAt(vWorld).r, 1.0, 0.55);
  // none over the soil's cut face: they land on the floor (the journey's pass has no floor)
  if (uPart != 2) c *= smoothstep(-8.0, 4.0, vWorld.y - floorAt(vWorld.x));
#endif
  o = min(c, vec4(1.0));
}
