// Fireflies, by night (layers/fireflies.ts): a quad each, no buffers (six vertices a fly from gl_VertexID). Each has
// its home somewhere across the world (uSpan) from the forest's seed, wanders slowly round it between the trunks, a
// little over the floor (following it as it rises and falls: floorat.glsl), and flashes now and then on its own beat.
// Taken in pairs (the wireframe's LINES) the six vertices outline its quad's bottom and right edges and a diagonal.

#include "camera.glsl"
#include "floorat.glsl"

uniform float uTime; // seconds (0 with reduced motion: they hang still)
uniform float uSeed; // the forest's: each its own flies
uniform vec2 uSpan;  // the world: its left edge, its width

out vec2 vLocal;       // -1 … 1 across the quad
flat out float vFlash; // how bright it is now, 0 … 1

/** the quad's half size (view units): room for the halo */
const float FLY_SIZE = 30.0;

float rand(float n, float k) {
  return fract(sin(n * 12.9898 + k * 78.233 + uSeed * 3.17) * 43758.5453);
}

void main() {
  float i = float(gl_VertexID / 6);
  int k = gl_VertexID % 6;
  // two triangles: 0 1 2, 2 1 3
  int c = k == 3 ? 2 : k == 4 ? 1 : k == 5 ? 3 : k;
  vec2 corner = vec2((c & 1) == 1 ? 1.0 : -1.0, c >= 2 ? 1.0 : -1.0);

  float t = uTime;
  float x = uSpan.x + rand(i, 1.0) * uSpan.y;
  // two slow sways each way, at the fly's own speeds: never quite repeating
  x += 70.0 * sin(t * (0.07 + 0.05 * rand(i, 2.0)) + 6.28 * rand(i, 3.0));
  x += 22.0 * sin(t * (0.23 + 0.1 * rand(i, 4.0)) + 6.28 * rand(i, 5.0));
  // most low over the moss, a few higher up between the trunks
  float lift = 30.0 + 300.0 * pow(rand(i, 6.0), 1.8);
  float y = floorAt(x) + lift;
  y += 26.0 * sin(t * (0.11 + 0.07 * rand(i, 7.0)) + 6.28 * rand(i, 8.0));
  y += 8.0 * sin(t * (0.5 + 0.3 * rand(i, 9.0)) + 6.28 * rand(i, 10.0));

  // the flash: a quick swell and a slower fade every few seconds, a faint glow between
  float beat = 2.6 + 4.0 * rand(i, 11.0);
  float phase = fract(t / beat + rand(i, 12.0));
  float flash = smoothstep(0.0, 0.06, phase) * (1.0 - smoothstep(0.06, 0.32, phase));
  vFlash = 0.12 + 0.88 * flash;
  // with reduced motion they hang still and glow evenly, none flashing
  if (t == 0.0) vFlash = 0.45;

  vLocal = corner;
  gl_Position = toClip(vec2(x, y) + corner * FLY_SIZE);
}
