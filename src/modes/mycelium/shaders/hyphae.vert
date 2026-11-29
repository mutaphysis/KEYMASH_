// The mycelium: a ribbon per strand (hyphae.ts, layers/hyphae.ts), as wide as the thread and its glow. The thread
// fades in by the time each point grows at (hyphae.frag), so nothing moves here.

#include "camera.glsl"

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aOffset;
layout(location = 2) in float aAcross;
layout(location = 3) in float aAlong;  // path length from its strand's start
layout(location = 4) in float aRadius; // the thread's
layout(location = 5) in float aDepth;
layout(location = 6) in vec2 aEnds;   // path length at its strand's first and last point (the caps reach past them)
layout(location = 7) in float aBirth;  // the second this point grows at
layout(location = 8) in float aArc;    // view units along the net from its root
layout(location = 9) in float aSeed;   // the strand's own number, 0 … 1
layout(location = 10) in float aLink;  // 1 on a link between two trees
layout(location = 11) in float aMoss;  // how deep the moss reaches above it
layout(location = 12) in float aLead;  // how far its strand fades in from its start (view units of path)
layout(location = 13) in float aRise;  // which place the net comes up at it leads to (1 + index; 0 none)

uniform float uGlowPad; // how far the glow reaches past the thread: the ribbon was built that much wider

out vec2 vWorld;
out float vAcross;
out float vBirth;
out float vArc;
out float vAlong;
out vec2 vEnds;
out float vDepth;
out float vMoss;
out float vLink;
flat out float vWidth;
flat out float vSeed;
flat out float vHalf;
flat out float vLead;
flat out float vRise;

void main() {
  vWorld = aPos;
  vAcross = aAcross;
  vBirth = aBirth;
  vArc = aArc;
  vAlong = aAlong;
  vEnds = aEnds;
  vDepth = aDepth;
  vMoss = aMoss;
  vLink = aLink;
  vWidth = aRadius * 2.0;
  vSeed = aSeed;
  vHalf = aRadius + uGlowPad;
  vLead = aLead;
  vRise = aRise;
  gl_Position = toClip(aPos);
}
