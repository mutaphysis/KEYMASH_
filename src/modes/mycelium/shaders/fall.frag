// A falling leaf (mycelium/02-falling-leaves): the library's photograph of one (the ground atlas' litter), recoloured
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

void main() {
  // the strip's lookups and pxOf need their derivatives in every pixel of a quad: no early discard before them
  float v;
  vec4 g = groundAt(vWorld, v);
  float px = pxOf(vWorld);
  vec4 c = texture(uAtlas, vUV, vLook.w);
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
  float shade = shadeAt(vWorld, 0.0).r;
  Surface s = surface(vec4(col * mix(LIGHT, 1.0, lie), 1.0), LEAVES, vWorld, -max(above, 0.0), px);
  s.light = mix(mix(shade, 1.0, GLOW), shade, lie);
  // one lying faces up: snow settles on it, drops hang on it in rain
  s.up = lie;
  s.tips = smoothstep(0.35, 0.6, luma(col));
  vec3 rgb = mix(lit(s), airAt(vWorld.y), vLook.x);
  float a = c.a * vLeaf.z * (1.0 - moss);
  o = vec4(rgb * a, a);
}
