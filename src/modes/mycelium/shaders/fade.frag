// A slice drawn into a target of its own, laid over the slices before it with its opacity (slice.ts,
// SliceView.opacity): premultiplied, so the blend adds it and lets uOpacity less of them through.

in vec2 vScreen;

uniform sampler2D uScene;
uniform float uOpacity;

out vec4 o;

void main() {
  o = texture(uScene, vScreen) * uOpacity;
}
