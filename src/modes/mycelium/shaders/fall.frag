// A falling leaf: the library's photograph of one (the ground atlas' litter), recoloured
// like its crown (season.glsl: only its brightness is kept and mapped onto its tree's season in its kind's colours, a
// little further on, since the turned ones fall first), its back paler and duller. Lit as the crowns' leaves are
// (lit(): the key light, by night the moon's, wet in rain, snow on one lying), in the canopy's shade (the floor's
// layer of the shade map): in the air light comes through it from all round, so less shaded and a little brighter;
// lying, in the floor's light. Then the air between it and the eye. A leaf close to the eye is out of focus: a
// blurrier mip. One lying on the floor sinks into the moss: where the floor's strip (groundat.glsl) has a taller tuft
// the leaf gives way, and the moss drawn under it shows (the same texel), so tufts stand in front of it whole.

#include "noise.glsl"
#include "env.glsl"
#include "air.glsl"
#include "season.glsl"
#include "groundat.glsl"
#include "shademap.glsl"

in vec2 vWorld;
in vec2 vUV;
flat in vec4 vLeaf;
flat in vec4 vLook;
flat in float vLie;

uniform sampler2D uAtlas; // premultiplied

out vec4 o;

const float BACK = 0.8;   // its back is this bright
const float PHOTO = 0.15; // and this much of the photograph's own colour stays in the recoloured leaf
const float GLOW = 0.4;   // in the air light comes through a leaf: it is this much less in the canopy's shade
const float LIGHT = 1.2;  // and this much brighter than the floor it falls to
/** how much more a leaf's sprite may be squeezed one way than the other before the mip follows the squeezed way */
const float ANISO = 4.0;

/** the mip for the sprite at uv: by the way its pixel's footprint is least squeezed, up to ANISO times the other's. A
 * leaf turned edge-on is squeezed across its width only: by that way alone (what texture() takes), its whole length
 * went to a mip a few pixels across, a smear (blurrier still when it is near, out of focus: the bias) */
float leafLod(vec2 uv) {
  vec2 size = vec2(textureSize(uAtlas, 0));
  vec2 dx = dFdx(uv) * size;
  vec2 dy = dFdy(uv) * size;
  // the footprint's two half axes squared: the eigenvalues of its Jacobian's JᵀJ
  float a = dot(dx, dx);
  float b = dot(dy, dy);
  float c = dot(dx, dy);
  float mid = 0.5 * (a + b);
  float r = sqrt(max(0.25 * (a - b) * (a - b) + c * c, 0.0));
  float major = mid + r;
  float minor = max(mid - r, 0.0);
  return 0.5 * log2(max(max(minor, major / (ANISO * ANISO)), 1e-8));
}

void main() {
  // the strip's lookups and pxOf need their derivatives in every pixel of a quad: no early discard before them
  float v;
  vec4 g = groundAt(vWorld, v);
  float px = pxOf(vWorld);
  vec4 c = textureLod(uAtlas, vUV, leafLod(vUV) + vLook.w);
  vec3 straight = c.rgb / max(c.a, 1e-4);
  vec3 col = straight;
  if (vLeaf.x >= 0.0) {
    vec3 tinted = seasonColorOf(int(vLeaf.x + 0.5), vLeaf.y, clamp(0.5 * luma(straight) / vLook.z, 0.0, 1.0));
    col = mix(tinted, straight * luma(tinted) / max(luma(straight), 1e-3), PHOTO);
  }
  if (vLeaf.w < 0.0) col = mix(col, vec3(luma(col)), 0.3) * BACK;
  // how far it has settled into lying: its light, its facing and the moss over it ease from the air's to the floor's
  float lie = vLie;
  // lying in the moss: the taller tufts stand in front of it, more the deeper it lies; the higher a part of the leaf,
  // the more it stands out. Where a tuft wins the leaf simply isn't drawn: the floor under it is that tuft
  float above = vWorld.y - floorAt(vWorld.x);
  float hl = clamp(0.8 + above / 40.0, 0.0, 1.0);
  float moss = lie * g.a * heightMix(hl, stripHeight(g) * (0.3 + 0.6 * vLook.y), 0.5, 0.08);
  float shade = floorShadeAt(vWorld).r;
  Surface s = surface(vec4(col * mix(LIGHT, 1.0, lie), 1.0), LEAVES, vWorld, -max(above, 0.0), px);
  s.light = mix(mix(shade, 1.0, GLOW), shade, lie);
  // one lying faces up: snow settles on it, drops hang on it in rain
  s.up = lie;
  s.tips = smoothstep(0.35, 0.6, luma(col));
  vec3 rgb = mix(lit(s), airAt(vWorld.y), vLook.x);
  float a = c.a * vLeaf.z * (1.0 - moss);
  o = vec4(rgb * a, a);
}
