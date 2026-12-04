// A far row's floor (farfloor.vert): the moss and earth its trees stand in, a dark silhouette at that distance,
// coloured and fogged like its trunks (far.frag): toward the sky behind by its row's depth, and by the mist lying on
// it, thickest along its top. Its top is ragged with moss, its tufts up to FAR_RAG over its line, soft above them: under its line it covers
// whole, as the forest's moss does (dipping under it, it left its trees' feet standing on mist: user, 3 Dec). No
// picture of its own: at a sixth of the world's size and blurred by fog, a tone with a little noise is all that shows.

#include "far.glsl"

in vec2 vWorld;
in vec2 vScreen;
in vec2 vRow;
in float vDown;
flat in vec3 vLook;

out vec4 o;

void main() {
  float d = vLook.x;
  float rag = FAR_RAG * (0.6 * vnoise(vec2(vRow.x / 70.0, d * 17.0)) + 0.4 * vnoise(vec2(vRow.x / 23.0, d * 17.0 + 5.0)));
  float a = smoothstep(-FAR_SOFT, 0.0, vDown + rag);
  if (a < 0.004) discard;
  o = vec4(farFloor(vRow, vWorld, skyBehind(vScreen), vDown, vLook) * a, a);
}
