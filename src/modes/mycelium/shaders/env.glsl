// The climate every lit shader shares, and the light it puts on things. One set of uniforms, filled once a frame by
// the renderer from the climate as it is now (render.ts: the air from climate.ts airOf, the rest straight from
// ClimateNow, the wind from wind.ts windOf), and lit(): the one place a surface gets its light. A shader that lights
// anything builds a Surface and calls lit() instead of multiplying by the key light itself, so a snowy night or a wet
// dusk reaches all of them at once, and a feature that changes the light changes it here. The air's colours are
// composed in climate.ts, never here: season, then time of day, then rain or snow, then fog.

#include "noise.glsl"
#include "wind.glsl"

uniform vec3 uSkyHigh, uSkyLow; // the air high up, and at the floor (air.glsl)
uniform vec3 uLight;            // the light's glow in the sky
uniform vec3 uTint;             // the key light by day, as the air colours it: on everything lit
uniform vec3 uDeep;             // what the soil darkens toward, deep down
uniform vec3 uMoon;             // the moon's light against the day's: by night the key light turns to it
uniform float uNight;           // 0 day … 1 night
uniform float uWet;             // how wet the surfaces are, 0 dry … 1 wet through
uniform float uSoak;            // how far under the floor the rain has soaked (view units)
uniform float uPack;            // how deep snow lies, 0 none … 1 a full pack
uniform float uSunStrength;     // 0 overcast … 1 a clear day: how bright sun flecks get (flecks()), the sky's glow
uniform vec2 uSunDir;           // where the key light comes from, a unit vector toward it (up and left in the
                                // afternoon): the sky's glow sits there (sky.glsl), the flecks lean with it; the
                                // shade map half as far (slice.ts shadeSlant). One sun: integration.md, 5.3
uniform float uFog;             // ground fog, 0 none … 1 thick (the morning's mist too): the far floors' mist

#include "fleck.glsl"

// What a surface is under whatever moss grows on it: each takes the weather its own way
const int LEAVES = 0; // waxy: wet, they darken less; their bright ones hold drops
const int BARK = 1;   // wet, it darkens most in the channels the water runs down, which glisten
const int SOIL = 2;   // rain soaks into it from above; the moon doesn't reach under the floor
const int STONE = 3;  // in the soil: soaked and dark by night with it

/** a surface to light. surface() fills what every one has; the rest is left at "none" for the caller to set */
struct Surface {
  vec4 c;      // its colour as it is, premultiplied
  int kind;    // LEAVES, BARK, SOIL, STONE
  float moss;  // how much of it is moss (0 … 1): wet through in rain, drops on its tips, snow on it
  vec2 world;  // where it is (view units)
  float depth; // how far under the forest floor (view units; above it, negative)
  float light; // how much of the key light reaches it: the canopy's shade over it (1 unless set). Set here, not
               // multiplied afterwards, so the sun's flecks (direct light) aren't dimmed by it; the share of gaps
               // letting the sun through follows it too (fleckAt's `open`)
  float up;    // how much it faces up, its normal's y (-1 down … 1 up): where snow settles. -1 unless set
  vec3 n;      // its normal, z toward the eye, where it has one (the bark's relief): where a wet sheen shows
  float tips;  // 0 … 1: where it stands out bright (moss tips, the brighter leaves): drops hang there
  float px;    // view units per pixel: a drop is never drawn thinner than one
  float fleck; // 0 … 1: how much of a sunfleck lands on it (what faces the light and stands out: the moss's tips, the
               // bark's ridges; behind a piece of canopy none). 0 unless set: no fleck is worked out
  float squash; // how flat a fleck lies on it (fleckAt): about 2 on the floor, 1 unless set, below 1 on bark
};

Surface surface(vec4 c, int kind, vec2 world, float depth, float px) {
  return Surface(c, kind, 0.0, world, depth, 1.0, -1.0, vec3(0.0), 0.0, px, 0.0, 1.0);
}

/** view units per pixel at a point of a mesh drawn through the camera (no rotation, so x tells). Before any discard */
float pxOf(vec2 world) {
  return abs(dFdx(world.x));
}

/** sun flecks on s (fleck.glsl): o, its colour c lit in its shade, with the sun through the canopy's gaps added where
 * one lands (s.fleck), as bright as the sun is (the moon's by night) */
vec3 flecks(Surface s, vec3 c, vec3 o) {
  if (s.fleck <= 0.0) return o;
  float f = fleckAt(s.world, s.squash, s.light) * s.fleck;
  return f > 0.0 ? fleckLit(o, c, s.c.a, f) : o;
}

#ifdef WEATHER
// the weather's terms: only a lit program's WEATHER variant has them (lit())

const float DESATURATE = 0.6;       // how much colour the night takes out (in moonlight the eye sees little colour)
const float NIGHT_SOIL = 0.15;      // and how much darker the soil's cut face gets deep down: the moon doesn't reach
const vec3 SNOW = vec3(0.93, 0.95, 0.99); // snow in daylight
const vec3 SKY_IN_DROP = vec3(0.85, 0.9, 0.95); // what a drop or a wet sheen mirrors: the sky's light
const vec3 SHEEN_TOWARD = vec3(-0.25, 0.55, 1.0); // where a wet sheen catches the light: upper left and in front

/** a surface's colour c wetted by w, `tone` its own brightness (straight): water fills its pores and stops the light
 * scattering off it, so it darkens (its dark parts most, as on wet bark and earth) and its colour deepens */
vec3 wetten(vec3 c, float tone, float w) {
  vec3 d = c * mix(1.0, 0.36 + 0.44 * smoothstep(0.0, 0.7, tone), w);
  return max(d + (d - vec3(luma(d))) * 0.3 * w, 0.0);
}

/**
 * Drops on a surface: one per cell (view units) at a place of its own, about half the cells holding one, a bright
 * point a fraction of the cell across that twinkles slowly as the leaves above stir the light (on the wind's clock).
 * Never thinner than a pixel: smaller ones fade instead, so they don't crawl when the camera moves.
 */
float drops(vec2 p, float cell, float seed, float px) {
  vec2 c = floor(p / cell);
  vec2 h = hash22(c + seed);
  vec2 at = (c + 0.2 + 0.6 * h) * cell;
  float r = cell * (0.06 + 0.06 * h.x);
  float rp = max(r, px * 0.8);
  float d = length(p - at) / rp;
  float there = step(0.5, hash12(c + seed + 17.0));
  float twinkle = 0.55 + 0.45 * sin(uWindTime * (0.7 + 1.6 * h.y) + h.x * 40.0);
  return there * twinkle * exp(-d * d * 2.5) * (r / rp) * (r / rp);
}

/** the damp front in the soil: how far down the rain has got under x, rising and dipping over long stretches, a
 * few narrow tongues running ahead (water finds its own ways down), ragged up close */
float soakFront(vec2 world) {
  float front = uSoak * (1.0 + 0.5 * (fbm(vec2(world.x / 160.0, 0.3) + 9.0) - 0.5));
  front += 0.4 * uSoak * smoothstep(0.58, 0.85, fbm(vec2(world.x / 16.0, world.y / 80.0) + 4.0));
  return front + (vnoise(world / vec2(5.0, 9.0)) - 0.5) * 12.0;
}

/**
 * The weather on surface s: its colour c as the weather leaves it, and the light `key` it is lit by, in order:
 * - wet (uWet): darker and deeper in colour, moss wet through, bark most in its channels, leaves less (waxy), the
 *   soil as far down as the rain has soaked (uSoak), a little darker still at the damp's front where water gathers;
 *   drops on the moss's tips and the brighter leaves, a sheen on the bark's channels where its relief faces the
 *   light, sliding down with the water (the sky's light mirrored, lit like the surface it lies on);
 * - snow (uPack): on what faces up, on what stands out first (moss tips, the bark's ridges), the gaps between last,
 *   in patches that close up as the pack deepens, and over all the moss at a trunk's foot (a drift against it);
 *   lying on the surface it keeps the surface's own light and shade;
 * - night (uNight): the colours drain, the soil's cut face falls into shadow, the key light turns to the moon's.
 * Each term in a branch of its own: only what the climate brings costs anything.
 */
void weather(Surface s, inout vec3 c, inout vec3 key) {
  float a = s.c.a;
  if (uWet > 0.0) {
    // stemflow: the water running down the trunk gathers in channels, darker and glistening
    float channel = smoothstep(0.5, 0.7, fbm(vec2(s.world.x / 5.0, s.world.y / 140.0) + 31.0));
    float w = s.kind == LEAVES ? 0.6 : s.kind == BARK ? 0.8 + 0.2 * channel : 0.0;
    float edge = 0.0;
    if (s.kind >= SOIL) {
      float front = soakFront(s.world);
      w = 0.6 * (1.0 - smoothstep(front - 26.0, front + 4.0, s.depth));
      edge = smoothstep(front - 36.0, front - 8.0, s.depth) * (1.0 - smoothstep(front - 8.0, front + 4.0, s.depth));
    }
    c = wetten(c, luma(s.c.rgb) / max(a, 1e-4), uWet * max(w, s.moss)) * (1.0 - 0.12 * edge * uWet);
    // drops on the tips: fine ones on moss, bigger on leaves
    float d = s.kind == LEAVES ? drops(s.world, 10.0, 23.0, s.px) : drops(s.world, 7.0, 3.0, s.px) + 0.6 * drops(s.world, 4.0, 8.0, s.px);
    float sheen = s.tips * d;
    // the sheen on the bark, where its relief faces the light, sliding down with the water; out in the air only
    if (s.kind == BARK) {
      float spec = pow(max(dot(s.n, normalize(SHEEN_TOWARD)), 0.0), 10.0);
      float flow = smoothstep(0.45, 0.85, vnoise(vec2(s.world.x / 3.0, (s.world.y + uWindTime * 45.0) / 22.0)));
      sheen += (1.0 - s.moss) * spec * (0.25 + 0.75 * channel) * (0.35 + 0.65 * flow) * smoothstep(0.0, 25.0, -s.depth);
    }
    c += sheen * uWet * a * SKY_IN_DROP;
  }
  if (uPack > 0.0) {
    float tone = luma(s.c.rgb) / max(a, 1e-4);
    float patches = 1.0 - smoothstep(0.45, 0.6, fbm(s.world / 6.0 + 21.0) - 0.25 * uPack);
    float caught = 2.2 * uPack * smoothstep(0.0, 0.4, s.up) * patches * smoothstep(0.1, 0.35, tone);
    // the moss climbing a trunk's foot lies under a drift banked against it, whichever way it faces, so the floor's
    // pack goes over into the bark through snow, not through green moss (user, 30 Nov); its darkest hollows last
    if (s.kind == BARK) caught = max(caught, 2.6 * uPack * s.moss * smoothstep(0.03, 0.2, tone));
    float up = max(s.up, 0.0);
    c = mix(c, SNOW * (0.82 + 0.18 * up) * mix(0.55, 1.1, smoothstep(0.05, 0.5, tone)) * a, clamp(caught, 0.0, 0.95));
  }
  if (uNight > 0.0) {
    c = mix(c, vec3(luma(c)), DESATURATE * uNight);
    c *= 1.0 - NIGHT_SOIL * uNight * smoothstep(20.0, 160.0, s.depth);
    key *= mix(vec3(1.0), uMoon, uNight);
  }
}
#endif

/**
 * The light on a surface (premultiplied out, before its shade and any haze): its colour as the weather leaves it
 * (weather()) under the key light (uTint, times s.light: the shade it lies in), and sun flecks (flecks()) over that.
 * The weather is compiled in only in a program's WEATHER variant (shaders/index.ts), which the renderer draws with
 * while the climate brings any (climate.ts, weathered). Without it this is the plain product each shader always
 * worked out, to the bit: the compiler reorders and fuses a product with what is around it, and the weather's code
 * beside it, even behind a branch never taken, changed how and moved a last bit at a pixel here and there.
 */
vec3 lit(Surface s) {
  vec3 c = s.c.rgb;
  vec3 key = uTint * s.light;
#ifdef WEATHER
  weather(s, c, key);
#endif
  return flecks(s, c, c * key);
}
