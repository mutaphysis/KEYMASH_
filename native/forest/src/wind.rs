//! wind.ts: one wind field over the forest, the same as shaders/wind.glsl; the climate keeps its clocks.
use crate::climate::ClimateNow;

pub const CALM_WIND: (f64, f64) = (0.3, 0.5);
pub const BREEZE: f64 = 30.0;
pub const GUST: f64 = 110.0;
pub const GUST_SPEED: f64 = 260.0;
pub const SWELL: f64 = 0.3;
pub const ROCK: f64 = 1.5;
pub const OVERTONE: f64 = 2.3;
pub const SWAY_BREEZE: f64 = 0.25;
pub const SWAY_GUST: f64 = 0.55;
pub const SWAY_ROCK: f64 = 0.1;
pub const SWAY_ROCK_GUST: f64 = 0.15;

/// how fast the wind's clock runs: 1 in a calm breeze
pub fn wind_rate(now: &ClimateNow) -> f64 {
    now.c.wind.breeze / CALM_WIND.0
}

pub fn gust_speed(now: &ClimateNow) -> f64 {
    GUST_SPEED * wind_rate(now)
}

/// the wind's clock dt seconds on, and how far its breeze carried the air
pub fn step_wind(now: &mut ClimateNow, dt: f64) {
    now.wind_time += dt * wind_rate(now);
    now.wind_drift += dt * now.c.wind.dir * BREEZE * now.c.wind.breeze;
}

fn clock_at(now: &ClimateNow, x: f64) -> f64 {
    now.wind_time - (now.c.wind.dir * x) / GUST_SPEED
}

pub fn swell_at(now: &ClimateNow, x: f64) -> f64 {
    let t = clock_at(now, x);
    0.5 + 0.5 * (t * 0.23).sin() * (t * 0.071 + 1.3).sin()
}

pub fn gust_at(now: &ClimateNow, x: f64) -> f64 {
    let t = clock_at(now, x);
    let g = (t * 0.61 + 2.0 * (t * 0.17).sin()).sin().max(0.0) * swell_at(now, x);
    now.c.wind.gust * g * g
}

pub fn wind_at(now: &ClimateNow, x: f64) -> f64 {
    let breeze = BREEZE * now.c.wind.breeze * (1.0 - SWELL + 2.0 * SWELL * swell_at(now, x));
    now.c.wind.dir * (breeze + GUST * gust_at(now, x))
}

pub fn sway_at(now: &ClimateNow, x: f64, phase: f64) -> f64 {
    let t = clock_at(now, x);
    let g = gust_at(now, x);
    let rock = (0.75 - 0.35 * g) * (t * ROCK + phase).sin() + (0.25 + 0.35 * g) * (t * ROCK * OVERTONE + 1.7 * phase).sin();
    now.c.wind.dir * (SWAY_BREEZE * now.c.wind.breeze + SWAY_GUST * g) + (SWAY_ROCK + SWAY_ROCK_GUST * g) * rock
}

pub fn slant_at(now: &ClimateNow, x: f64, fall: f64) -> f64 {
    wind_at(now, x) / fall
}
