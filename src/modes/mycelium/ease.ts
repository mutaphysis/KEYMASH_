// The one easing the mode's animations share (the director's journey, a mushroom's frames, a tree's season): eased
// in and out, so a part retimed keeps the feel of the rest.

/** 0 … 1 eased in and out; 0 below, 1 above */
export function smooth(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return t * t * (3 - 2 * t);
}

/** how far x is from a to b, eased: 0 before a, 1 past b */
export function smoothstep(a: number, b: number, x: number): number {
  return smooth((x - a) / (b - a));
}

/** on clock t, a ramp starting at `start` and `dur` long, eased: 0 before it, 1 after */
export function ramp(t: number, start: number, dur: number): number {
  return smoothstep(start, start + dur, t);
}
