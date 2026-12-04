// What grows out of the moss: the library's plants, drawn before the floor, so its moss closes over their feet (on the
// hill, drawn before them, a foot fades out instead), and its mushrooms, drawn after the floor, standing down in the
// moss: below a ragged line over a mushroom's foot nothing is drawn, so the floor's own moss shows in front of it.
// A plant in the canopy's shade like the moss around it, darker toward the foot where the moss crowds round, browned
// with the season (only what is green: berries, flowers and stems keep their colour), the hill's further back and a
// little into the air. A mushroom is painted, an illustration over the photographs: it keeps its colour and most of
// its light, and its picture crosses over to the next of its life. Both lit as leaves are (lit(): wet, night, snow).

// the sun's flecks without their fine dapple (fleck.glsl): it hardly shows on fronds, and they lie many layers deep
#define FLECK_COARSE

#include "noise.glsl"
#include "env.glsl"
#include "air.glsl"
#include "shademap.glsl"

in vec2 vWorld;
in vec2 vUV;
in vec2 vUV2;
in float vFoot;
flat in float vMix;
flat in float vAtlas;
flat in vec4 vLook;
flat in float vCut;

uniform sampler2D uPlants;   // premultiplied
uniform sampler2D uShrooms0; // premultiplied: the mushrooms, a life whole on either page
uniform sampler2D uShrooms1;
uniform float uGain;         // the studio photographs toned down to the forest's light
uniform vec2 uDrawn;         // the painted mushrooms: their saturation and gain

out vec4 o;

/** how ragged the moss's top in front of a mushroom is (view units, either way) */
const float RAG = 4.0;

/** the picture at uv in this one's atlas, with derivatives taken outside the branch */
vec4 tap(vec2 uv, vec2 dx, vec2 dy) {
  if (vAtlas < 0.5) return textureGrad(uPlants, uv, dx, dy);
  return vAtlas < 1.5 ? textureGrad(uShrooms0, uv, dx, dy) : textureGrad(uShrooms1, uv, dx, dy);
}

void main() {
  vec2 dx = dFdx(vUV), dy = dFdy(vUV);
  float px = pxOf(vWorld);
  bool drawn = vAtlas > 0.5;
  vec4 c = tap(vUV, dx, dy);
  if (vMix > 0.0) c = mix(c, tap(vUV2, dx, dy), vMix);
  // its alpha; a plant's foot fading out just under where it stands; a mushroom's cut off by the moss in front, along
  // tufts a few units across
  float above = vWorld.y - vCut - RAG * (2.0 * fbm(vec2(vWorld.x / 4.0, 7.3)) - 1.0);
  c *= vLook.w * (drawn ? smoothstep(-1.0, 1.5, above) : smoothstep(-6.0, 8.0, vFoot));
  if (c.a < 0.003) discard;
  vec3 rgb = c.rgb / c.a;
  float l = luma(rgb);
  if (drawn) rgb = max(mix(vec3(l), rgb, uDrawn.x) * uDrawn.y, 0.0);
  else {
    // the season browns the green: straw and bronze at the same brightness, a little patchy along the plant
    float green = smoothstep(0.02, 0.12, (rgb.g - max(rgb.r, rgb.b)) / max(rgb.g, 0.05));
    vec3 straw = l * mix(vec3(1.5, 1.08, 0.55), vec3(1.6, 0.95, 0.5), vnoise(vWorld / 30.0));
    rgb = mix(rgb, straw, vLook.y * green) * uGain;
  }
  // lit as leaves are, standing in the air over the floor; the bright parts are where drops hang and snow settles
  Surface sf = surface(vec4(rgb, 1.0), LEAVES, vWorld, -max(vFoot, 0.0), px);
  sf.up = 0.4;
  sf.tips = smoothstep(0.35, 0.6, l);
  // a plant: the moss crowds round its foot, darker there, in the moss's own shade. A mushroom: only just over the moss,
  // and half the canopy's shade, so it stands out of the photographs
  float shade = floorShadeAt(vWorld).r;
  float foot = drawn ? mix(0.75, 1.0, smoothstep(0.0, 10.0, above)) : mix(0.5, 1.0, smoothstep(0.0, 50.0, vFoot));
  sf.light = drawn ? mix(1.0, shade, 0.5) : shade;
  // a sunfleck on what stands in one: its fronds' and caps' brighter parts catch it, the dark between them less;
  // softer than on the moss (a frond is narrow and turns, a fleck falls on few of its leaves)
  sf.fleck = 0.6 * smoothstep(0.08, 0.4, l);
  rgb = lit(sf) * vLook.x * foot;
  rgb = mix(rgb, airAt(vWorld.y), vLook.z);
  o = vec4(rgb * c.a, c.a);
}
