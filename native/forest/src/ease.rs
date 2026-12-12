//! ease.ts: the one easing the mode's animations share.

/// 0 … 1 eased in and out; 0 below, 1 above
pub fn smooth(k: f64) -> f64 {
    let t = k.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// how far x is from a to b, eased: 0 before a, 1 past b
pub fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    smooth((x - a) / (b - a))
}

/// on clock t, a ramp starting at `start` and `dur` long, eased
pub fn ramp(t: f64, start: f64, dur: f64) -> f64 {
    smoothstep(start, start + dur, t)
}
