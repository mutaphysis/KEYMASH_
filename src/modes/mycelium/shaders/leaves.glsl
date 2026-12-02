// The crown's leaves: the leaf fill hex-tiled like the moss carpets (offsets and left-right mirroring), and every
// leaf recoloured by its tree's season in its kind's colours. The photographs' own greens vary from picture to picture
// and leaf to leaf; only their brightness is kept (the shading, veins, leaves in front of leaves) and mapped onto the
// season's colours, so strip and fill match and a crown turns together. Each kind turns its own way: birch to gold,
// oak to russet, beech to copper, maple to red; the season itself is each tree's (crown.ts: treeSeason). Patches the
// size of a spray of leaves drift a little ahead of or behind it, more in autumn. Twigs (not green in the photograph)
// stay their own colour, greyed.

#include "noise.glsl"
#include "hex.glsl"

uniform sampler2D uLeafFill;
uniform float uLeafTile; // view units one fill repeat covers
uniform vec3 uLeafGain;  // matches the fill's colour to the canopy strip's dense top
uniform float uLeafLuma; // the canopy strip's mean brightness: what maps onto a season's middle colour
uniform float uSeason;   // its tree's: 0 summer, 1 turning, 2 the peak of autumn, 3 the dry leaves of winter
uniform int uLeafKind;   // trees.ts: LEAVES

vec3 leafTap(vec2 uv, vec2 v, vec2 dx, vec2 dy) {
  vec2 h = hash22(v + 53.0);
  vec2 u = uv + h;
  if (fract(h.x * 13.7) > 0.5) u.x = -u.x;
  return textureGrad(uLeafFill, u, dx, dy).rgb;
}

/** the leaf fill at a world point (opaque, straight colour) */
vec3 leafFill(vec2 world) {
  vec2 uv = vec2(world.x, -world.y) / uLeafTile;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec3 w;
  vec2 v1, v2, v3;
  hexGrid(uv * HEX_K, w, v1, v2, v3);
  vec3 c = hexBlend(leafTap(uv, v1, dx, dy), leafTap(uv, v2, dx, dy), leafTap(uv, v3, dx, dy), w, 0.6);
  return c * uLeafGain;
}

#include "season.glsl"

/** season s's colour in this tree's kind of leaves at brightness l (0 shade, 0.5 the middle, 1 full light) */
vec3 seasonColor(float s, float l) {
  return seasonColorOf(uLeafKind, s, l);
}

/** a leaf texel (straight colour) at a world point, in the season's colours */
vec3 leafColor(vec3 c, vec2 world) {
  float l = luma(c);
  // green in the photograph is leaf; dark is leaf too (shade between leaves, whatever its hue)
  float leaf = max(smoothstep(0.0, 0.04, c.g - max(c.r, c.b)), 1.0 - smoothstep(0.06, 0.16, l));
  float autumn = smoothstep(0.3, 1.0, uSeason) * (1.0 - smoothstep(2.2, 2.9, uSeason));
  float spread = mix(0.1, 0.4, autumn);
  float s = uSeason + (fbm(world / 45.0 + 13.0) - 0.5) * 2.0 * spread;
  vec3 tinted = seasonColor(clamp(s, 0.0, 3.0), clamp(0.5 * l / uLeafLuma, 0.0, 1.0));
  vec3 twig = mix(vec3(l), c, 0.5);
  return mix(twig, tinted, leaf);
}
