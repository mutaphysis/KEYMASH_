// The sky (sky.glsl): the climate's air lit by a soft glow where the light comes from, mist on the far floors. Worked
// out once a frame into a small target (layers/sky.ts), which skyshow.frag shows behind everything and the far woods
// (far.frag) fade into.

#include "sky.glsl"

in vec2 vScreen;
in vec2 vWorld;

out vec4 o;

void main() {
  o = vec4(skyAt(vScreen, vWorld), 1.0);
}
