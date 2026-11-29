// What grows out of the moss: per plant or mushroom a column of rows from its foot up, bent by the wind and placed
// on the CPU (layers/growth.ts), so the vertices arrive in the world already.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;    // world
layout(location = 1) in vec2 aUV;     // in its atlas: the picture
layout(location = 2) in vec2 aUV2;    // the next picture of a mushroom's life (the same one for a plant)
layout(location = 3) in float aMix;   // how far it has gone from the one to the next
layout(location = 4) in float aFoot;  // view units above its foot
layout(location = 5) in float aAtlas; // 0 the plants, 1 the mushrooms
layout(location = 6) in vec4 aLook;   // its light, how far it has browned, how far it has faded into the air, alpha
layout(location = 7) in float aCut;   // world y the moss in front covers it up to (a mushroom's: far below for a plant)

out vec2 vWorld;
out vec2 vUV;
out vec2 vUV2;
out float vFoot;
flat out float vMix;
flat out float vAtlas;
flat out vec4 vLook;
flat out float vCut;

void main() {
  vWorld = aPos;
  vUV = aUV;
  vUV2 = aUV2;
  vFoot = aFoot;
  vMix = aMix;
  vAtlas = aAtlas;
  vLook = aLook;
  vCut = aCut;
  gl_Position = toClip(aPos);
}
