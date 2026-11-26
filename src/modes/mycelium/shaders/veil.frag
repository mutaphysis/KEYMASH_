// A slice thinning out into the fog (slice.ts, SliceView.veil): the climate's air laid over it, uVeil of the way,
// premultiplied, so at 1 nothing of the slice is left but the air.

#include "air.glsl"

in vec2 vWorld;

uniform float uVeil;

out vec4 o;

void main() {
  o = vec4(airAt(vWorld.y) * uVeil, uVeil);
}
