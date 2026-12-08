// Treasure and stones in the soil, in four passes over the same buffer:
//   halo     the soil darkened around each treasure (damp, disturbed earth: something lies here), in its own shape:
//            its outline spread by a disc of taps of its alpha, so a sword gets a long narrow halo and a pot a round one
//   shadow   a soft dark rim under each thing (the hollow it lies in): its alpha, blurred by a fixed mip level so it
//            is as soft at any zoom, dropped a little (light comes from above)
//   picture  the photographs, lit like things above ground, so toned down into the soil: out of the light, their
//            colour pulled toward the soil's brown, earth clinging to them in blotches, darker with depth as the soil is
//   glint    a piece catches the light: a short twinkle, a four-pointed star on a bright spot of it, and it glows a
//            little in its own colour meanwhile, both added over the picture (alpha 0: the premultiplied blend adds
//            them). Every treasure when the camera rests on it and with the piano's strong chords (glints.ts), a gem
//            now and then too. Drawn on the halo quads, which leave the star's rays room

#include "noise.glsl"
#include "env.glsl"

in vec2 vWorld;
in vec2 vUV;
in float vDepth;
flat in vec4 vRect;
flat in float vReach;
flat in float vGem;
flat in int vPiece;

uniform sampler2D uAtlas; // premultiplied
uniform int uPass;        // 0 picture, 1 shadow, 2 halo, 3 glint
uniform float uDark;      // how dark the shadow or the halo's thickest part is
uniform float uDim;       // the soil's shade: no sun down here
uniform vec3 uEarth;      // the soil's colour: what they are stained toward
uniform float uGemStain;  // how much of that staining a gem gets: its colour is the find
uniform float uGemLight;  // a gem's light instead of uDim: it shines out of the soil
uniform vec2 uDrift;      // where the noise is read: each program its own
uniform float uTime;      // seconds, for the gems' twinkle
uniform vec2 uGlint[TREASURE_MAX]; // per treasure (halo quad): seconds since it last glinted, how many times it has

out vec4 o;

const int HALO_TAPS = 48;
const float GLOW = 0.35;      // how much of a gem's own colour it adds while it glints
const float GLOW_THING = 0.5; // of that for a thing that isn't a gem: a chest's brown lit up looks dull
const float BIG = 60.0;       // a glint the camera came for is as wide as on a gem this many texels across

/** the picture's alpha at p, blurred by `lod`; nothing outside its rect, so its neighbours in the atlas don't count */
float coverage(vec2 p, float lod) {
  if (any(lessThan(p, vRect.xy)) || any(greaterThan(p, vRect.zw))) return 0.0;
  return textureLod(uAtlas, p, lod).a;
}

/** a glint `s` seconds in at this pixel: a four-pointed star on a bright spot of the picture (the `spot`th: a new one
 * each time; `strict`, only a really bright one, or none), and the piece lit up in its own colour meanwhile (`own` of
 * GLOW); premultiplied, to be added */
vec3 sparkle(float s, float spot, bool strict, float own, float big) {
  float pulse = smoothstep(0.0, 0.1, s) * (1.0 - smoothstep(0.1, 0.5, s));
  // the glow rises with the star and fades a little after it
  float glow = smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.15, 0.9, s));
  if (glow <= 0.0) return vec3(0.0);
  vec2 size = vec2(textureSize(uAtlas, 0));
  vec2 lo = vRect.xy * size, hi = vRect.zw * size; // the picture, in texels
  float seed = hash12(lo);
  // where: a few tries over the picture; strict takes the first bright one, else the brightest of them (a chest's
  // brass, a sword's edge: whatever shines most of a thing that isn't a gem)
  vec2 c = vec2(-1.0);
  vec3 tone = vec3(1.0);
  float best = strict ? 0.45 : 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 p = mix(lo, hi, 0.15 + 0.7 * hash22(vec2(spot + float(i) * 13.1, seed * 57.0)));
    vec4 g = textureLod(uAtlas, p / size, 0.0);
    float l = luma(g.rgb / max(g.a, 1e-4));
    // strict: solid only; else glass too (a bottle is half see-through)
    if (g.a > (strict ? 0.9 : 0.5) && l > best) {
      c = p;
      tone = g.rgb / g.a;
      best = l;
      if (strict) break;
    }
  }
  if (c.x < 0.0) return vec3(0.0);
  // its rays growing with the pulse, at most a third of the picture across; `big`: its core and rays as wide as a
  // small gem's against the picture (a chest is many times a gem's texels: a star a few texels wide would be a speck on it)
  vec2 d = vUV * size - c;
  float side = min(hi.x - lo.x, hi.y - lo.y);
  float a = big > 0.0 ? max(1.0, side / big) : 1.0;
  float len = 0.35 * side * pulse;
  float w = 1.6 * a;
  float rays = exp(-abs(d.x) / max(len, 1e-3) * 2.5 - d.y * d.y / w) + exp(-abs(d.y) / max(len, 1e-3) * 2.5 - d.x * d.x / w);
  float core = exp(-dot(d, d) / (6.0 * a * a));
  // a little of the spot's own colour; deep down it still catches most of the light
  float deep = mix(1.0, 0.8, smoothstep(150.0, 900.0, vDepth));
  vec3 light = mix(vec3(1.0), tone, 0.35) * deep;
  // the piece lights up in its own colour, blurred so the light spreads a little past its edge: up to 8 texels past
  // its rect, still inside the 16 empty texels the atlas leaves around every picture, so no neighbour glows
  vec2 margin = 8.0 / size;
  bool near = all(greaterThanEqual(vUV, vRect.xy - margin)) && all(lessThanEqual(vUV, vRect.zw + margin));
  vec3 lit = near ? textureLod(uAtlas, vUV, 2.5).rgb : vec3(0.0);
  return light * pulse * (0.9 * rays + 1.2 * core) + lit * GLOW * own * glow * deep;
}

/** this treasure's glints at this pixel: its own when the camera rests on it and with the piano's strong chords
 * (glints.ts, uGlint), and a gem's now and then: each gem its own rhythm, a chance every few seconds, most passing dark */
vec3 glint() {
  vec2 g = uGlint[clamp(vPiece, 0, TREASURE_MAX - 1)];
  vec3 o = g.x < 1.0 ? sparkle(g.x, 500.0 + g.y, false, mix(GLOW_THING, 1.0, vGem), BIG) : vec3(0.0);
  if (vGem < 0.5) return o;
  float seed = hash12(vRect.xy * vec2(textureSize(uAtlas, 0))); // as sparkle()'s: the gem's corner in texels
  float period = 3.0 + 3.0 * seed;
  float t = uTime / period + seed * 7.0;
  float cycle = floor(t);
  if (hash12(vec2(cycle, seed * 91.0)) > 0.5) return o;
  return o + sparkle(fract(t) * period, cycle, true, 1.0, 0.0);
}

void main() {
  if (uPass == 3) {
    o = vec4(glint(), 0.0);
    return;
  }
  if (uPass == 2) {
    // how much of a disc of vReach texels around this pixel the thing covers: its outline, spread and softened
    // (golden-angle spiral, evenly over the disc)
    vec2 texel = vReach / vec2(textureSize(uAtlas, 0));
    // each tap blurred about as wide as the gaps between taps, so the disc reads as one smooth spread
    float lod = clamp(log2(vReach / 6.0), 1.0, 3.0);
    float a = 0.0;
    for (int i = 0; i < HALO_TAPS; i++) {
      float r = sqrt((float(i) + 0.5) / float(HALO_TAPS));
      float t = float(i) * 2.3999632;
      a += coverage(vUV + vec2(cos(t), sin(t)) * r * texel, lod);
    }
    a /= float(HALO_TAPS);
    // ragged: the spread wanders by noise read in the world (scaled, so it stays nothing where no tap reaches); a
    // blade covers little of any disc, so a little coverage already darkens
    float k = 1.0 - exp(-10.0 * a * (1.0 + (fbm(vWorld / 18.0 + uDrift + 23.0) - 0.5) * 1.2));
    // damp earth rather than black, and gentler up in the light humus, where any dark patch stands out: full
    // strength only deep down, where the soil darkens too. vDepth is this pixel's own depth here: the halo never
    // reaches up into the moss
    float alpha = uDark * k * smoothstep(110.0, 220.0, vDepth) * mix(0.4, 1.0, smoothstep(200.0, 900.0, vDepth));
    o = vec4(uEarth * 0.4 * alpha, alpha);
    return;
  }
  if (uPass == 1) {
    o = vec4(0.0, 0.0, 0.0, textureLod(uAtlas, vUV, 2.0).a * uDark);
    return;
  }
  vec4 c = texture(uAtlas, vUV);
  vec3 rgb = c.rgb / max(c.a, 1e-4);
  // stained: the colour half way to the soil's at the same brightness, then clinging earth, a few millimetres across;
  // gems only a little, their colour is the find
  float stain = mix(1.0, uGemStain, vGem);
  rgb = mix(rgb, luma(rgb) * uEarth / max(luma(uEarth), 1e-3), 0.45 * stain);
  float clod = smoothstep(0.5, 0.75, fbm(vWorld / 5.0 + uDrift));
  rgb = mix(rgb, uEarth, 0.7 * clod * stain);
  // lit like the soil around it, out of the light: gems a little brighter than the rest (less shade), and darker
  // deep down only half as much as the soil
  Surface sf = surface(vec4(rgb, 1.0), STONE, vWorld, vDepth, pxOf(vWorld));
  sf.light = mix(uDim, uGemLight, vGem);
  rgb = lit(sf);
  rgb = mix(rgb, uDeep, 0.6 * smoothstep(150.0, 900.0, vDepth) * mix(1.0, 0.5, vGem));
  o = vec4(rgb * c.a, c.a);
}
