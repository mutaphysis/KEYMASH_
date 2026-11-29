// A firefly (layers/fireflies.ts): a tiny hot core in a soft halo of its yellow-green light, added to what lies behind
// (premultiplied, alpha 0), coming out with the night. Light of its own: not lit().

in vec2 vLocal;
flat in float vFlash;

uniform vec3 uFly;   // its light
uniform float uShow; // how much they are out (fliesOut: the night, the season, no rain or snow)

out vec4 o;

void main() {
  float r = length(vLocal);
  float core = exp(-r * r * 220.0);
  float halo = exp(-r * r * 5.0) * 0.16 + exp(-r * r * 25.0) * 0.45;
  // the core stays visible between flashes, a pale point; the halo comes with the flash
  vec3 c = uFly * (core * (0.7 + 1.6 * vFlash) + halo * vFlash);
  o = vec4(c * uShow, 0.0);
}
