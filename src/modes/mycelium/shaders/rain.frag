// Rain in the air (layers/rain.ts), as hard as the climate's rain, full screen at three depths.
// FAR, right after the sky, behind everything: fine, faint streaks, thinner, slower and hazier as if far off, showing
// only between the far trunks and over the hill. The rest by uPart:
//   0 at air.back, behind every trunk and every leaf: streaks falling into the moss (hidden by its tufts), sparser
//     under the crowns that shelter the floor; heavier drops dripping from the crowns (the leaves hide where they
//     start); the rain's grey veil drifting through in gusts
//   1 at air.front, in front of everything: the streaks nearest the eye, fewer and longer, falling into the front
//     moss, and tiny crowns of spray where drops land on its tufts
//   2 the journey's (render.ts, while no forest stands whole): both kinds of streaks and the veil, on no floor
// The streaks are motion-blurred drops as a camera sees them, along the wind's slant: lighter than what lies behind
// them (they carry the sky's light, so by night they are dim), all but gone against the bright sky.

#include "air.glsl"
#ifndef FAR
#include "shademap.glsl"
#include "groundat.glsl"
#endif

in vec2 vScreen;
in vec2 vWorld;

uniform float uRain;        // how hard it rains now: 0 … 1
uniform float uSlant;       // the wind's slant: view units right per unit down
uniform float uRainTime;    // the drops' seconds, wrapped (layers/rain.ts RAIN_WRAP; 0 with reduced motion: still)
uniform float uCurtainTime; // the curtains' seconds, whole: their noise would jump at a wrap (0 with reduced motion)
uniform float uMoving;      // 0 with reduced motion: no drips, no splashes
#ifndef FAR
uniform int uPart;
#endif

out vec4 o;

#ifndef FAR
/** how far down the moss (0 its strip's top, 1 where it ends) the rain still shows, fading from x to y */
const vec2 INTO = vec2(0.08, 0.35);
#endif

/** the light a drop carries: the sky's, a little brighter than the air at the floor */
vec3 dropLight() {
  return uSkyLow * 1.3 + 0.03;
}

/** how dense the rain is here and now: curtains a few metres across, carried by the breeze, the gusts */
float curtain(vec2 p) {
  float x = p.x + uSlant * p.y - uWindDrift;
  return clamp(0.35 + 1.1 * fbm(vec2(x / 900.0, uCurtainTime * 0.04 + 3.0)), 0.0, 1.3);
}

/**
 * One layer of streaks: per column of width cw a drop every ch (its own offset), moving down at `speed` and along
 * the slant; each `len` long (± a third), `width` wide (never thinner than a pixel: a thinner one fades), there in
 * `density` of the cells. 0 … 1.
 */
float streaks(vec2 p, float px, float cw, float ch, float speed, float len, float width, float density, float seed) {
  vec2 q = vec2(p.x + uSlant * p.y, p.y + speed * uRainTime);
  float col = floor(q.x / cw);
  q.y += hash12(vec2(col, seed)) * ch;
  vec2 cell = vec2(col, floor(q.y / ch));
  vec2 h = hash22(cell + seed * 7.0);
  if (hash12(cell + seed + 5.0) > density) return 0.0;
  float l = len * (0.7 + 0.6 * h.y);
  float fx = q.x - (col + 0.15 + 0.7 * h.x) * cw;
  float fy = fract(q.y / ch) * ch - h.y * (ch - l);
  float w = width * (0.7 + 0.6 * h.x);
  float wp = max(w, px * 0.75);
  float across = exp(-fx * fx / (wp * wp) * 2.0) * (w / wp);
  float along = smoothstep(0.0, 0.12 * l, fy) * (1.0 - smoothstep(0.45 * l, l, fy));
  return across * along;
}

#ifndef FAR
/** the streaks behind the trees, and those nearest the eye: alpha */
float midStreaks(vec2 p, float px, float density) {
  return 0.42 * streaks(p, px, 15.0, 820.0, 2600.0, 190.0, 1.0, density, 3.0) +
    0.3 * streaks(p + 57.0, px, 8.0, 520.0, 2100.0, 110.0, 0.75, density, 4.0);
}
float nearStreaks(vec2 p, float px, float density) {
  return 0.5 * streaks(p + 113.0, px, 34.0, 1500.0, 3300.0, 340.0, 1.6, density, 5.0);
}

/**
 * Drops falling from the crowns, nearly straight down, heavier and slower than the rain and few: an elongated bright
 * bead with a darker rim (a drop is a lens: it shows the light above, upside down, and darkens its edge).
 */
float drips(vec2 p, float px, out float rim) {
  float cw = 60.0, ch = 1100.0;
  vec2 q = vec2(p.x + 0.25 * uSlant * p.y, p.y);
  float col = floor(q.x / cw);
  float speed = 1150.0 + 500.0 * hash12(vec2(col, 41.0));
  q.y += speed * uRainTime + hash12(vec2(col, 43.0)) * ch;
  vec2 cell = vec2(col, floor(q.y / ch));
  vec2 h = hash22(cell + 47.0);
  float l = 16.0 + 14.0 * h.y;
  float w = 1.4 + 0.9 * h.x;
  float wp = max(w, px * 0.9);
  vec2 d = vec2((q.x - (col + 0.2 + 0.6 * h.x) * cw) / wp, (fract(q.y / ch) * ch - 0.5 * ch) / (0.5 * l));
  float r = dot(d, d);
  rim = exp(-r * 1.5) - exp(-r * 4.0);
  return exp(-r * 3.0) * (w / wp) * step(hash12(cell + 49.0), 0.6);
}

/**
 * Where a drop landing at x meets the moss: down from the strip's top until its picture turns solid (the tips of the
 * tufts there). Mip 0 and no cell blend: only its alpha counts, and only while a splash lives.
 */
float mossTop(float x) {
  vec4 c = groundColumn(x);
  float k = floor(c.y / CELL);
  for (int i = 0; i < 12; i++) {
    float v = float(i) / 12.0 * c.w;
    if (stripCell(k, vec2(c.y, v / c.w * uMossV), vec2(0.0), vec2(0.0)).a > 0.6) return c.x + uLift - v * c.z;
  }
  return c.x + uLift - c.w * c.z;
}

/**
 * Splashes on the moss: per stretch of the floor (SPAN) a drop landing about twice a second, at a place of its own each
 * time, on the tips of the tufts there, throwing five droplets up and out on parabolas (a couple of cm high, up to 9 cm
 * out, a fifth of a second), each a bead barely blurred along its path, and a faint flat puff of spray at its foot.
 * Their neighbours three stretches either side are looked at: no droplet flies further.
 */
float splashes(vec2 p, float px) {
  const float SPAN = 12.0;
  const float LIFE = 0.22;
  const float G = 3600.0; // gravity: 9.6 m/s² in view units
  float i0 = floor(p.x / SPAN);
  float sum = 0.0;
  for (int k = -3; k <= 3; k++) {
    float i = i0 + float(k);
    float period = 0.35 + 0.65 * hash12(vec2(i, 61.0));
    float tt = uRainTime + period * hash12(vec2(i, 63.0));
    float n = floor(tt / period);
    float age = tt - n * period;
    vec2 h = hash22(vec2(i, n) + 67.0);
    if (age > LIFE || h.y > uRain * 1.1) continue;
    float x0 = (i + 0.1 + 0.8 * h.x) * SPAN;
    float y0 = mossTop(x0);
    float fade = 1.0 - age / LIFE;
    for (int j = 0; j < 5; j++) {
      vec2 hj = hash22(vec2(i * 7.0 + float(j), n));
      float ang = (float(j) - 2.0) * 0.3 + (hj.x - 0.5) * 0.5;
      vec2 v0 = vec2(sin(ang), cos(ang)) * (200.0 + 140.0 * hj.y);
      vec2 a = vec2(x0, y0) + v0 * age - vec2(0.0, 0.5 * G * age * age);
      float tb = max(age - 0.004, 0.0);
      vec2 b = vec2(x0, y0) + v0 * tb - vec2(0.0, 0.5 * G * tb * tb);
      vec2 ab = a - b;
      float s = clamp(dot(p - b, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      float r = 0.7 + 0.5 * hj.x;
      float rp = max(r, px * 0.8);
      float d = length(p - b - ab * s) / rp;
      sum += 1.2 * exp(-d * d * 2.0) * (r / rp) * fade * step(y0 - 3.0, a.y);
    }
    vec2 e = (p - vec2(x0, y0 + 1.0)) / vec2(4.0 + 60.0 * age, 1.5 + 10.0 * age);
    sum += 0.1 * exp(-dot(e, e) * 2.0) * fade * fade;
  }
  return sum;
}
#endif

void main() {
  vec2 p = vWorld;
  float px = pxOf(p);
#ifndef FAR
  vec4 column = groundColumn(p.x);
  float below = p.y - column.x;
  // under the floor none of it shows (`open` and the veil are 0 there, the splashes keep to the moss's top): nothing
  // to work out, and while the net grows the soil fills most of the view. A few pixels further down than that, so a
  // pixel that goes on beside one that left (their derivatives undefined) is one that shows nothing either
  if (uPart != 2 && below < (uPart == 1 ? min(-10.0, uLift * 0.35 - 70.0) : -10.0) - 4.0 * px) {
    o = vec4(0.0);
    return;
  }
#endif
  float c = curtain(p);
  // how hard it rains is how many drops fall (the streaks' density, as the splashes' rate), not how bright each is:
  // scaled by both, a drizzle's streaks went with the square of it and vanished (0.13: 4/255 at most) beside its splashes
  float rain = uRain * c;
  vec3 air = airAt(p.y);
  vec3 drop = dropLight();
#ifdef FAR
  // two layers further and further off: denser, thinner, slower, fainter, toward the air's colour
  float a = 0.2 * streaks(p, px, 3.5, 190.0, 1060.0, 44.0, 0.45, rain, 1.0);
  a += 0.14 * streaks(p + 31.0, px, 2.0, 110.0, 830.0, 27.0, 0.3, rain, 2.0);
  o = vec4(mix(air, drop, 0.6) * a, a);
#else
  vec3 col = mix(air, drop, 0.5);
  float veil = uRain * (0.05 + 0.1 * c);
  if (uPart == 2) {
    float a = midStreaks(p, px, rain) + nearStreaks(p, px, rain);
    o = vec4(col * a, a) + vec4(air * veil, veil) * (1.0 - a);
    return;
  }
  float v;
  // the rain falls into the moss, not onto it: over the strip's top (`into` 0 there, 1 where the moss ends) it shows
  // on, sinking out of sight between the tufts over the moss's top third; gone below the floor
  float into = (column.x + uLift - p.y) / max(column.w * column.z, 1.0);
  float open = (1.0 - groundAt(p, v).a * smoothstep(INTO.x, INTO.y, into)) * step(-4.0, below);
  // the crowns shelter what lies under them: fewer streaks there
  float sky = floorShadeAt(p).r;
  float shelter = mix(0.55, 1.0, sky);
  if (uPart == 1) {
    float a = nearStreaks(p, px, rain * shelter);
    vec4 s = vec4(col * a, a) * open;
    if (abs(below - uLift * 0.35) < 70.0) s += vec4(drop, 0.8) * min(uMoving * shelter * splashes(p, px), 1.0) * 0.8;
    o = s;
    return;
  }
  float a = midStreaks(p, px, rain * shelter);
  float rim;
  float drip = uMoving * min(1.0, 1.5 * uRain) * (1.0 - sky) * drips(p, px, rim);
  vec4 s = vec4(col * a, a) * open;
  s += vec4(drop * 0.95, 0.9) * min(drip, 1.0) * open;
  s += vec4(0.0, 0.0, 0.0, 0.25) * rim * drip * open;
  veil *= shelter * smoothstep(-10.0, 40.0, below);
  o = s + vec4(air * veil, veil) * (1.0 - s.a);
#endif
}
