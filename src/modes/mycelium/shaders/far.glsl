// What the far woods' trunks (far.frag) and floors (farfloor.frag) share (layers/far.ts): the sky they fade into,
// and the mist lying on a row's floor. Both are opaque where they stand: depth shows as fog toward the sky behind
// them, never as the rows behind showing through.

#include "sky.glsl"

uniform sampler2D uSky; // the sky as it is shown this frame (layers/sky.ts)
uniform float uMist;    // how far the row has sunk into the mist: while the next forest takes its place, or as it
                        // comes out of it at the back (director.ts)

/** how far the mist lying on a row's floor reaches up over its line, and down into the floor below it (row units: a
 * tree is about 1100 tall) */
const float MIST_UP = 500.0;
const float MIST_DOWN = 220.0;

/** the sky right behind screen point s: the very texels the sky shows there */
vec3 skyBehind(vec2 s) {
  return texture(uSky, s).rgb;
}

/** how much of the sky the mist on a row's floor lays over row point p (row units), `above` how far over the floor's
 * line, d the row's depth: thickest on the line, in slow banks drifting with the wind, 0 … 0.9 */
float farMist(vec2 p, float above, float d) {
  float bank = fbm(vec2((p.x - uWindDrift * FAR_WIND) / 650.0, p.y / 430.0 + d * 3.1));
  return (1.0 - smoothstep(0.0, MIST_UP, above)) * smoothstep(-MIST_DOWN, 0.0, above) * (0.35 + 0.55 * bank);
}
