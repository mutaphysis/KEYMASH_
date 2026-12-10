// What grows out of the moss: the library's plants, drawn before the floor, so its moss closes over their feet (on the
// hill, drawn before them, a foot fades out instead), and its mushrooms, drawn after the floor, standing down in the
// moss: below a ragged line over a mushroom's foot nothing is drawn, so the floor's own moss shows in front of it.
// A plant in the canopy's shade like the moss around it, darker toward the foot where the moss crowds round, browned
// with the season (only what is green: berries, flowers and stems keep their colour), the hill's further back and a
// little into the air. A mushroom is painted, an illustration over the photographs: it keeps its colour and most of
// its light, and its picture crosses over to the next of its life. Both lit as leaves are (lit(): wet, night, snow),
// but snow lies on a mushroom only on top (its cap's), worked out here from its picture.

// the sun's flecks without their fine dapple (fleck.glsl): it hardly shows on fronds, and they lie many layers deep
#define FLECK_COARSE

#include "noise.glsl"
#include "env.glsl"
#include "air.glsl"
#include "shademap.glsl"
#include "snowtop.glsl"

in vec2 vWorld;
in vec2 vUV;
in vec2 vUV2;
in float vFoot;
flat in float vMix;
flat in float vAtlas;
flat in vec4 vLook;
flat in float vCut;
flat in float vTall;

uniform sampler2D uPlants;   // premultiplied
uniform sampler2D uShrooms0; // premultiplied: the mushrooms, a life whole on either page
uniform sampler2D uShrooms1;
uniform float uGain;         // the studio photographs toned down to the forest's light
uniform vec2 uDrawn;         // the painted mushrooms: their saturation and gain

out vec4 o;

/** how ragged the moss's top in front of a mushroom is (view units, either way) */
const float RAG = 4.0;
/** in snow a mushroom stands down in it: cut off over the moss's line by this share of the pack's depth there
 * (snowtop.glsl: its drifts with it), fading out over SNOW_SOFT view units into it, but never over more than
 * SNOW_HIDES of its height (its cap stays in sight). The pack's whole depth would bury most of one */
const float SNOW_SINK = 0.3;
const float SNOW_SOFT = 3.0;
const float SNOW_HIDES = 0.45;
/** how deep snow lies on a mushroom's cap under a full pack (view units: the picture has 4 texels to one) */
const float CAP_SNOW = 3.0;

/** the picture at uv in this one's atlas, with derivatives taken outside the branch */
vec4 tap(vec2 uv, vec2 dx, vec2 dy) {
  if (vAtlas < 0.5) return textureGrad(uPlants, uv, dx, dy);
  return vAtlas < 1.5 ? textureGrad(uShrooms0, uv, dx, dy) : textureGrad(uShrooms1, uv, dx, dy);
}

#ifdef WEATHER
/** how much of the picture (both lives, as they cross over) lies `off` from here */
float coverAt(vec2 off, vec2 dx, vec2 dy) {
  float a = tap(vUV + off, dx, dy).a;
  return vMix > 0.0 ? mix(a, tap(vUV2 + off, dx, dy).a, vMix) : a;
}

/** how clear the way from here to `to` is (the picture empty along it): 1 clear, 0 inside it all the way */
float clearTo(vec2 to, vec2 dx, vec2 dy) {
  return 1.0 - 0.5 * (coverAt(to * 0.5, dx, dy) + coverAt(to, dx, dy));
}
#endif

void main() {
  vec2 dx = dFdx(vUV), dy = dFdy(vUV);
  float wx = dFdx(vWorld.x), wy = dFdy(vWorld.y);
  float px = pxOf(vWorld);
  bool drawn = vAtlas > 0.5;
  vec4 c = tap(vUV, dx, dy);
  if (vMix > 0.0) c = mix(c, tap(vUV2, dx, dy), vMix);
  float solid = c.a;
  // its alpha; a plant's foot fading out just under where it stands; a mushroom's cut off by the moss in front, along
  // tufts a few units across
  float above = vWorld.y - vCut - RAG * (2.0 * fbm(vec2(vWorld.x / 4.0, 7.3)) - 1.0);
  c *= vLook.w * (drawn ? smoothstep(-1.0, 1.5, above) : smoothstep(-6.0, 8.0, vFoot));
#ifdef WEATHER
  // in snow a mushroom stands down in the pack: cut off over the moss's line, as much higher as the pack lies deep
  // there (its drifts), fading out softly as into powder; never over more than SNOW_HIDES of it
  if (drawn && uPack > 0.0) {
    float snow = min(vCut + SNOW_SINK * packTop(vWorld.x), vWorld.y - vFoot + SNOW_HIDES * vTall);
    c *= smoothstep(0.0, SNOW_SOFT, vWorld.y - snow);
  }
#endif
  if (c.a < 0.003) discard;
  vec3 rgb = c.rgb / c.a;
  float l = luma(rgb);
  if (drawn) {
    rgb = max(mix(vec3(l), rgb, uDrawn.x) * uDrawn.y, 0.0);
#ifdef WEATHER
    // snow on a mushroom lies on top only: on what faces up, where its picture is empty a little way up, and up to
    // either side at 45° too (the crown of its cap; not a steep side, not a stem, not the gills), as deep as the
    // pack, a little uneven, over the painted outline there too. lit() puts none on it: its rule (what faces up and
    // isn't dark) whitened all of it and left the outline standing, a hard dark line along the texels
    if (uPack > 0.0) {
      vec2 up = dy / (abs(wy) > 1e-6 ? wy : 1e-6), side = dx / (abs(wx) > 1e-6 ? wx : 1e-6);
      float deep = CAP_SNOW * uPack * (0.6 + 0.8 * vnoise(vec2(vWorld.x / 3.0, 5.1)));
      vec2 slope = 0.7071 * deep * side;
      float open = min(clearTo(up * deep, dx, dy), min(clearTo(0.7071 * deep * up - slope, dx, dy), clearTo(0.7071 * deep * up + slope, dx, dy)));
      // on the cap itself, not on the picture's faint fringe around it (a pale halo in the air)
      rgb = mix(rgb, SNOW * 0.95, smoothstep(0.15, 0.6, open) * smoothstep(0.05, 0.3, solid) * min(1.0, 1.5 * uPack));
    }
#endif
  }
  else {
    // the season browns the green: straw and bronze at the same brightness, a little patchy along the plant
    float green = smoothstep(0.02, 0.12, (rgb.g - max(rgb.r, rgb.b)) / max(rgb.g, 0.05));
    vec3 straw = l * mix(vec3(1.5, 1.08, 0.55), vec3(1.6, 0.95, 0.5), vnoise(vWorld / 30.0));
    rgb = mix(rgb, straw, vLook.y * green) * uGain;
  }
  // lit as leaves are, standing in the air over the floor; the bright parts are where drops hang and snow settles
  Surface sf = surface(vec4(rgb, 1.0), LEAVES, vWorld, -max(vFoot, 0.0), px);
  sf.up = drawn ? -1.0 : 0.4;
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
