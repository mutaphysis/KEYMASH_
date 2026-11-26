// A far tree in the fog (far.vert places it): the forest's own trunk pictures, blurred by depth (a mip bias: a cheap
// depth of field, as the prototype's backdrop), darkened and greyed like anything seen against bright air, then
// mixed toward the sky right behind it (uSky: the texels the sky itself shows there, layers/sky.ts), more so toward
// its feet, where the ground mist lies and drifts with the wind. Its top fades out (nothing hides a far trunk's cut
// top), its foot sinks into the mist.

#include "sky.glsl"

in vec2 vWorld;
in vec2 vScreen;
in vec2 vUV;
in vec2 vLocal;
flat in vec3 vLook;

uniform sampler2D uTree; // premultiplied
uniform sampler2D uSky;

out vec4 o;

void main() {
  vec4 c = texture(uTree, vUV, vLook.y);
  float fade = smoothstep(0.0, 0.4, vLocal.y) * smoothstep(1.04, 0.86, vLocal.y);
  if (c.a * fade < 0.004) discard;
  // seen against the light: the bark's colour goes toward the deep air's, its shade stays, darker than the sky
  vec3 rgb = mix(c.rgb, vec3(luma(c.rgb)), 0.6) * airAt(vWorld.y + 900.0) * 1.5;
  float fog = clamp(vLook.z * (0.85 + 0.3 * vLocal.y), 0.0, 1.0);
  float d = vLook.x;
  float bank = fbm(vec2((uCam.x + (vWorld.x - uCam.x) * d - uWindDrift * FAR_WIND) / 650.0, vLocal.y * 2.5 + d * 3.1));
  fog = mix(fog, 1.0, smoothstep(0.5, 1.0, vLocal.y) * (0.35 + 0.55 * bank));
  o = vec4(mix(rgb, texture(uSky, vScreen).rgb * c.a, fog), c.a) * fade;
}
