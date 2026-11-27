// The camera: a window on the world, panned in x and y. No perspective: depth comes from layers.

uniform vec4 uCam;      // centre x, y; half width, half height (view units)
uniform float uForward; // how far the camera has flown forward on a journey to the next slice (director.ts), in
                        // depths (the forest stands at 1): a far row at depth d stands d - uForward deep
uniform float uReach;   // 1 while a journey moves the forest: the far floors reach down to the view's bottom

vec4 toClip(vec2 world) {
  return vec4((world - uCam.xy) / uCam.zw, 0.0, 1.0);
}
