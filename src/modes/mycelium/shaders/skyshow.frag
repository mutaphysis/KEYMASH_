// The sky full screen, as sky.frag worked it out this frame at a fraction of the resolution (layers/sky.ts): nothing
// in it is sharp, and what stands in it reads the same texels (far.frag), so it fades into exactly this.

in vec2 vScreen;

uniform sampler2D uSky;

out vec4 o;

void main() {
  o = vec4(texture(uSky, vScreen).rgb, 1.0);
}
