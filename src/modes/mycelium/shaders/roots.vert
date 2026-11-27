// A root: its ribbon (ribbon.ts, layers/roots.ts), built at its widest pass (the shadow's: uBuilt) and narrowed here
// for each pass, so one mesh serves the bark and its wider soft shadow. Built with caps: a pair past each end, and
// each vertex knows where its line starts and ends (aEnds), so roots.frag fades a root's ends out softly.

#include "camera.glsl"
#include "ribbon.glsl"

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aOffset;
layout(location = 2) in float aAcross;
layout(location = 3) in float aAlong;
layout(location = 4) in float aRadius;
layout(location = 5) in float aDepth;
layout(location = 6) in vec2 aEnds;  // path length at its first and last point (a fork's first: its parent's there)
layout(location = 7) in float aMoss; // how deep the moss reaches above it

uniform vec2 uBuilt;  // times the radius, and view units more, the ribbons were built out to
uniform float uWiden; // this pass's: 1 the bark, more its shadow
uniform float uPad;

out vec2 vWorld;
out float vSide;   // across in radii: the bark's edge at ±1
out float vRibbon; // across in this pass's half widths: -1 … 1
out float vAlong;
out vec2 vEnds;
out float vRad;
out float vHalf;   // this pass's half width (view units)
out float vDepth;
out float vMoss;
out vec2 vNormal;  // the way +side lies, unit

void main() {
  float want = aRadius * uWiden + uPad;
  float scale = min(1.0, want / max(aRadius * uBuilt.x + uBuilt.y, 1e-3));
  float across = aAcross * scale;
  vSide = across / max(aRadius, 1e-3);
  vRibbon = across / max(want, 1e-3);
  vAlong = aAlong;
  vEnds = aEnds;
  vRad = aRadius;
  vHalf = want;
  vDepth = aDepth;
  vMoss = aMoss;
  vNormal = length(aOffset) > 0.0 ? normalize(aOffset) * sign(aAcross) : vec2(0.0, 1.0);
  vWorld = ribbonPos(aPos, aOffset, scale);
  gl_Position = toClip(vWorld);
}
