// The trees' roots in the soil (after mycelium/04-roots), in two passes over the same ribbons:
//   shadow  the earth darkened around each root, soft, wider than it (damp soil pressed against the bark), and a
//           little more under it than over it (light from above)
//   bark    the tree's own bark, taken from its trunk's picture (a band up its middle, mirrored along the root, at a
//           finer scale the thinner the root), wrapped round a cylinder: lit from above, dark at the sides. Out of the
//           light down here: graded like the trunk, stained toward the soil with clinging earth, lit as a thing in
//           the soil (lit(): soaked with it in rain, dark with it by night), darker with depth
// Both fade in as the root leaves the moss under its trunk's foot, and a fork out of its parent, so thinner roots
// join thicker ones softly instead of with a cut edge. A tip just ends, thin as it has tapered.

#include "env.glsl"

in vec2 vWorld;
in float vSide;
in float vRibbon;
in float vAlong;
in vec2 vEnds;
in float vRad;
in float vHalf;
in float vDepth;
in float vMoss;
in vec2 vNormal;

uniform int uPass;        // 0 bark, 1 shadow
uniform sampler2D uTree;  // the trunk's picture, premultiplied
uniform vec4 uBark;       // the band of bark in it: centre u, top v, half width, height (in its uv)
uniform vec4 uGrade;      // the trunk's tint, saturation
uniform float uDark;      // the shadow's strength
uniform float uDim;       // the soil's shade
uniform vec3 uEarth;      // the soil's colour
uniform float uBarkScale; // texels of bark per view unit along a thick root
uniform vec2 uDrift;      // where the noise is read: each program its own

out vec4 o;
const vec3 ROOT_BROWN = vec3(0.42, 0.29, 0.19);
const float ROOT_LIGHT = 0.3; // no root lighter than this, whatever its trunk
/** a fork fades in over its own radii plus this (view units of path), on a short root (a rootlet) over no more than
 * this share of its length */
const float FORK_FADE = 10.0;
const float FADE_SHARE = 0.35;

void main() {
  float px = pxOf(vWorld);
  // how far past either end of the root (the caps reach on past them): its shadow and its bark end round, not cut
  float over = max(vEnds.x - vAlong, 0.0) + max(vAlong - vEnds.y, 0.0);
  float a = length(vec2(over / max(vRad, 1e-3), vSide));
  // roots leave the trunk's foot in the moss: fade them in as they reach the soil under it; and each from its
  // start (a fork out of its parent, a main root where it shows under shallow moss)
  float emerge = smoothstep(vMoss - 5.0, vMoss + 40.0, vDepth);
  float span = FADE_SHARE * (vEnds.y - vEnds.x);
  emerge *= smoothstep(vEnds.x, vEnds.x + min(FORK_FADE + 2.0 * vRad, span), vAlong);
  if (uPass == 1) {
    // soft, from the middle out to the ribbon's edge and round past its ends (the caps reach a half width on); the
    // lower side darker: the hollow the root lies in
    float k = 1.0 - smoothstep(0.0, 1.0, length(vec2(over / max(vHalf, 1e-3), vRibbon)));
    float below = vSide * vNormal.y < 0.0 ? 1.0 : 0.55;
    float alpha = uDark * k * k * below * emerge;
    o = vec4(uEarth * 0.25 * alpha, alpha);
    return;
  }
  // the bark: across the band as round a cylinder, along it mirrored; thin roots take it finer, not squeezed
  vec2 size = vec2(textureSize(uTree, 0));
  float across = asin(clamp(vSide, -1.0, 1.0)) / 1.5708;
  float scale = uBarkScale * mix(1.0, 2.0, 1.0 - smoothstep(2.0, 14.0, vRad));
  float half_ = min(uBark.z * size.x, vRad * scale) / size.x;
  float along = vAlong * scale / size.y;
  float v = uBark.y + uBark.w * abs(fract(along / uBark.w / 2.0) * 2.0 - 1.0);
  vec2 uv = vec2(uBark.x + across * half_, v);
  // what needs the pixels around (the edge's width, the bark's mip) before the discard: past it they may be gone,
  // and they are, just outside the edge being smoothed
  float fw = fwidth(a);
  vec4 c = texture(uTree, uv);
  if (a > 1.0) discard;
  float aa = 1.0 - smoothstep(1.0 - 1.5 * fw, 1.0, a);
  vec4 blur = textureLod(uTree, uv, 5.0);
  vec3 rgb = c.a > 0.05 ? c.rgb / c.a : vec3(0.25, 0.2, 0.15);
  vec3 mean = blur.a > 0.05 ? blur.rgb / blur.a : rgb;
  // a root's bark is the trunk's, out of the light: its texture (each texel over the bark's broad tone, so a
  // birch's white doesn't come along) on a brown between the trunk's and a root's
  float detail = pow(luma(rgb) / max(luma(mean), 1e-3), 0.85);
  vec3 tone = mix(mean, ROOT_BROWN * luma(mean) / luma(ROOT_BROWN), 0.6);
  tone *= min(1.0, ROOT_LIGHT / max(luma(tone), 1e-3));
  rgb = tone * detail;
  rgb = mix(vec3(luma(rgb)), rgb, uGrade.w) * uGrade.rgb;
  // round: lit from above (the side whose normal points up), dark toward both edges, a damp sheen along the top
  float up = vSide * vNormal.y;
  float round_ = sqrt(max(1.0 - vSide * vSide, 0.0));
  rgb *= mix(0.3, 1.0, round_) * (1.0 + 0.35 * up);
  rgb += 0.05 * pow(max(up, 0.0), 3.0) * round_;
  // stained: toward the soil's colour at the same brightness, earth clinging in blotches
  rgb = mix(rgb, luma(rgb) * uEarth / max(luma(uEarth), 1e-3), 0.3);
  float clod = smoothstep(0.55, 0.8, fbm(vWorld / 6.0 + uDrift + 11.0));
  rgb = mix(rgb, uEarth * 0.8, 0.6 * clod);
  Surface s = surface(vec4(rgb, 1.0), STONE, vWorld, vDepth, px);
  s.light = uDim;
  rgb = lit(s);
  rgb = mix(rgb, uDeep, 0.6 * smoothstep(150.0, 900.0, vDepth));
  float alpha = aa * emerge;
  o = vec4(rgb * alpha, alpha);
}
