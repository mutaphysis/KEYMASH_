// The wind over the forest: one field, the same as wind.ts (gustAt, windAt, swayAt, slantAt there), so the gust that
// sways a crown here is the one that shakes a leaf loose on the CPU. Gusts roll through from upwind at WIND_GUST_SPEED
// on the wind's clock, a few seconds of sharp peak every so often, riding a slow swell. The uniforms come once a frame
// from the climate (wind.ts windOf), the WIND_* tuning is #defined from wind.ts (shaders/index.ts): neither side tunes
// alone. Any stage may include it (a vertex stage to sway, env.glsl for lit()). Plain floats only: test/wind.test.ts
// reads these functions as they are written and holds them to wind.ts'.

uniform float uWindTime;   // the wind's clock (seconds: faster in a stronger wind; still with reduced motion)
uniform float uWindDir;    // where it blows: 1 to the right … -1 to the left, through 0 while it turns
uniform float uWindBreeze; // the steady breeze, 0 … 1 (0.3 calm)
uniform float uWindGust;   // how strong its gusts get, 0 … 1 (0.5 calm, 1 a full storm)
uniform float uWindDrift;  // how far the breeze has carried what floats in the air (view units, + right): fog, curtains

/** the wind's clock as it reaches x: downwind a gust arrives later */
float windClock(float x) {
  return uWindTime - uWindDir * x / WIND_GUST_SPEED;
}

/** the slow swell at x, 0 … 1 (0.5 on average) */
float swellAt(float x) {
  float t = windClock(x);
  return 0.5 + 0.5 * sin(t * 0.23) * sin(t * 0.071 + 1.3);
}

/** how strong the gust at x is now, 0 … uWindGust */
float gustAt(float x) {
  float t = windClock(x);
  float g = max(0.0, sin(t * 0.61 + 2.0 * sin(t * 0.17))) * swellAt(x);
  return uWindGust * g * g;
}

/** the wind at x now: view units a second, + to the right */
float windAt(float x) {
  float breeze = WIND_BREEZE * uWindBreeze * (1.0 - WIND_SWELL + 2.0 * WIND_SWELL * swellAt(x));
  return uWindDir * (breeze + WIND_GUST * gustAt(x));
}

/** how far something standing in the wind at x leans now, about -1 … 1, + to the right; `phase` its own */
float swayAt(float x, float phase) {
  float t = windClock(x);
  float g = gustAt(x);
  float rock = (0.75 - 0.35 * g) * sin(t * WIND_ROCK + phase) + (0.25 + 0.35 * g) * sin(t * WIND_ROCK * WIND_OVERTONE + 1.7 * phase);
  return uWindDir * (WIND_SWAY_BREEZE * uWindBreeze + WIND_SWAY_GUST * g) + (WIND_SWAY_ROCK + WIND_SWAY_ROCK_GUST * g) * rock;
}

/** the slant of something falling at `fall` view units a second: sideways (+ right) per unit down */
float slantAt(float x, float fall) {
  return windAt(x) / fall;
}
