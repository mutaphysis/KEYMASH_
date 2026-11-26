// The sky as it stands behind everything (mycelium/09-farwoods-v2, after the research prototype's themes): the
// climate's air (air.glsl), lit toward a glow where the key light comes from (uSunDir: high in the afternoon, low at
// dusk, the moon's by night, faint under cloud) and deep away from it, with a band of mist lying where the far woods'
// floors meet the eye's height, drifting with the wind. The far trunks (far.frag) fade into exactly this colour, so a
// trunk deep in the fog turns into the sky behind it.

#include "air.glsl"
#include "camera.glsl"

uniform vec2 uAspect; // screen width / height, 1

/** how deep the mist band's floor lies (its parallax: as the far rows', far.ts) */
const float MIST_DEPTH = 3.0;
/** out in the open over the far floors the air moves this much faster than the forest's breeze (uWindDrift): the
 * banks drift about as fast as 09's did on their own clock */
const float FAR_WIND = 2.5;
/** where the glow sits on the screen (0 … 1) by the sun's lean, -1 … 1 (glowLean): across by GLOW_ACROSS of it, and
 * lower the lower the sun. At the afternoon's slant (0.35, a lean of 0.573) exactly where 09 had its light: (0.2, 0.98) */
const float GLOW_ACROSS = 0.5231;
const float GLOW_TOP = 1.1444;
const float GLOW_DROP = 0.5;

/** the sun's lean from straight up, -1 … 1 (+ toward the right): uSunDir's, softened so a low sun stays on screen */
float glowLean() {
  return uSunDir.x / length(vec2(uSunDir.x, 0.5 * uSunDir.y));
}

/** the glow at screen point s (0 … 1): 1 at the light, falling off softly over most of the screen */
float glowAt(vec2 s) {
  float lean = glowLean();
  vec2 d = (s - vec2(0.5 + GLOW_ACROSS * lean, GLOW_TOP - GLOW_DROP * lean * lean)) * uAspect;
  return exp(-dot(d, d) * 1.6);
}

/** the sky at screen point s, world point w */
vec3 skyAt(vec2 s, vec2 w) {
  float g = glowAt(s);
  // how much the light shows: a clear day all of it, under cloud a little, by night the moon's, dim and blue-grey
  float k = uSunStrength;
  vec3 light = uLight * mix(vec3(1.0), uMoon, uNight);
  // near the light the air takes the light's colour, away from it it goes deep: the backlit air of the prototype.
  // With no light to speak of (overcast) the air is even
  vec3 c = mix(airAt(w.y) * mix(1.0, 0.6 + 0.4 * smoothstep(0.0, 0.6, g), k), light, k * (0.7 * g * g + 0.12 * g));
  // the far floors meet near the eye's height; their mist lies there, in slow banks drifting with the wind, thicker
  // and taller in fog (the morning's mist too)
  float floorY = uCam.y - uCam.y / MIST_DEPTH;
  float band = exp(-abs(w.y - floorY - 30.0) / ((110.0 + 60.0 * step(floorY, w.y)) * (1.0 + uFog)));
  float drift = uWindDrift * FAR_WIND;
  float bank = fbm(vec2((uCam.x + (w.x - uCam.x) * MIST_DEPTH - drift) / 1400.0, w.y / 110.0));
  float thick = mix(0.3 + 0.55 * smoothstep(0.3, 0.75, bank), 1.0, 0.6 * uFog);
  c = mix(c, airAt(-60.0) * (0.85 + 0.2 * k * g) + light * k * g * 0.25, band * thick);
  return c * (0.95 + 0.1 * fbm(vec2((w.x - drift / MIST_DEPTH) / 320.0, w.y / 140.0)));
}
