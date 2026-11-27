// The mycelium: a ribbon per strand (hyphae.ts, layers/hyphae.ts), as wide as the thread and its glow. The thread
// fades in by the time each point grows at (hyphae.frag), so nothing moves here.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aOffset;
layout(location = 2) in float aAcross;
layout(location = 3) in float aAlong;
layout(location = 4) in float aRadius; // the thread's
layout(location = 5) in float aDepth;
layout(location = 6) in float aBirth;  // the second this point grows at
layout(location = 7) in float aArc;    // view units along the net from its root
layout(location = 8) in float aSeed;   // the strand's own number, 0 … 1
layout(location = 9) in float aLink;   // 1 on a link between two trees
layout(location = 10) in float aMoss;  // how deep the moss reaches above it

uniform float uGlowPad; // how far the glow reaches past the thread: the ribbon was built that much wider

out vec2 vWorld;
out float vAcross;
out float vBirth;
out float vArc;
out float vDepth;
out float vMoss;
out float vLink;
flat out float vWidth;
flat out float vSeed;
flat out float vHalf;

void main() {
  vWorld = aPos;
  vAcross = aAcross;
  vBirth = aBirth;
  vArc = aArc;
  vDepth = aDepth;
  vMoss = aMoss;
  vLink = aLink;
  vWidth = aRadius * 2.0;
  vSeed = aSeed;
  vHalf = aRadius + uGlowPad;
  gl_Position = toClip(aPos);
}
