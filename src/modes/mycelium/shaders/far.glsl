// What the far woods' trunks (far.frag) and floors (farfloor.frag) share (layers/far.ts): the sky they fade into,
// and the mist lying on a row's floor, in the ground fog's banks (fog.glsl). Both are opaque where they stand: depth
// shows as fog toward the sky behind them, never as the rows behind showing through.

#include "sky.glsl"
#include "fog.glsl"
#include "fardepth.glsl"

uniform sampler2D uSky; // the sky as it is shown this frame (layers/sky.ts)
uniform float uMist;    // how far the row has sunk into the mist: while the next forest takes its place, or as it
                        // comes out of it at the back (director.ts)

/** the mist's banks on a row's floor (row units: a tree is about 1100 tall): how high in calm air, and how much
 * higher on a row sunk all the way, so it sinks into banks rising over it; how far down into the floor below its
 * line it reaches; its noise's scale against the ground fog's own */
const float MIST_BANK = 330.0;
const float MIST_SINK = 1800.0;
const float MIST_DOWN = 220.0;
const float MIST_SCALE = 1.5;
/** how much of the sky the mist lays over a row where its banks are thickest: in calm air (about what the mist laid
 * before it took the ground fog's banks, 0.35 … 0.9 of it), and in the thickest fog; a row sinking goes all the way */
const vec2 MIST_THICK = vec2(0.65, 0.8);

/** the sky right behind screen point s: the very texels the sky shows there */
vec3 skyBehind(vec2 s) {
  return texture(uSky, s).rgb;
}

/** how much of the sky the mist on a row's floor lays over row point p (row units), `above` how far over the floor's
 * line, d the row's depth: the ground fog's banks drifting with the wind (faster out in the open, FAR_WIND), taller
 * in fog (the morning's mist too), rising over a row sinking into it (uMist) */
float farMist(vec2 p, float above, float d) {
  float H = MIST_BANK * (1.0 + uFog) + MIST_SINK * uMist;
  if (above > fogReach(H)) return 0.0;
  Bank b = fogBank(p, above, H, MIST_SCALE, d * 3.1, uWindDrift * FAR_WIND, false);
  return smoothstep(-MIST_DOWN, 0.0, above) * mix(mix(MIST_THICK.x, MIST_THICK.y, uFog), 1.0, uMist) * b.a;
}

/** how far a row sunk by m has gone into the mist evenly, over its banks: the last of the way, so a row sunk all the
 * way is gone (layers/far.ts draws none at 1) */
float farSunk(float m) {
  return smoothstep(0.6, 1.0, m);
}

/** how light the floor is (straight), before the air's colour: a little darker than the far bark */
const float FLOOR_TONE = 0.3;
/** snow lying on it (uPack): seen from afar a snowed-in floor is snow all over, no cut face (a band of it over the
 * dark floor read as stripes floating in the mist: user, 30 Nov), as white as the pack lit by the key light, a little
 * greyer down its face; a row arriving on a journey is snowed in already, so its forest's pack takes over white on
 * white */
const vec3 FAR_SNOW = vec3(0.9, 0.92, 0.96);

/** a row's floor as it shows at row point p (world: where that is in view units, screen: on the screen), `down` how
 * far under its top (its line, risen with the pack), look its row's depth, blur and fog (far.vert): a dark tone with a
 * little noise, snowed in under a pack, fogged toward the sky behind by its depth and by the mist lying on it. The
 * floor (farfloor.frag) and its trees' feet in it (far.frag) */
vec3 farFloor(vec2 p, vec2 world, vec2 screen, float down, vec3 look) {
  float d = look.x;
  vec3 rgb = vec3(FLOOR_TONE * (0.8 + 0.4 * vnoise(p / 90.0))) * airAt(world.y + 900.0) * 1.5;
  if (uPack > 0.0) {
    vec3 white = FAR_SNOW * uTint * mix(vec3(1.0), uMoon, uNight) * (0.94 + 0.06 * vnoise(p / 60.0));
    white *= 1.0 - 0.12 * smoothstep(0.0, 400.0, down);
    // further back it greys into the air like the rest
    white = mix(white, vec3(luma(white)) * airAt(world.y + 900.0) * 1.3, smoothstep(1.0, 1.7, d));
    rgb = mix(rgb, white, smoothstep(0.0, 0.3, uPack));
  }
  float fog = min(1.0, look.z * 1.15);
  fog = mix(fog, 1.0, farMist(p, -down, d));
  fog = mix(fog, 1.0, farSunk(uMist));
  return mix(rgb, skyBehind(screen), fog);
}
