// The forest floor at any world point, for things standing in it: the floor's curve (floorat.glsl) and the strip's
// texel at a point the way ground.frag shows it there (straight down from the strip's top, where the mesh goes along
// the curve's normal: the same within a few units where the floor is gentle).

#include "floorat.glsl"
#include "strip.glsl"

uniform float uLift;  // the strip's top above the curve (view units)
uniform float uMossV; // v where the moss ends in the strip picture

/** the ground strip's texel at world point p (premultiplied; transparent above its tufts), and v, its row in the
 * strip's picture */
vec4 groundAt(vec2 p, out float v) {
  vec4 c = groundColumn(p.x);
  v = clamp((c.x + uLift - p.y) / c.z, 0.0, 1.0);
  v = v < c.w ? v / c.w * uMossV : uMossV + (v - c.w) / (1.0 - c.w) * (1.0 - uMossV);
  return strip(vec2(c.y, v));
}
