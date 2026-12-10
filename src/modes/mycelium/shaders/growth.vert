// What grows out of the moss: per plant or mushroom a column of rows from its foot up, placed on the CPU at rest
// (layers/growth.ts), bent here by the one wind (wind.glsl swayAt), so a plant's column is only rebuilt when the
// season or the ground changes it. Still with reduced motion (the wind's clock stands).

#include "camera.glsl"
#include "wind.glsl"

layout(location = 0) in vec2 aPos;    // world, at rest
layout(location = 1) in vec2 aUV;     // in its atlas: the picture
layout(location = 2) in vec2 aUV2;    // the next picture of a mushroom's life (the same one for a plant)
layout(location = 3) in float aMix;   // how far it has gone from the one to the next
layout(location = 4) in float aFoot;  // view units above its foot
layout(location = 5) in float aAtlas; // 0 the plants, 1 and 2 the mushrooms' pages
layout(location = 6) in vec4 aLook;   // its light, how far it has browned, how far it has faded into the air, alpha
layout(location = 7) in float aCut;   // world y the moss in front covers it up to (a mushroom's: far below for a plant)
layout(location = 8) in vec4 aSway;   // where it stands (x), its own phase, its top's bend at full sway (a share of
                                      // its height), its height above its foot
layout(location = 9) in float aTilt;  // how far it leans (radians)

out vec2 vWorld;
out vec2 vUV;
out vec2 vUV2;
out float vFoot;
flat out float vMix;
flat out float vAtlas;
flat out vec4 vLook;
flat out float vCut;
flat out float vTall;

void main() {
  // its top bent sideways, more the higher up, and dipping a little, so it bends rather than stretches; along its lean
  float top = aSway.w;
  float h = max(0.0, aFoot) / top;
  float bend = aSway.z * swayAt(aSway.x, aSway.y);
  vec2 d = vec2(bend * top * h * h, -0.5 * bend * bend * top * h * h * h);
  float c = cos(aTilt);
  float s = sin(aTilt);
  vec2 p = aPos + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  vWorld = p;
  vUV = aUV;
  vUV2 = aUV2;
  vFoot = aFoot;
  vMix = aMix;
  vAtlas = aAtlas;
  vLook = aLook;
  vCut = aCut;
  vTall = aSway.w;
  gl_Position = toClip(p);
}
