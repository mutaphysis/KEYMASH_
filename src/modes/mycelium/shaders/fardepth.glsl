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

/** how far a row's floor stands over its line at depth d (far.ts FAR_LIFT): all of it from depth 2 back, sinking to
 * the line as the row comes to depth 1 */
float farLift(float d) {
  return FAR_LIFT * smoothstep(1.0, 2.0, d);
}
