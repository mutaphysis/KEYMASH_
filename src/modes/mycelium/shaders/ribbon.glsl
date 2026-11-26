// What every ribbon's shaders share (ribbon.ts builds them: roots, hyphae, a mole's tunnel, worm burrows): growing
// in by path length with a tapered tip, the distance from the centre line with rounded ends, the line's edge
// antialiased, the margin around it fading out. Distances are view units. A ribbon's vertex stage declares the
// builder's attributes (ribbon.ts RIBBON_SIZES, CAP_SIZES):
//
//   layout(location = 0) in vec2 aPos;     // world, at the ribbon's full width
//   layout(location = 1) in vec2 aOffset;  // from the centre line to the vertex (aPos - aOffset: the centre)
//   layout(location = 2) in float aAcross; // the distance from the centre line it stands for, signed
//   layout(location = 3) in float aAlong;  // path length
//   layout(location = 4) in float aRadius;
//   layout(location = 5) in float aDepth;  // below the floor
//   layout(location = 6) in vec2 aEnds;    // with caps only: the path length at the line's first and last point
//   (its own floats after these)

/** how much of the line's width shows at path length `along` once it has grown to `grow`: 1 behind the tip, down to
 * 0 at `grow` over the last `tip` units, 0 past it. A vertex stage scales its radius by it (a growing root), and the
 * ribbon with it (ribbonPos), so what hasn't grown yet has no area and costs no fragments */
float ribbonTip(float along, float grow, float tip) {
  return clamp((grow - along) / tip, 0.0, 1.0);
}

/** the vertex moved in toward the centre line: `scale` 1 as built, 0 on the line. Narrows a ribbon built at its
 * widest for a narrower pass (the roots' bark inside their shadow's ribbon: the new half width over |aAcross|), or
 * tapers it (ribbonTip). Never past 1: the builder kept the mitres from folding at the width it was built for */
vec2 ribbonPos(vec2 pos, vec2 offset, float scale) {
  return pos - offset * (1.0 - scale);
}

/** how far a point at `along`, `across` lies from the line's stretch start … end: across it, and round past either
 * end (a tunnel dug so far, a burrow's or a worm's ends: built with caps, the ribbon has room past the line's own
 * ends, and aEnds says where they are) */
float ribbonDist(float along, float across, float start, float end) {
  return length(vec2(max(start - along, 0.0) + max(along - end, 0.0), across));
}

/** the line itself, `r` wide either side of its centre, antialiased over a pixel (`px`: how much `dist` changes over
 * one, fwidth(dist); passed in, since a vertex stage that includes this has no fwidth); a line thinner than a pixel
 * still draws a pixel wide, as faint as it is thin (fine hyphae and rootlets don't break up into dots) */
float ribbonCover(float dist, float r, float px) {
  px = max(px, 1e-4);
  float w = max(r, 0.5 * px);
  return (1.0 - smoothstep(w - 0.5 * px, w + 0.5 * px, dist)) * min(1.0, 2.0 * r / px);
}

/** what lies around the line (its glow, its stained or pressed earth, its shadow), from its edge at `edge` out to
 * nothing at `edge + reach` */
float ribbonMargin(float dist, float edge, float reach) {
  return 1.0 - smoothstep(edge, edge + reach, dist);
}
