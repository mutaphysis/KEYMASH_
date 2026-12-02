// Sunflecks (after mycelium/19-sunflecks): the sun let through small gaps in the canopy, landing as discs of light on
// the moss, the hill, the bark, the plants and the snow. Each gap is a pinhole, so each fleck is a picture of the sun:
// round, soft all the way in (the sun is half a degree wide, the leaves round a gap blur it), bigger the higher its
// gap; where two overlap they add up. As the leaves above stir, gaps open and close (a fleck fades in and out over
// seconds) and the whole pattern sways a little, slowly, on the one wind's clock (uWindTime at FLECK_PACE: quicker in
// a stronger wind, still with reduced motion). Calm on purpose (user, 2 Dec): sharp, bright, quick ones were too
// much. A grid of cells, at most one fleck per cell, each pixel looks at its 3 × 3 neighbours: no texture, a few dozen
// ALU ops. One sun: as bright as the climate's (uSunStrength: cloud dims it), warm toward evening (uSunWarmth),
// leaning with it (uSunDir); by night the moon's, faint and cool. Included by env.glsl: lit() adds them (flecks()).
// A stage that #defines FLECK_COARSE before including env.glsl draws the flecks without their fine dapple: the plants
// and mushrooms, small and many layers deep, where it hardly shows and cost the most.

uniform vec3 uFlecks;     // the forest's own (crown.ts readFlecks): how big its flecks are (1: FLECK_CELL), what share of
                          // the leaves' gaps lets the sun through (the season's thinning leaves added: slice.ts); and
                          // their light, the climate's: none in rain (crown.ts fleckLight)
uniform float uSunWarmth; // the sun's colour, 0 a white noon … 1 a golden evening (the climate's)

const float FLECK_CELL = 96.0;                    // one fleck at most per this many view units (26 cm)
const vec3 FLECK_NOON = vec3(1.0, 0.92, 0.74);    // warm: sunlight against the shade's sky light
const vec3 FLECK_EVENING = vec3(1.0, 0.68, 0.36); // a low sun's
const vec3 FLECK_MOON = vec3(0.62, 0.74, 1.0);    // the moon's: cool
const float FLECK_GAIN = 1.6;                     // how much brighter than its shade a fleck lights a surface
const float FLECK_SHEEN = 0.08;                   // and light that doesn't take the surface's colour (gloss, scatter)
const float FLECK_GLOW = 0.22;                    // a faint glow round a fleck: its light scattered, in the eye too
const vec2 FLECK_FINE = vec2(2.4, 0.35);                   // the fine dapple's cells: this many times smaller, this bright
const float FLECK_PACE = 0.25;                    // how fast the leaves above stir against the wind's clock: a fleck
                                                  // fades in or out over seconds, the pattern sways slowly (user, 2 Dec)

/**
 * One layer of flecks at q (in cells), at the leaves' clock t, `share` of its gaps letting the sun through: their
 * light added up, about 1 inside a fleck. `rMax`: how big the largest is (in cells); `seed` a layer's own gaps.
 */
float fleckLayer(vec2 q, float t, float share, float rMax, float seed) {
  vec2 i0 = floor(q);
  float sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 id = i0 + vec2(i, j);
      // one hash per cell, the second pair stirred out of the first: nine cells a layer, two layers, every pixel
      vec2 a = hash22(id + 17.0 + seed);
      vec2 b = fract(a.yx * 37.13 + 0.31);
      // most gaps are small and sharp, a few large: the larger, the blurrier and a little dimmer. Too far for its
      // glow to reach, wobble and all: skipped before anything else is worked out
      float r = mix(0.28, 1.0, b.x * b.x) * rMax;
      vec2 c = id + 0.5 + 0.5 * (a - 0.5);
      if (length(q - c) > 1.8 * r + 0.07) continue;
      // its gap opens and closes as the leaves round it stir: a fleck fades in and out, each at a pace of its own
      float stir = 0.5 + 0.3 * sin(t * (0.5 + 0.6 * a.y) + 6.283 * b.y) + 0.2 * sin(t * (1.3 + 0.8 * b.y) + 6.283 * a.x);
      float on = smoothstep(1.0 - share - 0.1, 1.0 - share + 0.1, stir);
      if (on <= 0.0) continue;
      c += 0.06 * vec2(sin(t * (1.7 + a.x) + 6.283 * b.x), sin(t * (1.9 + b.y) + 6.283 * a.y));
      float d = length(q - c);
      // soft all the way in (user, 2 Dec: sharp discs read as spots, not light)
      float soft = mix(0.75, 1.0, b.x) * r;
      float disc = 1.0 - smoothstep(r - soft, r, d) + FLECK_GLOW * (1.0 - smoothstep(r, 1.8 * r, d));
      sum += on * disc * mix(1.0, 0.6, b.x) * mix(0.7, 1.0, b.y);
    }
  }
  return sum;
}

/**
 * The sun reaching p through the leaves: 0 in shade, about 1 inside a fleck (overlaps a little more), times how bright
 * the sun is. `squash`: how flat a fleck lies, 1 round; a disc of light on the floor, seen from the side, is a flat
 * ellipse (about 2), on bark it stands, drawn out along the slanting light (below 1). `open`: how much of the sky
 * there is above p (the canopy's column shade, 1 lit): more gaps let the sun through where it is light. Two layers:
 * the flecks, and a finer, dimmer dapple between them (on its own the bigger layer read as spots, not as light
 * through leaves).
 */
float fleckAt(vec2 p, float squash, float open) {
  // as bright as the sun is (cloud dims it); by night the climate's strength is the moon's, faint
  float bright = uSunStrength * uFlecks.z;
  if (bright <= 0.0) return 0.0;
  // the leaves' clock: the wind's, so a gust quickens everything without a jump. Sines, not noise: a fleck is looked
  // at by many pixels and its neighbours' too, and a sine is one instruction
  float t = uWindTime * FLECK_PACE;
  // the leaves sway: the pattern slides a few centimetres to and fro
  vec2 sway = vec2(sin(t * 0.53) + 0.6 * sin(t * 1.31 + 1.3), sin(t * 0.41 + 2.0) + 0.6 * sin(t * 1.07 + 4.1));
  // the grid leans with the light (right per unit down), so on bark a fleck draws out along it
  float lean = -uSunDir.x / max(uSunDir.y, 0.3);
  vec2 q = vec2(p.x + lean * p.y, p.y * squash) + sway * 7.0;
  q /= FLECK_CELL * uFlecks.x;
  float share = uFlecks.y * mix(0.45, 1.25, open);
  float sum = fleckLayer(q, t, share, 0.5, 0.0);
#ifndef FLECK_COARSE
  sum += FLECK_FINE.y * fleckLayer(q * FLECK_FINE.x, t * 1.3, share, 0.3, 40.0);
#endif
  return bright * (1.0 - exp(-1.5 * sum)) / (1.0 - exp(-1.5));
}

/** the sun's light as it comes through the leaves: white at noon, golden toward evening, the moon's cool by night (the
 * flecks, and the beams in the air: rays.frag) */
vec3 sunColour() {
  return mix(mix(FLECK_NOON, FLECK_EVENING, uSunWarmth), FLECK_MOON, uNight);
}

/** a surface of colour `albedo` (premultiplied, alpha a), `shown` as it is lit in the shade, lit by a fleck of
 * strength f: the sun's light added the way a screen blend adds it, so a fleck brightens the shade a lot, what is
 * light already a little, and never past white. Direct light: the canopy's shade doesn't dim it */
vec3 fleckLit(vec3 shown, vec3 albedo, float a, float f) {
  vec3 add = min((albedo * FLECK_GAIN + FLECK_SHEEN * a) * f * sunColour(), vec3(1.0));
  return shown + add * max(vec3(a) - shown, 0.0);
}
