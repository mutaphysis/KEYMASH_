// The climate every lit shader shares: one set of uniforms, filled once a frame by the renderer from the climate as it
// is now (climate.ts: airOf; render.ts puts them in the frame's shared uniforms). A shader that lights or tints
// anything includes this instead of declaring its own, so a snowy night or a rainy dusk reaches all of them at once.
// Composed in climate.ts, never here: season, then time of day, then rain or snow, then fog.

uniform vec3 uSkyHigh, uSkyLow; // the air high up, and at the floor (air.glsl)
uniform vec3 uLight;            // the light's glow in the sky
uniform vec3 uTint;             // the key light on everything lit
uniform vec3 uDeep;             // what the soil darkens toward, deep down

// Planned, each with the feature that first needs it (integration.md, 5.3), so none is declared before it is set:
//   uniform float uNight;         0 day … 1 night: the key light dims, the moon's takes over
//   uniform float uWet;           how wet the surfaces are: darker, a sheen on what faces the light
//   uniform float uSnow;          how deep snow lies on what faces up
//   uniform float uFog;           ground fog, 0 none … 1 thick
//   uniform float uWindTime;      the wind's clock (ClimateNow.windTime)
//   uniform vec2 uSunDir;         where the light comes from: the shade map, rays, flecks and glints all take it
//   uniform float uSunStrength;   0 overcast … 1 a clear day (the moon's at night)
//   float gustAt(float x);        the one gust field on uWindTime: crowns, falling leaves, plants, flecks, fog, rain
