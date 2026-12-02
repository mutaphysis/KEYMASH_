// The canopy's shade on everything under and behind it, faked from its pieces' shapes (no shadow maps): each piece is
// a U, the underside of a superellipse wider on one side, its straight sides running up out of the world. Two kinds:
// - crownShade: the light from the sky above is blocked under a piece, a column below it that leans a little with
//   the sun (uShadeSlant), its edge blurring and its darkness fading with the distance below the piece;
// - crownOcclusion: what lies behind a piece is seen only through the gaps of its hanging leaves, deep in its shade,
//   and just past its edge still darkened by the mass in front of it.
// The pieces spread over the whole world, a few over any one point: each loop first skips, cheaply, the pieces that
// can't reach p. CROWN_PIECES, the arrays' length, is #defined by shaders/index.ts from crown.ts.

uniform vec4 uPieces[CROWN_PIECES];     // per piece, back to front: its centre, its width left and right of it
uniform vec2 uPieceShape[CROWN_PIECES]; // and its underside's height and roundness (a superellipse's exponent)
uniform int uPieceCount;                // how many of them there are
uniform float uCrownShadow;             // how dark the shade under a piece gets right below it (0: none)

uniform float uShadeSlant;      // how far the shade leans right per unit down: with the sun (slice.ts shadeSlant), from
                                // the upper left in the afternoon, the upper right in the morning
uniform float uRaySlant;       // how far the sun shafts lean right per unit down: the sun's own lean (crownBeams)
const float SHADE_FALL = 420.0; // the shade halves about every 0.7 of this below a piece: the sky lights it from the sides
const float OCCLUDE = 0.55;     // how dark what lies behind a piece gets
const float OCCLUDE_REACH = 150.0; // and how far past the piece's outline the darkening reaches (its leaves hang about 200)

/** piece i's width on p's side of its centre */
float pieceWidth(int i, float x) {
  vec4 P = uPieces[i];
  return x < P.x ? P.z : P.w;
}

/** signed distance to piece i's outline (negative inside); a rough one, good enough to shade by (its wobble left out) */
float pieceSd(int i, vec2 p) {
  vec2 q = p - uPieces[i].xy;
  float w = pieceWidth(i, p.x);
  if (q.y >= 0.0) return abs(q.x) - w;
  vec2 s = uPieceShape[i];
  vec2 d = abs(q) / vec2(w, s.x);
  return (pow(pow(d.x, s.y) + pow(d.y, s.y), 1.0 / s.y) - 1.0) * min(w, s.x);
}

/** the y of piece i's underside at x (its centre's y past its sides) */
float pieceUnderside(int i, float x) {
  vec2 s = uPieceShape[i];
  float d = clamp(abs(x - uPieces[i].x) / pieceWidth(i, x), 0.0, 1.0);
  return uPieces[i].y - s.x * pow(max(1.0 - pow(d, s.y), 0.0), 1.0 / s.y);
}

/** how much sky light reaches p past pieces from … to - 1 above it (1: all); piece `skip` casts none (-1: every piece
 * in the range casts) */
float crownShade(vec2 p, int from, int to, int skip) {
  float open = 1.0;
  for (int i = 0; i < CROWN_PIECES; i++) {
    if (i >= to) break;
    vec4 P = uPieces[i];
    // the underside lies below the centre: above it by more than the fade, p is lit. Further down, the column's
    // shift and blur grow with the distance, at most what the centre's height gives
    float top = P.y - p.y;
    float h0 = max(top, 0.0);
    float lean = uShadeSlant * h0;
    float near = max(max(P.x + min(lean, 0.0) - p.x, p.x - P.x - max(lean, 0.0)), 0.0);
    if (i < from || i == skip || top < -30.0 || near - 0.9 * max(P.z, P.w) > 50.0 + 0.4 * h0) continue;
    float below = pieceUnderside(i, p.x) - p.y;
    float h = max(below, 0.0);
    float blur = 50.0 + 0.4 * h;
    float x = p.x - uShadeSlant * h;
    float side = abs(x - P.x) - 0.9 * pieceWidth(i, x);
    float cover = (1.0 - smoothstep(-blur, blur, side)) * smoothstep(-30.0, 30.0, below) * exp(-h / SHADE_FALL);
    open *= 1.0 - cover;
  }
  return 1.0 - uCrownShadow * (1.0 - open);
}

/** how much of p shows unoccluded behind the pieces from `first` on (1: nothing in front of it) */
float crownOcclusion(vec2 p, int first) {
  float k = 1.0;
  for (int i = 0; i < CROWN_PIECES; i++) {
    if (i >= uPieceCount) break;
    // well past its sides or under its underside a piece darkens nothing: pieceSd is at least OCCLUDE_REACH there
    // (its distances are scaled by the narrower of width and height, hence the factors)
    vec2 q = abs(p - uPieces[i].xy);
    float w = max(uPieces[i].z, uPieces[i].w);
    float ry = uPieceShape[i].x;
    if (i < first || q.x - w > OCCLUDE_REACH * max(1.0, w / ry) || (p.y < uPieces[i].y && q.y - ry > OCCLUDE_REACH * max(1.0, ry / min(uPieces[i].z, uPieces[i].w))))
      continue;
    k *= 1.0 - OCCLUDE * (1.0 - smoothstep(-40.0, OCCLUDE_REACH, pieceSd(i, p)));
  }
  return k;
}

const float BEAM_REACH = 360.0; // how far past a piece's side the air still counts as under the canopy

/** the sun shafts at p (mycelium/03-godrays, baked into the shade map's SHADE_RAYS tile: rays.frag reads it): how much
 * of the sun reaches p past every piece at its own lean (uRaySlant), soft at the gaps' edges, softer further down;
 * and how much canopy hangs above p, so a beam has edges to be seen by */
vec2 crownBeams(vec2 p) {
  float open = 1.0;
  float under = 0.0;
  for (int i = 0; i < CROWN_PIECES; i++) {
    if (i >= uPieceCount) break;
    vec4 P = uPieces[i];
    float h = max(P.y - p.y, 0.0);
    // where the beam reaching p crossed this piece's height: toward the sun
    float x = p.x - uRaySlant * h;
    float side = abs(x - P.x) - 0.92 * pieceWidth(i, x);
    if (side > BEAM_REACH + 100.0) continue;
    float below = pieceUnderside(i, x) - p.y;
    float blur = 6.0 + 0.05 * max(below, 0.0);
    open *= 1.0 - (1.0 - smoothstep(-blur, blur, side)) * smoothstep(-20.0, 20.0, below);
    under = max(under, (1.0 - smoothstep(0.0, BEAM_REACH, side)) * smoothstep(-40.0, 160.0, below));
  }
  return vec2(open, under);
}
