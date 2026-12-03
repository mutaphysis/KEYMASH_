// How deep a far row stands now, and what that depth does to it (far.ts): on the way to the next slice the camera
// flies forward (uForward, camera.glsl), so every row comes closer, and its blur and fog follow its depth: a row
// coming closer clears, and at depth 1, where the forest stands, it is as sharp and as clear as the forest.

/** a row standing at `depth` (far.ts) stands this deep now */
float farDepth(float depth) {
  return depth - uForward;
}

/** its blur (a mip bias) and how far it has faded into the sky (0 … 1) at depth d: 1.3 and 0.4 at 1.7, 3.4 and 0.86
 * at 6.5, as the rows were tuned standing still (mycelium/09-farwoods-v2); none at 1 */
float farBlur(float d) {
  return 1.53 * pow(max(d - 1.0, 0.0), 0.47);
}
float farFog(float d) {
  return 1.0 - pow(max(d, 1.0), -0.96);
}

/** how deep a full pack lies (view units: layers/snow.ts DEPTH): a row's floor rises by it (farfloor.vert; far.frag:
 * where its trees' feet go into it), as the forest's floor does under its pack, so a row arriving on a journey stands
 * in snow as deep as the forest it becomes */
const float FAR_PACK = 48.0;
