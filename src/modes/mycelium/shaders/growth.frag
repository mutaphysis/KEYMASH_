// What grows out of the moss: the library's plants and mushrooms, drawn before the floor, so its moss closes over
// their feet (on the hill, drawn before them, a foot fades out instead). In the canopy's shade like the moss around
// them, darker toward the foot where the moss crowds round, browned with the season (only what is green: berries,
// flowers and stems keep their colour), lit as leaves are (lit(): wet, night, snow), the hill's further back and a
// little into the air. A mushroom's picture crosses over to the next of its life.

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

uniform sampler2D uPlants;  // premultiplied
uniform sampler2D uShrooms; // premultiplied
uniform float uGain;        // the studio photographs toned down to the forest's light
uniform vec2 uDrawn;        // the mushrooms are painted, brighter and purer than a photograph: their saturation, gain

out vec4 o;

/** the picture at uv in this one's atlas, with derivatives taken outside the branch */
vec4 tap(vec2 uv, vec2 dx, vec2 dy) {
  return vAtlas > 0.5 ? textureGrad(uShrooms, uv, dx, dy) : textureGrad(uPlants, uv, dx, dy);
}

void main() {
  vec2 dx = dFdx(vUV), dy = dFdy(vUV);
  float px = pxOf(vWorld);
  vec4 c = tap(vUV, dx, dy);
  if (vMix > 0.0) c = mix(c, tap(vUV2, dx, dy), vMix);
  // its alpha, and its foot fading out just under where it stands
  c *= vLook.w * smoothstep(-6.0, 8.0, vFoot);
  if (c.a < 0.003) discard;
  vec3 rgb = c.rgb / c.a;
  // the season browns the green: straw and bronze at the same brightness, a little patchy along the plant
  float green = smoothstep(0.02, 0.12, (rgb.g - max(rgb.r, rgb.b)) / max(rgb.g, 0.05));
  float l = luma(rgb);
  vec3 straw = l * mix(vec3(1.5, 1.08, 0.55), vec3(1.6, 0.95, 0.5), vnoise(vWorld / 30.0));
  if (vAtlas > 0.5) rgb = mix(vec3(l), rgb, uDrawn.x) * uDrawn.y;
  rgb = mix(rgb, straw, vLook.y * green);
  // lit as leaves are, standing in the air over the floor; the bright parts are where drops hang and snow settles
  Surface sf = surface(vec4(rgb, 1.0), LEAVES, vWorld, -max(vFoot, 0.0), px);
  sf.up = 0.4;
  sf.tips = smoothstep(0.35, 0.6, l);
  // the moss crowds round the foot: darker there, in the moss's own shade
  float foot = mix(0.5, 1.0, smoothstep(0.0, 50.0, vFoot));
  rgb = lit(sf) * uGain * vLook.x * foot * shadeAt(vWorld, 0.0).r;
  rgb = mix(rgb, airAt(vWorld.y), vLook.z);
  o = vec4(rgb * c.a, c.a);
}
