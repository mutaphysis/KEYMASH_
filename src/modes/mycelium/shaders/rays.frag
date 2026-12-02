// Sun shafts (mycelium/03-godrays): the air lit where the sun slants through the canopy, and a little dimmer where the
// crowns keep it off, so the beams stand out against what lies behind. Where the sun gets through and how much canopy
// hangs above come from the shade map's two SHADE_RAYS tiles (crown.glsl crownBeams, at two leans either side of the
// sun's, blended by where it lies between them; 03 looped over every piece at every pixel, 0.9–1.8 ms). Sharper than the column shade, which lights
// surfaces and leans half as far: these are the beams themselves, streaked by the leaves' flicker, dust drifting in
// them. Premultiplied: light added, the shaded air darkening what shows through it. One sun (env.glsl): as bright as
// the climate's (none under thick cloud; by night a few faint, cool moon shafts), its colour from a white noon to a
// golden evening (fleck.glsl sunColour), leaning with uSunDir; the leaves stir and the dust drifts on the wind's clock
// (still with reduced motion). Drawn at air.back (layers/rays.ts): every leaf and trunk in front hides it.

#include "noise.glsl"
#include "env.glsl"
#include "shademap.glsl"
#include "floorat.glsl"
#include "camera.glsl"

in vec2 vWorld;

// the shade map's two sun shafts tiles, baked at two leans either side of the sun's, and how far between the two the
// sun's lean lies (slice.ts: blended, so the shafts move on with the sun instead of jumping at each bake)
uniform vec3 uRays;
uniform float uRayLight; // their share of the light: fainter from dusk on, in rain and snow (layers/rays.ts rayLight)

out vec4 o;

const float RAY_DIM = 0.3;     // how much the air in the crowns' shade darkens what lies behind it
const float RAY_POOL = 0.16;   // how bright a beam leaves the moss where it lands
const float RAY_BEAM = 0.55;   // how bright the beams themselves are against the sun
const float RAY_MOON = 3.0;    // by night the beams this much brighter against the moon's strength: the eye has
                               // adapted to the dark air, a moon shaft stands out of it
const float RAY_DUST = 9.0;    // the dust's grid in the world (view units): about one mote in six cells
const float RAY_MOTE = 0.9;    // a mote's radius (view units: 2–3 mm)
const float RAY_HOLE = 220.0;  // the leaf holes' beams are about this far apart along the light (view units)
// FAR: how deep the far beams stand (the forest 1, the far rows 2 … 6): a pan moves them a third as far as the forest.
// Fixed, not coming closer on a journey (uForward): the next slice takes over mid-flight, the beams must not jump there
const float RAY_FAR = 3.0;
const float RAY_FAR_GAP = 900.0;  // FAR: the beams about this far apart along the light, at their depth (view units)
const float RAY_FAR_LIGHT = 0.3;  // FAR: how bright, against the sun

#ifdef FAR
// The far beams: the far woods' air lit, a few wide beams along the light, slowly opening and closing, brightest high
// up, fading toward the far floors. No canopy is known that far off. Added over the far rows (the air between them and
// us is what shines): drawn behind them, the trunks' tops, fading into the sky as it was before the beams, showed as
// cut blocks against the lit air (user, 2 Dec). Part of the slice's background (layers/rays.ts), so they shine on
// through a journey.
void main() {
  float bright = uSunStrength * mix(1.0, RAY_MOON, uNight);
  if (bright <= 0.0) {
    o = vec4(0.0);
    return;
  }
  // where p lies at the beams' depth: the camera's centre stays, the rest spreads out RAY_FAR times
  vec2 q = uCam.xy + (vWorld - uCam.xy) * RAY_FAR;
  float slant = -uSunDir.x / max(uSunDir.y, 0.2);
  float t = uWindTime;
  float u = q.x + slant * q.y;
  float beam = smoothstep(0.5, 0.8, vnoise(vec2(u / RAY_FAR_GAP, t * 0.006)));
  beam *= (0.7 + 0.4 * fbm(vec2(u / 160.0, t * 0.015)));
  beam *= smoothstep(-100.0, 900.0, q.y);
  o = vec4(sunColour() * bright * RAY_FAR_LIGHT * beam, 0.0) * uRayLight;
}
#else
void main() {
  vec2 p = vWorld;
  // taken before anything returns: a derivative needs every pixel of a quad
  float px = abs(dFdx(p.x));
  // only air shows a beam: none in the ground (most of the view at rest, so it leaves at once), fading out over the
  // floor where the light lands, in a warm pool on the moss; none without a sun
  float rise = p.y - floorAt(p.x);
  if (rise < -70.0 || uSunStrength <= 0.0) {
    o = vec4(0.0);
    return;
  }
  // the beams lean with the sun: right per unit down
  float slant = -uSunDir.x / max(uSunDir.y, 0.2);
  // open: no piece between p and the sun; under: some piece above p, so a beam has edges to be seen by
  vec2 beams = mix(shadeAt(p, uRays.x), shadeAt(p, uRays.y), uRays.z);
  float open = beams.r;
  float under = beams.g;
  if (under <= 0.0) {
    o = vec4(0.0);
    return;
  }
  float pool = under * smoothstep(-70.0, -10.0, rise) * (1.0 - smoothstep(40.0, 130.0, rise));
  under *= smoothstep(-10.0, 140.0, rise);

  // along a beam x + slant * y stays the same. The canopy is mostly closed: under it the sun comes through holes in
  // the leaves, a few wide, soft beams (RAY_HOLE apart; fewer and wider than 03's, which made a busy view up close:
  // user, 2 Dec), opening and closing slowly as the leaves stir; in its gaps, all of it
  float t = uWindTime;
  float u = p.x + slant * p.y;
  float holes = smoothstep(0.5, 0.78, vnoise(vec2(u / RAY_HOLE, t * 0.015)));
  float sun = max(open, holes);
  float lit = sun * under;
  float streak = 0.7 + 0.4 * fbm(vec2(u / 45.0, t * 0.03));
  streak *= 0.5 + 0.7 * fbm(vec2(u / 160.0 - t * 0.02, p.y / 400.0));
  // brightest just under the canopy, the haze swallowing it further down
  float beam = lit * streak * mix(0.5, 1.0, smoothstep(0.0, 1000.0, p.y));

  // dust: a mote in some cells of a slowly drifting grid in the world (RAY_DUST units: zooming in comes closer to the
  // same motes, as to the forest; a grid in pixels reshuffled them), twinkling as it turns, seen only in the light.
  // Never thinner than a pixel: a smaller one fades instead, so they don't crawl as the camera moves
  vec2 q = p / RAY_DUST + vec2(t * 0.15, -t * 0.22);
  q.x += 0.6 * sin(q.y * 0.21 + t * 0.4);
  vec2 cell = floor(q);
  float r = hash12(cell);
  vec2 at = vec2(hash12(cell + 17.3), hash12(cell + 41.9)) * 0.7 + 0.15;
  float mote = RAY_MOTE * (0.6 + 0.8 * hash12(cell + 7.7));
  float rp = max(mote, px * 0.8);
  float speck = smoothstep(rp, 0.0, length(fract(q) - at) * RAY_DUST) * step(0.82, r) * (mote / rp) * (mote / rp);
  speck *= 0.5 + 0.5 * sin(t * (1.0 + 3.0 * r) + r * 40.0);
  float dust = speck * lit * 0.9;

  float bright = uSunStrength * mix(1.0, RAY_MOON, uNight);
  vec3 light = sunColour() * bright * (beam * RAY_BEAM + dust + RAY_POOL * sun * pool * streak);
  o = vec4(light, RAY_DIM * bright * (1.0 - open) * under) * uRayLight;
}
#endif
