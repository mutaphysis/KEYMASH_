// Mist lying on a floor (mycelium/20-groundfog): one look for the ground fog in the forest (fog.frag) and the mist on
// the far rows' floors (far.glsl farMist), so a far row sinking into its mist sinks into the same banks. The banks
// roll with the breeze (a drift the caller takes from uWindDrift), their tops higher here, lower there and billowing
// where the body swells; inside, the body thins into gaps and thickens into folds, more of it low down; a thin streaky
// haze lies higher up. The body churns slowly on the wind's clock, which stands still with reduced motion.

#include "noise.glsl"
#include "wind.glsl"

/** a bank of mist at a point: how much of it there is (0 … 1), its body's noise there, where that noise was read and
 * through which warp (fog.frag takes a second look at the body toward the light), and how high its top stands */
struct Bank {
  float a;
  float n;
  vec2 q;
  vec2 warp;
  float top;
};

/**
 * The mist at point p (view or row units), h over the level it settles to, its banks H high, its noise k times as
 * large as the ground fog's own, at `seed` (a different bank per veil and row), carried `drift` by the breeze.
 * Thickening all the way down to the floor: a bank with a flat body and an edge put white socks on the trunks.
 * `fine` false (a constant, so the compiler drops the rest) leaves out what a far row's blur hides anyway: the slow
 * churn of the body and the streaks in the haze above (an even haze instead), two of its five noises.
 */
Bank fogBank(vec2 p, float h, float H, float k, float seed, float drift, bool fine) {
  float t = uWindTime;
  vec2 q = vec2((p.x - drift) / (260.0 * k), p.y / (90.0 * k)) + seed;
  vec2 warp = fine ? vec2(fbm(q * 0.6 + vec2(0.0, t * 0.03)), fbm(q * 0.6 + vec2(5.2, -t * 0.025))) : vec2(0.5);
  float n = fbm(q + 1.6 * warp);
  float top = H * (0.4 + fbm(vec2((p.x - drift * 0.8) / (420.0 * k) + seed, t * 0.02 + seed)));
  top += H * 0.7 * (n - 0.5);
  float ramp = clamp((top - h) / (top + H * 0.25), 0.0, 1.0);
  float bank = ramp * (2.0 - ramp) * smoothstep(0.15, 0.6, n + 0.55 * clamp(1.0 - h / max(top, 1.0), 0.0, 1.0));
  // higher up a thin haze with streaks in it, stretched along the breeze
  float s = fine ? fbm(vec2((p.x - drift * 1.4) / (520.0 * k) + seed * 1.7, p.y / (34.0 * k) + t * 0.015)) : 0.5;
  float streak = (0.12 + 0.3 * smoothstep(0.5, 0.85, s)) * exp(-max(h - top * 0.5, 0.0) / (H * 1.3));
  return Bank(clamp(bank + streak, 0.0, 1.0), n, q, warp, top);
}

/** how high over the level it settles to the mist of banks H high still shows: past this, a pixel may skip it */
float fogReach(float H) {
  return 4.0 * H;
}
