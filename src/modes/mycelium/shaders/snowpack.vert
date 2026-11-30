// The snowpack's ribbon (layers/snow.ts): per column a vertex under the curve it lies on and one above it, high
// enough for the deepest drift; the fragment stage cuts the snow's own outline out of it.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;    // world
layout(location = 1) in float aFloor; // the curve's y in this column (the floor's, or the hill's tufts')

out vec2 vWorld;
out float vFloor;

void main() {
  vWorld = aPos;
  vFloor = aFloor;
  gl_Position = toClip(aPos);
}
