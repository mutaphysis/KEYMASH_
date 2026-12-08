// Ground fog, one veil of it at a depth (layers/fog.ts draws three: in front of the hill, between the trees further
// back and those in front, and over the front moss), as thick as the climate's fog (the weather's, or the morning's
// mist). It lies on the floor and pours into its hollows: its depth is measured from the floor smoothed over a few
// metres, so in a hollow the floor is under that level and the mist stands thick, over a mound thin. Its banks are
// fog.glsl's. Lit by the light that comes through the canopy (the shade map's floor layer: bright in the gaps, dim
// under the crowns) as strong as the sun is (the moon's by night), brighter on the side toward it (uSunDir), glowing
// where it looks into it (the sky's glow, sky.glsl).

#include "sky.glsl"
#include "fog.glsl"
#include "groundat.glsl"
#include "shademap.glsl"

in vec2 vScreen;
in vec2 vWorld;

uniform vec4 uVeil;   // this veil: its opacity where thickest, its banks' height, its noise's scale, its seed
uniform float uSpeed; // how fast the breeze carries it against the forest's (uWindDrift): nearer, faster
uniform float uClip;  // it shows down to this far under the floor's curve (it lies on the moss, never over the cut
                      // soil; the far veil is hidden by the floor anyway)
uniform float uHide;  // 1: behind the front moss (the middle veil): it shows only between the floor strip's tufts

out vec4 o;

/** a step toward the light in the body's noise, per unit of uSunDir: at the afternoon's sun exactly the look it was
 * tuned to, up and to the left, (-0.085, 0.33) */
const vec2 FACE = vec2(0.26, 0.35);

/** the floor under x smoothed over a few metres: the level fog settles to */
float level(float x) {
  float s = 0.0;
  for (int i = -3; i <= 3; i++) s += floorAt(x + float(i) * 110.0) * (4.0 - abs(float(i)));
  return s / 16.0;
}

void main() {
  float H = uVeil.y;
  float floorY = floorAt(vWorld.x);
  // where it can't show, before any noise: under the floor's curve, and for the middle veil behind the moss's tufts
  // (above the strip's top it is clear: no need to ask, and the top rows' blurred seams would draw hairlines there)
  float a = uVeil.x * smoothstep(floorY - uClip, floorY - uClip * 0.3, vWorld.y);
  if (uHide > 0.0 && vWorld.y < floorY + uLift) {
    float v;
    a *= 1.0 - groundAt(vWorld, v).a * smoothstep(floorY + uLift, floorY + uLift - 16.0, vWorld.y);
  }
  if (a < 0.004) discard;

  float h = vWorld.y - max(level(vWorld.x), floorY - H * 0.6);
  Bank b = fogBank(vWorld, h, H, uVeil.z, uVeil.w, uWindDrift * uSpeed, true);
  a *= b.a;
  if (a < 0.004) discard;

  // light: what the canopy lets through, as much as the sun gives, more on the side toward it (a second look at the
  // body a step toward the light, through the same warp: where the mist is thinner there, this side faces it), tops
  // brighter than the depths of a bank
  float sun = floorShadeAt(vWorld).r * uSunStrength;
  float face = clamp(0.5 + 2.2 * (b.n - fbm(b.q + uSunDir * FACE + 1.6 * b.warp)), 0.0, 1.0);
  float lit = sun * mix(0.5, 1.0, face) * mix(0.7, 1.0, smoothstep(-H * 0.3, b.top, h));
  // fog is lighter than the air behind it, glowing: its shade only a little dimmer and cooler, its lit side warm
  vec3 light = uLight * mix(vec3(1.0), uMoon, uNight);
  vec3 air = airAt(vWorld.y);
  vec3 shade = mix(air, vec3(0.55, 0.6, 0.66), 0.35) * 0.88;
  vec3 bright = mix(air, light, 0.55) * 1.22;
  vec3 c = mix(shade, bright, lit);
  // looking toward the light, thin fog glows (light scattered forward): the sky's glow, a little tighter
  c += light * 0.28 * pow(glowAt(vScreen), 1.375) * sun;
  o = vec4(c * a, a);
}
