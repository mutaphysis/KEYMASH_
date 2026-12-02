// The snow lying on the forest floor, and (HILL) on the mossy hill behind it (mycelium/17-snow; layers/snow.ts), as
// deep as the climate's pack.
// On the floor the trench cuts through the pack like through the soil: its cut face shows the snowfalls as layers
// lying along the floor, each with a thin glazed crust at its bottom, bluer the deeper (light scattered far into
// snow comes out blue), coarse grey depth hoar at the bottom, a crisp bright skin on top, and crystals glinting.
// The moss's tips poke up through its bottom in a height blend (their bright tops win), frosted. The pack drifts:
// deeper in the floor's hollows, scoured thin on mounds, rippled.
// On the hill the snow isn't cut: seen from the side it covers the cushions whole (user, 30 Nov: the background
// fully snowed), from their tops down past where the floor hides them; only a light pack leaves ragged holes on the
// flanks where the moss shows through.
// Lit by lit() (the moon by night) and in the canopy's shade, softened: snow throws light back into the shade.

#include "blend.glsl"
#include "groundat.glsl"
#include "shademap.glsl"
#include "air.glsl"

in vec2 vWorld;
in float vFloor;

uniform float uDepth; // how deep the pack lies on average (view units; it grows while it snows with uPack, env.glsl)
uniform vec2 uDrift;  // where the noise is read
uniform float uTime;  // the glints' twinkle (0 with reduced motion)
uniform float uLook;  // the camera's x: the glints move with it, as glints do

out vec4 o;

const vec3 FRESH = vec3(0.95, 0.965, 0.99); // fresh snow in daylight
const vec3 BLUE = vec3(0.6, 0.73, 0.92);   // the blue light deep in the pack
const vec3 HOARY = vec3(0.72, 0.75, 0.8);   // depth hoar at the bottom: coarse, greyer
const float STRATUM = 9.0;                 // a snowfall's layer is about this thick (view units, 2–3 cm)
const float HILL_SHADE = 0.92;             // the hill is a little darker than the floor in front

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

/** a crystal catching the light now and then, at a jittered point of a small grid; turning away as the eye moves */
float glint(float down) {
  vec2 cell = floor(vWorld / 2.5);
  vec2 h = hash22(cell + 31.0);
  float d = length(fract(vWorld / 2.5) - 0.25 - 0.5 * h);
  float on = step(0.975, hash12(cell + 7.0));
  float turn = 0.5 + 0.5 * sin(uTime * (1.5 + 2.0 * h.x) + h.y * 40.0 + uLook * (0.05 + 0.1 * h.x));
  return on * pow(turn, 10.0) * (1.0 - smoothstep(0.1, 0.4, d)) * (1.0 - smoothstep(0.0, 30.0, down));
}

void main() {
  float px = pxOf(vWorld);
  float rel = vWorld.y - vFloor;
  float top = packTop(vWorld.x);
  float aa = max(fwidth(rel), 0.5);
  float inside = 1.0 - smoothstep(top - aa, top + aa, rel);
  float down = top - rel;
  float shade = shadeAt(vWorld, 0.0).r;
#ifdef HILL
  // the lower edge wanders and creeps down the flanks as the pack settles, past the floor (which hides it) by half a
  // pack; a light pack leaves holes on the flanks where the moss shows through, a deeper one none
  float edge = -(40.0 + 800.0 * uPack) + (fbm(vWorld / vec2(24.0, 11.0) + uDrift + 3.0) - 0.5) * 50.0;
  float closed = smoothstep(0.2, 0.5, uPack);
  float holes = smoothstep(0.36, 0.42, fbm(vWorld / vec2(16.0, 7.0) + uDrift + 9.0) + 0.15 * uPack + closed - down / 220.0);
  float a = inside * smoothstep(edge - 3.0, edge + 3.0, rel) * holes;
  // the tops catch the sky, the flanks less, a little blue in the folds
  vec3 c = FRESH * mix(1.0, 0.88, smoothstep(0.0, 140.0, down));
  c = mix(c, BLUE, 0.15 * smoothstep(20.0, 120.0, down));
  c *= 0.95 + 0.07 * vnoise(vWorld * 0.7 + uDrift);
  c += glint(down) * 0.4;
  c *= HILL_SHADE;
  float light = mix(shade, 1.0, 0.75);
  // sunflecks on the tops, lying flat; the flanks below the pack's top less
  float fleck = 1.0 - smoothstep(20.0, 140.0, down);
  float squash = 2.2;
  float haze = 0.2; // it stands back: a little of the air between
#else
  // the moss's tips poke up through the bottom of the pack, the bright ones first, rimed where they do
  float v;
  vec4 g = groundAt(vWorld, v);
  float t = smoothstep(-15.0 - 45.0 * uPack, 8.0, rel);
  float k = heightMix(stripHeight(g), 0.46 + 0.14 * vnoise(vWorld / 3.0), t, 0.1);
  // and where the moss wins, its bright tips stay rimed
  float a = inside * max(k, t * g.a * (0.2 + 0.55 * smoothstep(0.5, 0.75, stripHeight(g))));
  // the cut face: bluer the deeper
  vec3 c = mix(FRESH, BLUE, 0.55 * smoothstep(0.0, 80.0, down));
  // the snowfalls as layers along the floor, each a little different white, a glazed crust at the bottom of some
  float sv = rel + (fbm(vec2(vWorld.x / 110.0, 2.0) + uDrift) - 0.5) * 8.0 + (vnoise(vWorld / vec2(14.0, 3.0)) - 0.5) * 1.5;
  float li = floor(sv / STRATUM);
  float lf = fract(sv / STRATUM);
  float crust = smoothstep(0.35, 0.9, hash12(vec2(li, 3.3 + uDrift.x)));
  c *= 1.0 + 0.14 * (hash12(vec2(li, 9.1 + uDrift.y)) - 0.5);
  c = mix(c, c * vec3(0.74, 0.84, 1.0), 0.8 * crust * (1.0 - smoothstep(0.0, 0.18, lf)));
  c *= 1.0 + 0.08 * crust * smoothstep(0.16, 0.22, lf) * (1.0 - smoothstep(0.22, 0.36, lf));
  // grain, finer than a pixel up close
  c *= 0.95 + 0.1 * vnoise(vWorld * 1.1 + uDrift);
  // depth hoar on the moss: coarse cups, sugary and grey
  float hoar = 1.0 - smoothstep(-8.0, 12.0, rel);
  c = mix(c, HOARY * (0.8 + 0.4 * vnoise(vWorld / 1.4)), 0.55 * hoar);
  // the crisp skin on top
  c *= 1.0 + 0.1 * (1.0 - smoothstep(0.0, 4.0, down));
  c = mix(FRESH * 0.92, c, k);
  c += glint(down) * 0.6;
  float light = mix(shade, 1.0, 0.35);
  // sunflecks on the crisp top, lying flat; none on the cut face
  float fleck = 1.0 - smoothstep(2.0, 12.0, down);
  float squash = 1.9;
  float haze = 0.0;
#endif
  // a pack melting away goes thin, then fades out over its last bit (the hill's band and the rimed tips keep a
  // depth of their own: without this they stayed a white line)
  a *= smoothstep(0.0, 0.15, uPack);
  Surface s = surface(vec4(c * a, a), SOIL, vWorld, -rel, px);
  s.light = light;
  s.fleck = fleck;
  s.squash = squash;
  o = vec4(mix(lit(s), airAt(vWorld.y) * a, haze), a);
}
