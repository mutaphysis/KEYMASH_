// A band of mist across the view (layers/fog.ts): as wide as the camera sees, from under the floor's lowest point to
// over the highest its banks can reach (uBand), so its fragments are paid for only where fog can be. Four corners, no
// buffers: a triangle fan (a line loop for the wireframe).

#include "camera.glsl"

uniform vec2 uBand; // world y: its bottom, its top

out vec2 vScreen;
out vec2 vWorld;

void main() {
  vec2 c = vec2(gl_VertexID == 1 || gl_VertexID == 2 ? 1.0 : -1.0, gl_VertexID >= 2 ? 1.0 : 0.0);
  vWorld = vec2(uCam.x + c.x * uCam.z, mix(uBand.x, uBand.y, c.y));
  gl_Position = toClip(vWorld);
  vScreen = gl_Position.xy * 0.5 + 0.5;
}
