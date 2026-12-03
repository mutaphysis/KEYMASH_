// soil.glsl's soilBend baked once per ground (layers/ground.ts): a texel per hex vertex the floor can reach, from
// uSoilBendAt on. A float's bits in RGBA8, a byte a channel: exact, and every WebGL2 GPU draws into RGBA8, where a
// float target needs an extension. bakedBend reads it back.

#include "soil.glsl"

out vec4 o;

void main() {
  uint b = floatBitsToUint(soilBend(vec2(ivec2(gl_FragCoord.xy) + uSoilBendAt)));
  o = vec4(uvec4(b, b >> 8, b >> 16, b >> 24) & 255u) / 255.0;
}
