// The mycelium, over the soil and the roots (after mycelium/01-hyphae, as 08 merged it): pale threads in a fine fuzz
// of finer ones (the cottony look of a mat dug up), a faint cold glow around them (foxfire: some fungi do glow),
// brighter where a tip has just grown, and now and then a bead of light running along a strand away from the trees,
// what the net carries. On a link between two trees the beads come in a warm train of sap, all the way from the
// feeding tree to the fed one (the link's arc runs so, hyphae.ts): what the wood wide web trades. Premultiplied: the
// thread covers the soil, lit as something in it (lit()); the glow is light of its own, added (alpha 0). Strands
// fade in under the moss and out deep down, where the soil goes dark.

#include "env.glsl"
#include "ribbon.glsl"

in vec2 vWorld;
in float vAcross;
in float vBirth;
in float vArc;
in float vAlong;
in vec2 vEnds;
in float vDepth;
in float vMoss;
in float vLink;
flat in float vWidth;
flat in float vSeed;
flat in float vHalf;
flat in float vLead;

uniform float uGrow;  // seconds the net has been growing: points born later aren't there yet
uniform float uTime;  // seconds, for the pulses
uniform float uPulse; // how bright the pulses are (0 with reduced motion)
uniform vec3 uThread; // the threads' colour
uniform vec3 uGlow;   // the glow's colour
uniform vec3 uSap;    // the links' beads' colour

out vec4 o;

/** the beads' period along a strand (view units) and speed (periods a second), and how much of a period one is long */
const float BEAD = 260.0;
const float RUN = 0.35;
const float BEAD_LONG = 0.14;
/** a link's beads: their period along it (view units), speed (periods a second), length (share of a period) */
const float SAP = 120.0;
const float FLOW = 0.75;
const float SAP_LONG = 0.32;

/** a bead `share` of a period long at the start of each period: a smooth swell, rising as softly as it falls */
float swell(float wave, float share) {
  return 0.5 - 0.5 * cos(6.2831853 * clamp(wave / share, 0.0, 1.0));
}

void main() {
  float px = pxOf(vWorld);
  // view units from the thread's middle, round past its ends (the caps reach on a half width): where a strand ends at
  // a join, its thread and its glow close round there instead of in a straight cut. Its derivative before any discard
  float over = max(vEnds.x - vAlong, 0.0) + max(vAlong - vEnds.y, 0.0);
  float d = length(vec2(over, vAcross));
  float pxd = fwidth(d);
  float age = uGrow - vBirth;
  if (age < 0.0) discard;
  // a thread thinner than a pixel still draws a pixel wide, only fainter
  float thread = ribbonCover(d, vWidth * 0.5, pxd);
  // fibrous: the thread's brightness wanders along it
  thread *= 0.65 + 0.35 * vnoise(vec2(vArc * 0.2, vSeed * 50.0));
  // the fuzz: streaks running along the thread, thinning out away from it
  float side = sign(vAcross);
  float fuzz = vnoise(vec2(vArc * 0.45 + side * 17.0, d * 0.9 + vSeed * 31.0));
  fuzz = smoothstep(0.55, 0.95, fuzz) * exp(-d / (1.2 + vWidth)) * 0.55;
  float halo = exp(-d * d / (vHalf * vHalf * 0.12));

  float fresh = exp(-age * 0.9);
  float tip = smoothstep(0.4, 0.0, age);
  // beads of light running outward, some strands at a time
  float run = vArc / BEAD - uTime * RUN + vSeed * 13.0;
  float wave = fract(run);
  float pulse = uPulse * swell(wave, BEAD_LONG);
  pulse *= step(0.6, hash12(vec2(floor(run), vSeed * 77.0))) * (1.0 - vLink);
  // the sap: gated by the link's own arc only, so a bead crosses where its two cords met
  float flow = vArc / SAP - uTime * FLOW;
  float bead = fract(flow);
  float sap = uPulse * vLink * swell(bead, SAP_LONG);
  sap *= 0.35 + 0.65 * step(0.3, hash12(vec2(floor(flow), 5.0)));

  // out of the moss above, into the dark deep down (dim, never gone: the loose strands below the net stay in sight);
  // in from the strand's start where it fades in at all (softly where it leaves a root; a fork is joined, none)
  float fade = smoothstep(vMoss - 20.0, vMoss + 50.0, vDepth) * mix(1.0, 0.55, smoothstep(300.0, 850.0, vDepth));
  if (vLead > 0.0) fade *= smoothstep(0.0, vLead, vAlong);
  float a = clamp(thread + fuzz, 0.0, 1.0) * fade * 0.85;
  Surface s = surface(vec4(uThread * a, a), SOIL, vWorld, vDepth, px);
  vec3 rgb = lit(s);
  vec3 glow = uGlow * fade * (halo * (0.1 + 0.7 * fresh + 1.1 * pulse) + thread * (1.4 * tip + 0.9 * pulse));
  // and a pale haze of threads too fine to see one by one, around the thicker cords
  glow += uThread * fade * halo * 0.05 * min(vWidth, 2.0);
  // a link glows a little warmer all along, its beads bright
  glow += uSap * fade * (halo * (0.12 * vLink + 1.3 * sap) + thread * 1.6 * sap);
  o = vec4(rgb + glow, a);
}
