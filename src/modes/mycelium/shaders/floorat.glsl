// The forest floor's curve at any world x: the ground mesh's columns as a float texture (per column the curve's y, u
// along the curve, the strip's height there, where its moss ends), read between columns. Any stage may include it
// (the far floors' vertex stage reads where the forest floor covers them); groundat.glsl adds the strip's texel.

uniform highp sampler2D uGroundAt; // RGBA32F, one texel per mesh column
uniform vec2 uGroundCols;          // the first column's x, the columns' spacing

vec4 groundColumn(float x) {
  float f = (x - uGroundCols.x) / uGroundCols.y;
  int n = textureSize(uGroundAt, 0).x;
  int i = clamp(int(floor(f)), 0, n - 2);
  return mix(texelFetch(uGroundAt, ivec2(i, 0), 0), texelFetch(uGroundAt, ivec2(i + 1, 0), 0), clamp(f - float(i), 0.0, 1.0));
}

/** the forest floor's y under x */
float floorAt(float x) {
  return groundColumn(x).x;
}
