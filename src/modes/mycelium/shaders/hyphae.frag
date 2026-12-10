// The mycelium, over the soil and the roots: pale threads in a fine fuzz
// of finer ones (the cottony look of a mat dug up), a faint cold glow around them (foxfire: some fungi do glow),
// brighter where a tip has just grown, and now and then a bead of light running along a strand away from the trees,
// what the net carries. On a link between two trees the beads come in a warm train of sap, all the way from the
// feeding tree to the fed one (the link's arc runs so, hyphae.ts): what the wood wide web trades. Both run at the
// music's pace and swell with the piano's notes (sound/): a bead no note touches stays on its thread. Premultiplied: the
// thread covers the soil, lit as something in it (lit()); the glow is light of its own, added (alpha 0). Strands
// fade in under the moss and out deep down, where the soil goes dark. Where the net comes up and fruits (hyphae.ts:
// a cord swelling up to just under the moss, fine threads climbing off its top), light builds up along the cord in
// the seconds before its mushroom comes up, beads running up it ever faster and brighter, a flash as the mushroom
// breaks the moss, then a quiet flow into it; the cord and its knot stay in sight right up under the moss. By night
// the foxfire is what shows: the thread dims under the moon (lit()), its glow grows and spills
// softly onto the soil around.
// Two passes over the same ribbons (layers/hyphae.ts): the threads, covering what lies behind them, then with GLOW
// their light, added over every thread: in one pass a strand drawn later covered the glow of a cord it crosses, and by
// night its dim thread showed as a dark streak across the light.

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
flat in float vRise;

uniform float uGrow;  // seconds the net has grown: points born later aren't there yet (pushed on by the piano's notes)
uniform float uAge;   // seconds of the slice's life (its clock: the mushrooms come up on it)
uniform float uPulse; // how bright the pulses are (0 with reduced motion)
uniform float uBeat;  // the piano's notes as heard (0 … about 1.5, layer.ts PianoLight): the beads swell with them
uniform vec3 uBands;  // the same per band: bass, middle, high (the thick cords, the middling strands, the fine threads)
uniform float uRun;   // periods the beads have run (at the music's pace, one a bar: layer.ts PianoLight)
uniform vec3 uThread; // the threads' colour
uniform vec3 uGlow;   // the glow's colour
uniform float uFruit[HYPHA_RISES]; // per place the net comes up: the second its mushroom starts to come up (-1: none)
uniform vec3 uSap;    // the links' beads' colour

out vec4 o;

/** the beads' period along a strand (view units; their pace: uRun), and how much of a period one is long */
const float BEAD = 260.0;
const float BEAD_LONG = 0.14;
/** with the piano's beat at 1: how much brighter, longer and wider (its halo) a bead gets */
const float BEAT_BRIGHT = 1.4;
const float BEAT_LONG = 0.6;
const float BEAT_WIDE = 0.8;
/** how much of a bead's swell is its own band's (by its strand's width), the rest everyone's; and the widths where the
 * bands part (view units: half the strands are under 0.6, a tenth over 1, the cords and the links) */
const float OWN_BAND = 0.7;
const vec2 FINE = vec2(0.55, 0.75);
const vec2 THICK_CORD = vec2(0.85, 1.2);
/** a link's beads: their period along it (view units), speed (periods a second), length (share of a period) */
const float SAP = 120.0;
/** a link's sap: its periods per period of the strands' beads (uRun) */
const float FLOW = 2.0;
const float SAP_LONG = 0.32;
/** the build-up up a cord to its mushroom: how many seconds ahead it starts, its beads' period along the cord (view
 * units), their speed (periods a second), how many periods they rush on as it nears, their length (share of a
 * period), and how bright the flow stays once the mushroom is up */
const float BUILD = 3.5;
const float CLIMB = 90.0;
const float CLIMB_RUN = 0.6;
const float CLIMB_RUSH = 4.0;
const float CLIMB_LONG = 0.3;
const float FEED = 0.4;
/** a rise that doesn't fruit: nothing of it within BARREN_TOP view units under the moss (its knot reaches about 75
 * down: hyphae.ts KNOT_FROM under the cord's top), fading in over the next BARREN_FADE (most of the cord's swell) */
const float BARREN_TOP = 80.0;
const float BARREN_FADE = 120.0;
/** how fast a fresh strand's glow dies down and a mushroom's flash fades (per second), and how many seconds a growing
 * tip stays bright */
const float FRESH_DECAY = 0.9;
const float FLASH_DECAY = 2.5;
const float TIP = 0.4;
/** a tip's glow between the piano's notes, and what a note (its band's, by the strand's width) adds */
const float TIP_REST = 0.5;
const float TIP_BEAT = 1.2;
/** the widths over which a strand turns into a cord (a bundle of threads: a rhizomorph); how far apart its fibres lie
 * (view units across, and how long they run along it), how much its edge wanders in and out (share of its half width),
 * and how far past its end its longest fibres reach (half widths) */
const vec2 CORD_FROM = vec2(1.6, 3.2);
const vec2 FIBRE = vec2(0.8, 20.0);
const float CORD_WANDER = 0.22;
const float FRAY = 1.6;
/** by night: how much brighter the glow gets, and how much of it spills onto the soil around the strand */
const float NIGHT_GLOW = 0.44;
const float NIGHT_SPILL = 0.108;

/** a bead `share` of a period long at the start of each period: a smooth swell, rising as softly as it falls */
float swell(float wave, float share) {
  return 0.5 - 0.5 * cos(6.2831853 * clamp(wave / share, 0.0, 1.0));
}

void main() {
  float px = pxOf(vWorld);
  // view units from the thread's middle, round past its ends (the caps reach on a half width): where a strand ends at
  // a join, its thread and its glow close round there instead of in a straight cut. Its derivative before any discard
  float over = max(vEnds.x - vAlong, 0.0) + max(vAlong - vEnds.y, 0.0);
  // and round past the tip still growing: how far a point not grown yet lies beyond it along the strand. Birth and
  // path length are both linear across a ribbon's quad (a pair of vertices shares them), so the seconds per view unit
  // are the ratio of their slopes, whichever way the strand grows; where birth doesn't change (a cap), nothing is
  // past the tip there. So the tip is a round nub, its glow too, not a straight cut across
  float age = uGrow - vBirth;
  vec2 gb = vec2(dFdx(vBirth), dFdy(vBirth));
  vec2 ga = vec2(dFdx(vAlong), dFdy(vAlong));
  float rate = length(gb) / max(length(ga), 1e-6);
  float ahead = age < 0.0 ? (rate > 1e-6 ? -age / rate : vHalf) : 0.0;
  float d = length(vec2(over + ahead, vAcross));
  float pxd = fwidth(d);
  if (age < 0.0 && d >= vHalf) discard;
  age = max(age, 0.0);
  // a thread thinner than a pixel still draws a pixel wide, only fainter
  float thread = ribbonCover(d, vWidth * 0.5, pxd);
  // fibrous: the thread's brightness wanders along it
  thread *= 0.65 + 0.35 * vnoise(vec2(vArc * 0.2, vSeed * 50.0));
  // a thick strand is a cord, a bundle of threads, not a tube: fibres run along it, it thins and lets the soil through
  // toward its edges (round, not flat), its edge wanders in and out as the bundle bulges and thins, and at its end the
  // fibres fray out, each ending on its own, instead of a round cap. Fine threads stay as they were
  float cord = smoothstep(CORD_FROM.x, CORD_FROM.y, vWidth);
  // its fibres' pattern inside it (1 elsewhere): its light comes from them too
  float weave = 1.0;
  if (cord > 0.0) {
    float r = vWidth * 0.5;
    float fibres = 0.55 * vnoise(vec2(vArc / FIBRE.y, vAcross / FIBRE.x + vSeed * 37.0)) +
      0.45 * vnoise(vec2(vArc / (0.45 * FIBRE.y), vAcross / (0.45 * FIBRE.x) + vSeed * 11.0));
    float edge = r * (1.0 - CORD_WANDER * vnoise(vec2(vArc / 11.0, sign(vAcross) * 7.0 + vSeed * 19.0)));
    // past the end: a fibre strong here reaches up to FRAY half widths on, a weak one stops short
    float reach = over / mix(0.25, FRAY, smoothstep(0.3, 0.75, fibres));
    float dc = length(vec2(reach + ahead, vAcross * r / edge));
    float u = min(abs(vAcross) / edge, 1.0);
    float body = (0.3 + 0.7 * sqrt(1.0 - u * u)) * (0.2 + 0.9 * smoothstep(0.3, 0.7, fibres));
    // where it frays, only its fibres
    body *= mix(1.0, smoothstep(0.4, 0.7, fibres), smoothstep(0.0, 0.5 * r, over));
    thread = mix(thread, ribbonCover(dc, r, pxd) * body, cord);
    weave = mix(1.0, 0.25 + body, cord * (1.0 - smoothstep(edge, edge + 1.5, dc)));
  }
  // the fuzz: streaks running along the thread, thinning out away from it
  float side = sign(vAcross);
  float fuzz = vnoise(vec2(vArc * 0.45 + side * 17.0, d * 0.9 + vSeed * 31.0));
  fuzz = smoothstep(0.55, 0.95, fuzz) * exp(-d / (1.2 + vWidth)) * 0.55;
  float halo = exp(-d * d / (vHalf * vHalf * 0.12)) * weave;

  float fresh = exp(-age * FRESH_DECAY);
  float tip = smoothstep(TIP, 0.0, age);
  // beads of light running outward, some strands at a time
  float run = vArc / BEAD - uRun + vSeed * 13.0;
  float wave = fract(run);
  // the piano's notes: the beads swell with them, brighter and longer; most with notes of their own band, the bass on
  // the thick cords, the tune on the fine threads
  float low = smoothstep(THICK_CORD.x, THICK_CORD.y, vWidth);
  float high = 1.0 - smoothstep(FINE.x, FINE.y, vWidth);
  float beat = mix(uBeat, dot(vec3(low, max(0.0, 1.0 - low - high), high), uBands), OWN_BAND);
  float pulse = uPulse * swell(wave, BEAD_LONG * (1.0 + BEAT_LONG * beat)) * (1.0 + BEAT_BRIGHT * beat);
  pulse *= step(0.6, hash12(vec2(floor(run), vSeed * 77.0))) * (1.0 - vLink);
  // the sap: gated by the link's own arc only, so a bead crosses where its two cords met
  float flow = vArc / SAP - uRun * FLOW;
  float bead = fract(flow);
  float sap = uPulse * vLink * swell(bead, SAP_LONG * (1.0 + BEAT_LONG * beat)) * (1.0 + BEAT_BRIGHT * beat);
  sap *= 0.35 + 0.65 * step(0.3, hash12(vec2(floor(flow), 5.0)));
  // up a cord to where it fruits: from BUILD seconds before its mushroom comes up, beads run up it and out into its
  // knot, faster and brighter as the moment nears (the rush is eased in, so they never jump back); a flash as it
  // comes up; then a slow, quiet flow into it
  float rise = 0.0;
  int ri = min(int(vRise + 0.5), HYPHA_RISES) - 1;
  float fruit = ri >= 0 ? uFruit[ri] : -1.0;
  if (fruit >= 0.0) {
    float u = uAge - fruit;
    float k = smoothstep(-BUILD, 0.0, u);
    float beads = swell(fract(vArc / CLIMB - (CLIMB_RUN * uAge + CLIMB_RUSH * k * k)), CLIMB_LONG);
    float flash = u >= 0.0 ? exp(-u * FLASH_DECAY) : 0.0;
    rise = uPulse * (beads * (u < 0.0 ? 1.6 * k : FEED) + 1.4 * flash);
  }

  // out of the moss above, into the dark deep down (dim, never gone: the loose strands below the net stay in sight);
  // in from the strand's start where it fades in at all (softly where it leaves a root; a fork is joined, none)
  // a cord and its knot right up under the moss: they are where the net comes up. Only where a mushroom does come up:
  // a rise that doesn't fruit (the season, a trunk's foot in the way) fades out well under the moss, its knot and the
  // cord's swollen top with it, so nothing stands there as if one were coming (the knot would read as a bud that
  // never opens)
  float fade = (fruit >= 0.0 ? smoothstep(vMoss - 25.0, vMoss + 5.0, vDepth) : smoothstep(vMoss - 20.0, vMoss + 50.0, vDepth)) *
    mix(1.0, 0.55, smoothstep(300.0, 850.0, vDepth));
  if (ri >= 0 && fruit < 0.0) fade *= smoothstep(vMoss + BARREN_TOP, vMoss + BARREN_TOP + BARREN_FADE, vDepth);
  if (vLead > 0.0) fade *= smoothstep(0.0, vLead, vAlong);
#ifndef GLOW
  float a = clamp(thread + fuzz, 0.0, 1.0) * fade * 0.85;
  Surface s = surface(vec4(uThread * a, a), SOIL, vWorld, vDepth, px);
  o = vec4(lit(s), a);
#else
  // a bead's halo comes with a note, wider the stronger (within the glow's pad: hyphae.ts GLOW); without one the
  // bead is its thread's width
  float beadHalo = min(beat, 1.0) * exp(-d * d / (vHalf * vHalf * 0.12 * (1.0 + BEAT_WIDE * beat)));
  vec3 glow = uGlow * fade * (halo * (0.1 + 0.7 * fresh) + 1.1 * pulse * beadHalo + thread * (1.4 * tip * (TIP_REST + TIP_BEAT * beat) + 0.9 * pulse));
  // and a pale haze of threads too fine to see one by one, around the thicker cords
  glow += uThread * fade * halo * 0.05 * min(vWidth, 2.0);
  // a link glows a little warmer all along, its beads bright
  glow += uSap * fade * (halo * 0.12 * vLink + 1.3 * sap * beadHalo + thread * 1.6 * sap);
  // the build-up toward a mushroom, in the glow's own colour
  glow += uGlow * fade * rise * (1.2 * halo + 1.1 * thread);
#ifdef WEATHER
  // only the weather's variant: a calm frame's sum stays what it was to the bit (env.glsl, lit()). The spill reaches
  // softly over the ribbon's whole width (no wider: a wider ribbon folds over itself in the net's tight bends); where
  // strands cross or run close it adds up
  if (uNight > 0.0) {
    float spill = 1.0 - clamp(d / vHalf, 0.0, 1.0);
    glow = glow * (1.0 + NIGHT_GLOW * uNight) + uGlow * fade * uNight * NIGHT_SPILL * spill * spill;
  }
#endif
  o = vec4(glow, 0.0);
#endif
}
