// A far tree: a trunk's picture standing in one of the far rows (far.ts). A row at depth d sees d times the world
// around the camera's centre (no perspective in the camera), so its trees are placed in the row's own units and mapped
// back here: panning moves them 1/d as fast, zooming scales them the same, their floor sinks toward the camera's height
// the further back they stand. The parallax of real depth. On a journey the row comes closer (fardepth.glsl). Its mesh
// is the forest's trees' (layers/trunks.ts treeGrid), its foot bent with the floor under it.

#include "camera.glsl"
#include "fardepth.glsl"

layout(location = 0) in vec2 aPos;    // in its row's units
layout(location = 1) in vec2 aUV;     // in the trunk's page
layout(location = 2) in vec2 aGround; // its row's floor line under it (row units); down its picture, 0 … 1 at its foot
layout(location = 3) in float aDepth; // its row's depth

out vec2 vWorld;
out vec2 vScreen;
out vec2 vRow;
out vec2 vUV;
out float vDown;
out float vGround;
flat out vec3 vLook;

void main() {
  float d = farDepth(aDepth);
  vRow = aPos;
  vWorld = uCam.xy + (aPos - uCam.xy) / d;
  vUV = aUV;
  vDown = aGround.y;
  vGround = aGround.x;
  vLook = vec3(d, farBlur(d), farFog(d));
  gl_Position = toClip(vWorld);
  vScreen = gl_Position.xy * 0.5 + 0.5;
}
