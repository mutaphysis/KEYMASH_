// Falling leaves (fall.ts, layers/fall.ts): a quad per leaf, turned, narrowed as it turns about its long axis and
// squashed lying down, all on the CPU; this only places it.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;  // world
layout(location = 1) in vec2 aUV;   // in the ground atlas
layout(location = 2) in vec4 aLeaf; // its kind of leaves (-1: a seed, as photographed), its season, how much shows, its side (-1 the back)
layout(location = 3) in vec4 aLook; // how far into the air it has faded, how deep it lies in the moss (0 in the air), its sprite's mean brightness, its blur
layout(location = 4) in float aLie;  // how far it has settled into lying: 0 in the air … 1 lying (fall.ts SETTLE)

out vec2 vWorld;
out vec2 vUV;
flat out vec4 vLeaf;
flat out vec4 vLook;
flat out float vLie;

void main() {
  vWorld = aPos;
  vUV = aUV;
  vLeaf = aLeaf;
  vLook = aLook;
  vLie = aLie;
  gl_Position = toClip(aPos);
}
