// A far row's floor (far.ts, FarFloor): per column of its mesh a vertex FAR_RAG + FAR_SOFT over its line (its moss's
// tufts and their soft edge), one on the line, and one at its foot, in the row's units and mapped back as its trees are (far.vert). The
// floor reaches down only to where something in front covers it: the forest floor (floorat.glsl, under its curve:
// its strip is solid there) or the row in front (under the lowest its line comes), whichever is higher, and
// never above its own line: a floor wholly behind the forest floor is a line. Deeper it would shade only what is
// hidden, and it did, a whole screen of it at home and close up. While a journey moves the forest (uReach) the forest
// floor in front of it isn't where this slice's curve says: then it reaches down to the view's bottom, so no far tree
// floats.

#include "camera.glsl"
#include "floorat.glsl"
#include "fardepth.glsl"

uniform float uPack; // how deep snow lies (env.glsl): the floor's line rises with the pack (FAR_PACK)

layout(location = 0) in float aX;    // across, in its row's units
layout(location = 1) in float aLine; // its floor's line here, row units
layout(location = 2) in float aKind; // 0 over the line, 1 on it, 2 its foot
layout(location = 3) in vec3 aLook;  // its row's depth, the depth of the row in front (0: none), the lowest that
                                     // row's line comes (row units)

out vec2 vWorld;
out vec2 vScreen;
out vec2 vRow;
out float vDown;
flat out vec3 vLook;

/** how far under the forest floor's curve, and under the lowest top of the row in front, a far floor still reaches
 * (view units): the forest floor's curve is read at this floor's columns, and dips a little between them */
const float OVERLAP = 40.0;

void main() {
  float d = farDepth(aLook.x);
  // its line (its trees' feet bend with it, layers/trunks.ts treeGrid: it hides them as the forest floor does)
  float top = aLine + FAR_PACK * uPack;
  float y = aKind < 0.5 ? top + FAR_RAG + FAR_SOFT : top;
  if (aKind > 1.5) {
    float x = uCam.x + (aX - uCam.x) / d;
    float cover = uReach > 0.5 ? uCam.y - uCam.w - OVERLAP : floorAt(x) - OVERLAP;
    if (aLook.y > 0.0 && uReach < 0.5) {
      float front = farDepth(aLook.y);
      cover = max(cover, uCam.y + (aLook.z - uCam.y) / front - OVERLAP);
    }
    float line = uCam.y + (top - uCam.y) / d;
    y = uCam.y + (min(line, cover) - uCam.y) * d;
  }
  vRow = vec2(aX, y);
  vDown = top - y;
  vWorld = uCam.xy + (vRow - uCam.xy) / d;
  vLook = vec3(d, farBlur(d), farFog(d));
  gl_Position = toClip(vWorld);
  vScreen = gl_Position.xy * 0.5 + 0.5;
}
