// Falling leaves (fall.ts, layers/fall.ts): one instance per leaf, its quad's corners built here from gl_VertexID
// (0 top left, 1 top right, 2 bottom left, 3 bottom right). Turned, narrowed as it turns about its long axis and
// squashed lying down on the CPU, into its two half axes; this only places the corners.

#include "camera.glsl"

layout(location = 0) in vec2 aAt;   // its middle, world
layout(location = 1) in vec4 aAxes; // its half width (xy) and half height (zw) as turned in the picture's plane
layout(location = 2) in vec4 aUV;   // its sprite in the ground atlas: left, top, right, bottom
layout(location = 3) in vec4 aLeaf; // its kind of leaves (-1: a seed, as photographed), its season, how much shows, its side (-1 the back)
layout(location = 4) in vec4 aLook; // how far into the air it has faded, how deep it lies in the moss (0 in the air), its sprite's mean brightness, its blur
layout(location = 5) in float aLie;  // how far it has settled into lying: 0 in the air … 1 lying (fall.ts SETTLE)

out vec2 vWorld;
out vec2 vUV;
flat out vec4 vLeaf;
flat out vec4 vLook;
flat out float vLie;

void main() {
  bool right = (gl_VertexID & 1) == 1;
  bool top = gl_VertexID < 2;
  vWorld = aAt + (right ? aAxes.xy : -aAxes.xy) + (top ? aAxes.zw : -aAxes.zw);
  vUV = vec2(right ? aUV.z : aUV.x, top ? aUV.y : aUV.w);
  vLeaf = aLeaf;
  vLook = aLook;
  vLie = aLie;
  gl_Position = toClip(vWorld);
}
