// The snow pack's top over the forest floor (and, with HILL, over the hill's moss): where snowpack.frag ends the snow,
// and where the mushrooms standing in it are cut off (growth.frag), so both read the one line.

#include "noise.glsl"
#include "floorat.glsl"

uniform float uDepth; // how deep the pack lies on average (view units; it grows while it snows with uPack, env.glsl)
uniform vec2 uDrift;  // where the noise is read

/** the pack's top above the curve at x: drifts over long stretches, ripples, deeper in the floor's hollows */
float packTop(float x) {
  float s = 0.3 + 1.3 * fbm(vec2(x / 320.0, 4.2) + uDrift);
  // soft lumps where clumps of flakes landed together, a hand across
  s += 0.22 * (vnoise(vec2(x / 38.0, 1.3) + uDrift) - 0.5) + 0.1 * (vnoise(vec2(x / 11.0, 5.7)) - 0.5);
#ifndef HILL
  // the wind fills the hollows and scours the tops of mounds
  float hollow = 0.5 * (floorAt(x - 70.0) + floorAt(x + 70.0)) - floorAt(x);
  s += clamp(hollow / 25.0, -0.35, 0.6);
#endif
  return uDepth * max(s, 0.15) + 0.8 * (vnoise(vec2(x / 5.0, 8.1)) - 0.5);
}
