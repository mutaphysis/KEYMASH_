// A slice thinning out into the fog (slice.ts, SliceView.veil; the director's journey to the next slice): first its
// own sky (uSky, what its far woods fade into too) laid over it, in banks drifting with the wind so it doesn't fade
// evenly like a dimmer; toward the end the fog itself, the climate's air graded down the screen with paler banks in
// it. That last part is the same for every slice whatever its view (scaled, flown into), so where the director swaps
// two slices behind it, at 1, nothing changes. Premultiplied.

#include "env.glsl"
#include "noise.glsl"

in vec2 vScreen;

uniform float uVeil;
uniform sampler2D uSky;

out vec4 o;

/** how far across a bank of fog is (a share of the screen, across and down), how much paler a thick one is, how
 * fast the banks drift with the wind */
const vec2 BANK = vec2(0.45, 0.3);
const float PALE = 0.12;
const float DRIFT = 0.0015;

void main() {
  float bank = fbm((vScreen - vec2(uWindDrift * DRIFT, 0.0)) / BANK);
  // the banks run ahead of the veil and behind it: some of the slice goes first, all of it by the end
  float k = clamp(uVeil * 1.6 - 0.3 + 0.6 * (bank - 0.5), 0.0, 1.0) * smoothstep(0.0, 0.15, uVeil);
  k = mix(k, 1.0, smoothstep(0.85, 1.0, uVeil));
  // its own sky first, then the fog the journey goes through
  vec3 fog = mix(uSkyLow, uSkyHigh, 0.15 + 0.5 * vScreen.y) * (1.0 + PALE * smoothstep(0.4, 0.8, bank));
  vec3 rgb = mix(texture(uSky, vScreen).rgb, fog, smoothstep(0.5, 0.95, uVeil));
  o = vec4(rgb * k, k);
}
