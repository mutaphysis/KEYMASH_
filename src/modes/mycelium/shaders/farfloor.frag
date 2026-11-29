// A far row's floor (farfloor.vert): the moss and earth its trees stand in, a dark silhouette at that distance,
// coloured and fogged like its trunks (far.frag): toward the sky behind by its row's depth, and by the mist lying on
// it, thickest along its top. Its top is ragged with moss, dipping up to FAR_RAG below its line, soft above it. No
// picture of its own: at a sixth of the world's size and blurred by fog, a tone with a little noise is all that shows.

#include "far.glsl"

in vec2 vWorld;
in vec2 vScreen;
in vec2 vRow;
in float vDown;
flat in vec3 vLook;

out vec4 o;

/** how light the floor is (straight), before the air's colour: a little darker than the far bark */
const float FLOOR_TONE = 0.3;

void main() {
  float d = vLook.x;
  float rag = FAR_RAG * (0.6 * vnoise(vec2(vRow.x / 70.0, d * 17.0)) + 0.4 * vnoise(vec2(vRow.x / 23.0, d * 17.0 + 5.0)));
  float a = smoothstep(-FAR_SOFT, 0.0, vDown - rag);
  if (a < 0.004) discard;
  vec3 rgb = vec3(FLOOR_TONE * (0.8 + 0.4 * vnoise(vRow / 90.0))) * airAt(vWorld.y + 900.0) * 1.5;
  float fog = min(1.0, vLook.z * 1.15);
  fog = mix(fog, 1.0, farMist(vRow, -vDown, d));
  fog = mix(fog, 1.0, farSunk(uMist));
  o = vec4(mix(rgb, skyBehind(vScreen), fog) * a, a);
}
