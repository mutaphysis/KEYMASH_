// A far tree in the fog (far.vert places it): the forest's own trunk pictures, blurred by depth (a mip bias: a cheap
// depth of field, as the prototype's backdrop), darkened and greyed like anything seen against bright air, then
// mixed toward the sky right behind it (far.glsl): by its row's depth, all the way up its trunk toward its cut top (it
// goes up into the haze where its crown would be), and at its foot, where the mist lies on its floor. Its foot stands
// under its floor's top (far.ts, farfloor.frag), which covers it, bent with it (layers/trunks.ts treeGrid); just over
// that top it takes the floor's look (farFloor), so what of its roots reaches higher goes into the floor.
//
// Solid: the mip blur spreads the picture's alpha into a wide translucent fringe, through which the rows behind
// showed, so the blurred alpha is drawn tighter again: the body opaque, only the silhouette's edge soft. Depth shows
// as fog toward the sky, never as what stands behind showing through.
//
// A row come close on a journey is the next forest's trees: its bark is lit as the forest lights its trunks (lit():
// the key light's tint, and in the WEATHER twin night, wet and snow), so nothing jumps as that forest takes over.

#include "far.glsl"

in vec2 vWorld;
in vec2 vScreen;
in vec2 vRow;
in vec2 vUV;
in float vDown;
in float vGround;
flat in vec3 vLook;

uniform sampler2D uTree; // premultiplied

out vec4 o;

/** how high over its floor's top a tree's foot takes the floor's look at most (row units, a ragged line), and how
 * soft that line is */
const float FOOT_RISE = 45.0;
const float FOOT_SOFT = 20.0;

void main() {
  float px = pxOf(vWorld);
  vec4 c = texture(uTree, vUV, vLook.y);
  float a = smoothstep(0.2, 0.8, c.a) * smoothstep(0.0, 0.03, vDown);
  if (a < 0.004) discard;
  // seen against the light: the bark's colour goes toward the deep air's, its shade stays, darker than the sky. A row
  // come close (a journey's) turns back toward its bark as the forest shows it, lit as the forest's trunks are
  vec3 bark = c.rgb / max(c.a, 1e-4);
  vec3 rgb = mix(bark, vec3(luma(bark)), 0.6) * airAt(vWorld.y + 900.0) * 1.5;
  // lit only while the row comes close: every row at rest stands 1.7 deep or more, where none of the light would
  // show, and lit()'s weather (noise, drops, snow) cost every far pixel for nothing. vLook is flat: the whole tree
  // takes the same branch
  float close = 1.0 - smoothstep(1.0, 1.7, vLook.x);
  if (close > 0.0) {
    // out in the air, above any floor: no soil for the night to darken, nothing soaked from below
    Surface s = surface(vec4(bark * 0.85, 1.0), BARK, vWorld, -100.0, px);
    // its foot in a drift against it, as the forest's trunks' moss is (lit(): snow over a trunk's moss), as high as
    // the pack lies and a little more: so the row arrives as its forest will stand
    s.moss = 1.0 - smoothstep(0.0, 30.0 + 90.0 * uPack, vRow.y - vGround);
    rgb = mix(rgb, lit(s), close);
  }
  float fog = clamp(vLook.z * (0.85 + 0.3 * vDown), 0.0, 1.0);
  fog = mix(fog, 1.0, 1.0 - smoothstep(0.0, 0.4, vDown));
  fog = mix(fog, 1.0, farMist(vRow, vRow.y - vGround, vLook.x));
  fog = mix(fog, 1.0, farSunk(uMist));
  vec3 sky = skyBehind(vScreen);
  vec3 shown = mix(rgb, sky, fog);
  // its foot in its floor: below a ragged line a little over the floor's top it takes the floor's own look, as the
  // forest lays its ground over a tree's foot (tree.frag), so root tips reaching up out of the floor melt into it
  // instead of ending in front of it (user, 3 Dec). Only under the highest that line comes: worked out on every far
  // pixel, the floor's look nearly tripled the far trees' cost (perf.ts, M4: 0.29 → 0.79 ms at home)
  float above = vRow.y - vGround - FAR_PACK * uPack;
  if (above < FOOT_RISE) {
    float edge = 0.6 * vnoise(vec2(vRow.x / 31.0, vLook.x * 17.0 + 9.0)) + 0.4 * vnoise(vec2(vRow.x / 11.0, vLook.x * 17.0 + 3.0));
    edge *= FOOT_RISE;
    shown = mix(shown, farFloor(vRow, vWorld, sky, -above, vLook), 1.0 - smoothstep(edge - FOOT_SOFT, edge, above));
  }
  o = vec4(shown * a, a);
}
