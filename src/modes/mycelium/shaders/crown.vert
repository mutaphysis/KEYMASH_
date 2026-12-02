// The crown's canopy pieces: per piece a ribbon along its U-shaped outline (three vertices per column: the canopy
// strip's dense top inside the outline, where the piece stops being opaque, the tips of its hanging leaves outside),
// and a fan from high above the world to the ribbon's inner edge for its body.
//
// The tips sway in the one wind (wind.glsl, mycelium/02-falling-leaves): a little in the breeze, each spray in a
// rhythm of its own, further downwind in a gust, the gust that shakes leaves loose (layers/fall.ts). Only the tips,
// so the opaque body and the fringe never part; half as far as 02's (user, 2 Dec: a calmer canopy). The fragment
// stage reads the place at rest (vWorld): the leaves move, their shade and colour with them. Still with reduced
// motion (the wind's clock stands).

#include "camera.glsl"
#include "wind.glsl"

layout(location = 0) in vec2 aPos;    // world
layout(location = 1) in vec2 aUV;     // u along the outline in strip widths, v down the strip (below 0: the body)
layout(location = 2) in float aPiece; // which piece, back to front

uniform float uSolid; // v where the canopy strip stops being solid: the opaque edge is CROWN_OPAQUE of it

out vec2 vWorld;
out vec2 vUV;
flat out int vPiece;

/** view units the tips rock in a calm breeze, and how far a calm gust's peak pushes them downwind (02's 2.5 and 14,
 * halved). A stronger wind sways them further: the breeze and the gusts are the climate's */
const float SWAY_BREEZE = 1.25;
const float SWAY_GUST = 7.0;
/** the calm wind the two are tuned at (wind.ts CALM_WIND) */
const float CALM_BREEZE = 0.3;
const float CALM_GUST = 0.5;
/** how fast a spray rocks in a lull and in a calm gust's peak (radians per second of the wind's clock) */
const float ROCK_LULL = 1.6;
const float ROCK_GUST = 3.4;

void main() {
  vWorld = aPos;
  vUV = aUV;
  vPiece = int(aPiece + 0.5);
  float edge = CROWN_OPAQUE * uSolid;
  float tip = clamp((aUV.y - edge) / (1.0 - edge), 0.0, 1.0);
  vec2 p = aPos;
  if (tip > 0.0) {
    float g = gustAt(aPos.x) / CALM_GUST;
    // each spray its own rhythm (along the outline), quicker and wider in a gust. The gust shifts the weight from the
    // slow rock to the quick one; it never scales the clock itself: a speed times the clock sweeps the phase by the
    // clock's whole age each time the gust changes, and a minute in the tips shook at 5 Hz
    float t = windClock(aPos.x);
    float phase = aUV.x * 11.0 + aPiece * 1.7;
    float rock = mix(sin(t * ROCK_LULL + phase), sin(t * ROCK_GUST + 1.7 * phase), min(g, 1.0));
    float breeze = SWAY_BREEZE * uWindBreeze / CALM_BREEZE;
    p += vec2(breeze * rock + uWindDir * SWAY_GUST * g * (0.75 + 0.25 * rock), -0.25 * SWAY_GUST * g) * tip;
  }
  gl_Position = toClip(p);
}
