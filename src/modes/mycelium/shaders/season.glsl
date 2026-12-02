// The leaves' colours by season, per kind of leaves (trees.ts: LEAVES): what the crowns' leaves (leaves.glsl) and the
// falling ones (fall.frag) are recoloured to. Only a photograph's brightness is kept and mapped onto these.

// per kind of leaves, per season: in deep shade, the middle, in full light (straight sRGB)
const vec3 SEASON[48] = vec3[48](
  // birch: a yellowish green, turning yellow, then gold; winter's leaves a pale ochre
  vec3(0.04, 0.07, 0.02), vec3(0.25, 0.38, 0.13), vec3(0.62, 0.76, 0.36),
  vec3(0.08, 0.08, 0.02), vec3(0.47, 0.46, 0.10), vec3(0.90, 0.87, 0.38),
  vec3(0.11, 0.08, 0.01), vec3(0.62, 0.47, 0.06), vec3(1.00, 0.86, 0.34),
  vec3(0.07, 0.05, 0.02), vec3(0.44, 0.33, 0.15), vec3(0.78, 0.65, 0.42),
  // oak: dark green, turning olive, then russet brown; winter's leaves brown
  vec3(0.02, 0.05, 0.02), vec3(0.16, 0.29, 0.10), vec3(0.46, 0.62, 0.28),
  vec3(0.05, 0.06, 0.02), vec3(0.34, 0.35, 0.11), vec3(0.72, 0.70, 0.32),
  vec3(0.08, 0.04, 0.01), vec3(0.44, 0.25, 0.08), vec3(0.82, 0.55, 0.26),
  vec3(0.06, 0.035, 0.02), vec3(0.35, 0.23, 0.12), vec3(0.66, 0.49, 0.31),
  // beech: fresh green, turning yellow-orange, then copper; winter's leaves the copper-tan it keeps
  vec3(0.03, 0.06, 0.02), vec3(0.22, 0.36, 0.11), vec3(0.58, 0.74, 0.32),
  vec3(0.09, 0.07, 0.01), vec3(0.56, 0.43, 0.09), vec3(0.95, 0.80, 0.32),
  vec3(0.11, 0.04, 0.01), vec3(0.62, 0.28, 0.06), vec3(0.98, 0.60, 0.25),
  vec3(0.07, 0.04, 0.02), vec3(0.46, 0.27, 0.13), vec3(0.80, 0.56, 0.34),
  // maple: green, turning orange, then red; winter's leaves a reddish brown
  vec3(0.03, 0.06, 0.02), vec3(0.20, 0.35, 0.12), vec3(0.55, 0.72, 0.34),
  vec3(0.11, 0.05, 0.01), vec3(0.66, 0.37, 0.06), vec3(1.00, 0.68, 0.26),
  vec3(0.11, 0.02, 0.01), vec3(0.52, 0.12, 0.05), vec3(0.90, 0.36, 0.20),
  vec3(0.07, 0.035, 0.02), vec3(0.38, 0.20, 0.12), vec3(0.70, 0.46, 0.32)
);

/** season s's colour in kind `kind` of leaves at brightness l (0 shade, 0.5 the middle, 1 full light) */
vec3 seasonColorOf(int kind, float s, float l) {
  int a = int(floor(clamp(s, 0.0, 2.999)));
  float f = clamp(s - float(a), 0.0, 1.0);
  int k = kind * 12 + a * 3;
  vec3 lo = mix(SEASON[k], SEASON[k + 3], f);
  vec3 mid = mix(SEASON[k + 1], SEASON[k + 4], f);
  vec3 hi = mix(SEASON[k + 2], SEASON[k + 5], f);
  return l < 0.5 ? mix(lo, mid, l * 2.0) : mix(mid, hi, (l - 0.5) * 2.0);
}
