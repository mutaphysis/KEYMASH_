// A far tree: a trunk's picture standing in one of the far rows (far.ts). A row at depth d sees d times the world
// around the camera's centre (no perspective in the camera), so its trees are placed in the row's own units and mapped
// back here: panning moves them 1/d as fast, zooming scales them the same, their floor sinks toward the camera's height
// the further back they stand. The parallax of real depth.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;   // in its row's units
layout(location = 1) in vec2 aUV;    // in the trunk's page
layout(location = 2) in vec2 aLocal; // across its picture 0 … 1; down it, 0 at the top, 1 at its foot
layout(location = 3) in vec3 aLook;  // its row's depth, blur (mip bias), fog

out vec2 vWorld;
out vec2 vScreen;
out vec2 vUV;
out vec2 vLocal;
flat out vec3 vLook;

void main() {
  vWorld = uCam.xy + (aPos - uCam.xy) / aLook.x;
  vUV = aUV;
  vLocal = aLocal;
  vLook = aLook;
  gl_Position = toClip(vWorld);
  vScreen = gl_Position.xy * 0.5 + 0.5;
}
