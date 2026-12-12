//! climate.ts: the season, the time of day, the sun, the wind and the weather, and the small simulation that moves
//! them: the state (year, day, weather, chill, seed) and the values derived from it, a ClimateNow stepped every frame
//! toward the text's goal, the air's colours composed from it in stages. Ported to the number: tests/world.rs holds it
//! to the TS for several texts and five minutes of steps.
use crate::lexicon::{Effect, Words};
use crate::rng::Mulberry32;
use crate::wind::{step_wind, CALM_WIND};

pub type Rgb = [f64; 3];

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Weather {
    pub cloud: f64,
    pub fall: f64,
    pub snows: bool,
    pub storm: f64,
    pub fog: f64,
    pub mist: f64,
    pub dir: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Sun {
    pub strength: f64,
    pub slant: f64,
    pub warmth: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Wind {
    pub breeze: f64,
    pub gust: f64,
    pub dir: f64,
}

/// a climate: its state and the values derived from it
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Climate {
    pub year: f64,
    pub day: f64,
    pub weather: Weather,
    pub cold: f64,
    pub seed: u32,
    pub season: f64,
    pub night: f64,
    pub sun: Sun,
    pub wind: Wind,
    pub rain: f64,
    pub snow: f64,
    pub fog: f64,
    pub cloud: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aim {
    pub year: f64,
    pub day: f64,
    pub cold: f64,
    pub weather: Weather,
}

/// a push's weather: what it leaves out follows the sky
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PushWeather {
    pub cloud: Option<f64>,
    pub fall: Option<f64>,
    pub snows: Option<bool>,
    pub storm: Option<f64>,
    pub fog: Option<f64>,
    pub mist: Option<f64>,
    pub dir: Option<f64>,
}

pub struct ClimatePush {
    pub weather: PushWeather,
    pub weight: f64,
    pub ease: Option<f64>,
}

/// what the forest has come to so far (climate.ts ClimateNow): the climate, and what the weather leaves
#[derive(Clone, Debug, PartialEq)]
pub struct ClimateNow {
    pub c: Climate,
    pub wet: f64,
    pub soak: f64,
    pub pack: f64,
    pub wind_time: f64,
    pub wind_drift: f64,
    pub aim: Aim,
    pub easing: bool,
    pub spell: Weather,
    pub spell_left: f64,
    /// mulberry32's state, as JS keeps it (an int32's bits)
    pub rng: u32,
    pub pushed: f64,
    pub push_weather: PushWeather,
    pub push_ease: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct ClimateRates {
    pub day: f64,
    pub year: f64,
    pub weather: f64,
    pub wet: f64,
    pub soak: f64,
    pub pack: f64,
}

pub const RATES: ClimateRates = ClimateRates { day: 0.0, year: 0.0, weather: 0.0, wet: 0.0, soak: 0.0, pack: 0.0 };
pub const CLOCK_DAY: f64 = 5.0;
pub const CLOCK_SPELL: f64 = 40.0;
pub const CLIMATE_RATES: ClimateRates =
    ClimateRates { day: 1.0 / (CLOCK_DAY * 60.0), year: 0.0, weather: 1.0 / CLOCK_SPELL, wet: 0.2, soak: 0.05, pack: 0.1 };
pub const JOURNEY_SEASON: f64 = 0.5;

pub const TIME_NIGHT: f64 = 0.0;
pub const TIME_DUSK: f64 = 0.76;
pub const TIME_MORNING: f64 = 0.3;
pub const TIME_NOON: f64 = 0.5;
pub const AFTERNOON: f64 = 0.58;
pub const YEAR_SPRING: f64 = 3.75;
pub const YEAR_SUMMER: f64 = 0.0;
pub const YEAR_AUTUMN: f64 = 2.0;
pub const YEAR_WINTER: f64 = 3.0;
const SPRING_GREEN: f64 = 3.5;
const WINTER_FROM: f64 = 2.5;
const NAMED: f64 = 0.4;
const CLOUDED: f64 = 0.8;
const OVERCAST: f64 = 0.9;
const STORM_FALL: f64 = 0.85;
const STORM_WIND: (f64, f64) = (0.6, 0.5);
const HOLD: f64 = 0.15;
const SOAK_DEPTH: f64 = 240.0;
const EASE: f64 = 0.7;
pub const PUSH_EASE: f64 = 1.5;
const SETTLE: f64 = 1e-3;
const TURN: f64 = 0.15;

/// the air's colours every shader shares (env.glsl)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Air {
    pub sky_high: Rgb,
    pub sky_low: Rgb,
    pub light: Rgb,
    pub tint: Rgb,
    pub deep: Rgb,
}

impl Air {
    fn parts_mut(&mut self) -> [&mut Rgb; 5] {
        [&mut self.sky_high, &mut self.sky_low, &mut self.light, &mut self.tint, &mut self.deep]
    }
    fn parts(&self) -> [&Rgb; 5] {
        [&self.sky_high, &self.sky_low, &self.light, &self.tint, &self.deep]
    }
}

pub const AIR: Air = Air {
    sky_high: [0.33, 0.37, 0.3],
    sky_low: [0.7, 0.71, 0.6],
    light: [1.0, 0.93, 0.78],
    tint: [1.0, 0.98, 0.94],
    deep: [0.035, 0.03, 0.025],
};
pub const MOON: Rgb = [0.34, 0.42, 0.6];

const NIGHT_AIR: Air = Air { sky_high: [0.1, 0.13, 0.2], sky_low: [0.035, 0.045, 0.075], light: [0.35, 0.45, 0.7], tint: AIR.tint, deep: [0.02, 0.024, 0.034] };
const DAWN_AIR: Air = Air { sky_high: [0.16, 0.17, 0.26], sky_low: [0.38, 0.32, 0.36], light: [0.95, 0.62, 0.5], tint: [1.0, 0.9, 0.86], deep: [0.012, 0.012, 0.016] };
const MORNING_AIR: Air = Air { sky_high: [0.3, 0.36, 0.36], sky_low: [0.74, 0.77, 0.74], light: [1.0, 0.95, 0.86], tint: [0.98, 0.98, 1.0], deep: AIR.deep };
const LATE_AIR: Air = Air { sky_high: [0.34, 0.32, 0.2], sky_low: [0.82, 0.7, 0.46], light: [1.0, 0.82, 0.5], tint: [1.05, 0.95, 0.8], deep: AIR.deep };
const DUSK_AIR: Air = Air { sky_high: [0.16, 0.15, 0.22], sky_low: [0.62, 0.4, 0.28], light: [1.0, 0.6, 0.32], tint: [1.05, 0.82, 0.65], deep: [0.02, 0.016, 0.014] };
const BLUE_AIR: Air = Air { sky_high: [0.08, 0.1, 0.18], sky_low: [0.12, 0.13, 0.2], light: [0.4, 0.45, 0.7], tint: AIR.tint, deep: [0.006, 0.006, 0.01] };

/// a moment of the day: how dark, the key light, the morning's mist, and the air it mixes in (by `mix`)
pub struct DayKey {
    pub at: f64,
    pub night: f64,
    pub strength: f64,
    pub slant: f64,
    pub warmth: f64,
    pub mist: f64,
    pub air: Air,
    pub mix: f64,
}

#[rustfmt::skip]
pub const DAY: [DayKey; 9] = [
    DayKey { at: 0.0, night: 1.0, strength: 0.25, slant: 0.2, warmth: 0.0, mist: 0.0, air: NIGHT_AIR, mix: 1.0 },
    DayKey { at: 0.21, night: 0.75, strength: 0.2, slant: -1.2, warmth: 0.6, mist: 0.5, air: DAWN_AIR, mix: 0.9 },
    DayKey { at: TIME_MORNING, night: 0.12, strength: 0.7, slant: -0.8, warmth: 0.15, mist: 0.6, air: MORNING_AIR, mix: 0.4 },
    DayKey { at: 0.4, night: 0.0, strength: 0.95, slant: -0.35, warmth: 0.1, mist: 0.0, air: AIR, mix: 0.1 },
    DayKey { at: TIME_NOON, night: 0.0, strength: 1.0, slant: 0.1, warmth: 0.0, mist: 0.0, air: AIR, mix: 0.0 },
    DayKey { at: AFTERNOON, night: 0.0, strength: 1.0, slant: 0.35, warmth: 0.3, mist: 0.0, air: AIR, mix: 0.0 },
    DayKey { at: 0.7, night: 0.1, strength: 0.85, slant: 0.8, warmth: 0.6, mist: 0.0, air: LATE_AIR, mix: 0.3 },
    DayKey { at: TIME_DUSK, night: 0.55, strength: 0.5, slant: 1.2, warmth: 1.0, mist: 0.0, air: DUSK_AIR, mix: 0.8 },
    DayKey { at: 0.86, night: 0.9, strength: 0.3, slant: 0.6, warmth: 0.3, mist: 0.0, air: BLUE_AIR, mix: 1.0 },
];

const SUMMER_AIR: Air = Air { sky_high: [0.2, 0.26, 0.14], sky_low: [0.62, 0.69, 0.43], light: [0.92, 0.95, 0.64], tint: [1.0, 1.0, 0.9], deep: AIR.deep };
const TURNING_AIR: Air = Air { sky_high: [0.32, 0.29, 0.15], sky_low: [0.78, 0.68, 0.41], light: [0.98, 0.86, 0.54], tint: [1.03, 0.97, 0.84], deep: AIR.deep };
const AUTUMN_AIR: Air = Air { sky_high: [0.4, 0.28, 0.16], sky_low: [0.8, 0.6, 0.37], light: [0.97, 0.76, 0.47], tint: [1.05, 0.95, 0.8], deep: AIR.deep };
const WINTER_AIR: Air = Air { sky_high: [0.23, 0.25, 0.29], sky_low: [0.64, 0.67, 0.7], light: [0.92, 0.91, 0.86], tint: [0.96, 0.98, 1.02], deep: AIR.deep };
const SPRING_CHILL: f64 = 1.0 / 3.0;

fn between(a: &Air, b: &Air, f: f64) -> Air {
    let mut out = AIR;
    lerp_air(&mut out, a, b, f);
    out
}

/// the season's air, keyed around the year
fn season_air() -> [(f64, Air); 5] {
    [
        (YEAR_SUMMER, SUMMER_AIR),
        (1.0, TURNING_AIR),
        (YEAR_AUTUMN, AUTUMN_AIR),
        (YEAR_WINTER, WINTER_AIR),
        (YEAR_SPRING, between(&SUMMER_AIR, &WINTER_AIR, SPRING_CHILL)),
    ]
}

pub struct Overcast {
    pub grey: f64,
    pub sky: f64,
    pub light: f64,
    pub tint: f64,
}
pub const OVERCAST_CLOUD: Overcast = Overcast { grey: 0.55, sky: 0.94, light: 0.65, tint: 0.9 };
pub const OVERCAST_RAIN: Overcast = Overcast { grey: 0.5, sky: 0.92, light: 0.85, tint: 0.94 };
pub const OVERCAST_SNOW: Overcast = Overcast { grey: 0.6, sky: 1.35, light: 0.95, tint: 1.03 };
pub const OVERCAST_GREY: Rgb = [0.94, 0.98, 1.04];

fn overcast(air: &mut Air, o: &Overcast, w: f64) {
    if w <= 0.0 {
        return;
    }
    let parts: [(&mut Rgb, f64); 4] = [(&mut air.sky_high, o.sky), (&mut air.sky_low, o.sky), (&mut air.light, o.light), (&mut air.tint, o.tint)];
    for (c, dim) in parts {
        let l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        let f = 1.0 - (1.0 - dim) * w;
        for i in 0..3 {
            let v = (c[i] + (l * OVERCAST_GREY[i] - c[i]) * o.grey * w) * f;
            c[i] = if f > 1.0 { v.min(1.0) } else { v };
        }
    }
}

pub const FOG_AIR: Air = Air { sky_high: [0.6, 0.62, 0.56], sky_low: [0.82, 0.81, 0.72], light: [0.93, 0.92, 0.86], tint: [0.94, 0.95, 0.95], deep: AIR.deep };
pub const FOG_THICK: f64 = 0.35;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Spell {
    Clear,
    Cloud,
    Fog,
    Fall,
    Storm,
}

/// in the order of climate.ts's object keys: pick() walks them so
const SPELL_ORDER: [Spell; 5] = [Spell::Clear, Spell::Cloud, Spell::Fog, Spell::Fall, Spell::Storm];

fn spell_weather(s: Spell) -> Weather {
    let w = |cloud, fall, storm, fog, mist| Weather { cloud, fall, snows: false, storm, fog, mist, dir: 0.0 };
    match s {
        Spell::Clear => w(0.0, 0.0, 0.0, 0.0, 1.0),
        Spell::Cloud => w(0.85, 0.0, 0.0, 0.0, 0.5),
        Spell::Fog => w(0.8, 0.0, 0.0, 0.75, 1.0),
        Spell::Fall => w(0.9, 0.6, 0.0, 0.0, 0.3),
        Spell::Storm => w(1.0, 0.95, 0.9, 0.0, 0.0),
    }
}

fn spell_length_of(s: Spell) -> f64 {
    match s {
        Spell::Clear => 1.4,
        Spell::Cloud => 1.0,
        Spell::Fog => 0.6,
        Spell::Fall => 0.8,
        Spell::Storm => 0.35,
    }
}

/// from each spell, how likely each next one is, in SPELL_ORDER
fn next_weights(s: Spell) -> [f64; 5] {
    match s {
        Spell::Clear => [0.0, 5.0, 2.0, 1.0, 0.3],
        Spell::Cloud => [4.0, 0.0, 1.0, 4.0, 1.0],
        Spell::Fog => [4.0, 3.0, 0.0, 1.0, 0.0],
        Spell::Fall => [1.0, 4.0, 1.0, 0.0, 1.5],
        Spell::Storm => [1.0, 3.0, 0.0, 3.0, 0.0],
    }
}

/// the segment of a keyed table around x: keys i and j, f of the way
fn seek(ats: &[f64], period: f64, x: f64) -> (usize, usize, f64) {
    let mut i = ats.len() - 1;
    while i > 0 && ats[i] > x {
        i -= 1;
    }
    let j = (i + 1) % ats.len();
    let a = ats[i];
    let b = if j == 0 { period } else { ats[j] };
    (i, j, (x - a) / (b - a))
}

fn day_ats() -> [f64; 9] {
    DAY.each_ref().map(|k| k.at)
}

pub fn season_of(year: f64) -> f64 {
    if year < SPRING_GREEN {
        year.min(3.0)
    } else {
        0.0
    }
}

fn snowy(year: f64) -> bool {
    season_of(year) >= WINTER_FROM
}

/// a climate standing in this state, its values derived
pub fn climate(year: f64, day: f64, weather: Weather, cold: f64, seed: u32) -> Climate {
    let mut c = Climate {
        year,
        day,
        weather,
        cold,
        seed,
        season: 0.0,
        night: 0.0,
        sun: Sun { strength: 0.0, slant: 0.0, warmth: 0.0 },
        wind: Wind { breeze: 0.0, gust: 0.0, dir: 0.0 },
        rain: 0.0,
        snow: 0.0,
        fog: 0.0,
        cloud: 0.0,
    };
    derive(&mut c, &weather);
    c
}

/// a still, dry summer afternoon
pub fn calm() -> Climate {
    let mut w = spell_weather(Spell::Clear);
    w.dir = 1.0;
    climate(YEAR_SUMMER, AFTERNOON, w, 0.0, 0)
}

/// the climate a text starts in, `season` the crown's; `seed_draw` the first number of the text's 'climate' stream
pub fn read_climate(words: &Words, seed_draw: f64, season: f64) -> Climate {
    let count = |e| words.count(e);
    let level = |e| if words.has(e) { NAMED + (1.0 - NAMED) * words.strength(e) } else { 0.0 };
    let mut day = AFTERNOON;
    let mut most = 0;
    for (e, at) in [(Effect::Night, TIME_NIGHT), (Effect::Dusk, TIME_DUSK), (Effect::Morning, TIME_MORNING), (Effect::Noon, TIME_NOON)] {
        if count(e) > most {
            most = count(e);
            day = at;
        }
    }
    let mut year = season;
    most = 0;
    for (e, at) in [(Effect::Spring, YEAR_SPRING), (Effect::Summer, YEAR_SUMMER), (Effect::Autumn, YEAR_AUTUMN), (Effect::Winter, YEAR_WINTER)] {
        if count(e) > 0 && count(e) >= most {
            most = count(e);
            year = at;
        }
    }
    if most == 0 && (words.has(Effect::Snow) || words.has(Effect::Cold) || words.has(Effect::Christmas)) {
        year = YEAR_WINTER;
    }
    let cold = level(Effect::Cold);
    let storm = level(Effect::Storm);
    // `storm && …`: 0 stays 0
    let storm_fall = if storm != 0.0 { STORM_FALL + (1.0 - STORM_FALL) * words.strength(Effect::Storm) } else { storm };
    let fall = level(Effect::Rain).max(level(Effect::Snow)).max(storm_fall);
    let mut named = -1.0f64;
    for e in [Effect::Cloud, Effect::Fog, Effect::Rain, Effect::Storm, Effect::Snow] {
        if words.has(e) {
            named = named.max(words.strength(e));
        }
    }
    let seed = (seed_draw * 4294967296.0).floor() as u32;
    let weather = Weather {
        cloud: if named < 0.0 { 0.0 } else { CLOUDED + (1.0 - CLOUDED) * named },
        fall,
        snows: fall > 0.0 && (words.has(Effect::Snow) || snowy(year)),
        storm,
        fog: level(Effect::Fog),
        mist: if words.has(Effect::Clear) || words.has(Effect::Sun) || words.has(Effect::Noon) { 0.0 } else { 1.0 },
        dir: if seed & 1 == 1 { -1.0 } else { 1.0 },
    };
    climate(year, day, weather, cold, seed)
}

fn derive(c: &mut Climate, w: &Weather) {
    c.season = season_of(c.year);
    let (i, j, f) = seek(&day_ats(), 1.0, c.day);
    let (a, b) = (&DAY[i], &DAY[j]);
    c.night = lerp(a.night, b.night, f);
    c.sun.strength = lerp(a.strength, b.strength, f) * (1.0 - OVERCAST * w.cloud);
    c.sun.slant = lerp(a.slant, b.slant, f);
    c.sun.warmth = lerp(a.warmth, b.warmth, f) * (1.0 - w.cloud);
    c.wind.breeze = CALM_WIND.0 + STORM_WIND.0 * w.storm;
    c.wind.gust = (CALM_WIND.1 + STORM_WIND.1 * w.storm).min(1.0);
    c.wind.dir = w.dir;
    c.rain = if w.snows { 0.0 } else { w.fall };
    c.snow = if w.snows { w.fall } else { 0.0 };
    c.fog = w.fog.max(lerp(a.mist, b.mist, f) * w.mist);
    c.cloud = w.cloud;
}

fn wet_level(c: &Climate) -> f64 {
    if c.rain > 0.0 {
        0.5 + 0.5 * c.rain
    } else {
        0.0
    }
}

fn pack_level(now: &ClimateNow) -> f64 {
    if now.c.snow > HOLD {
        return now.pack.max(0.5 + 0.5 * now.c.snow);
    }
    if now.c.rain > 0.0 || !snowy(now.c.year) {
        0.0
    } else {
        now.pack
    }
}

/// a ClimateNow standing at `c` already, what its weather leaves lying already
pub fn settled(c: &Climate) -> ClimateNow {
    let mut now = ClimateNow {
        c: *c,
        wet: wet_level(c),
        soak: c.rain * SOAK_DEPTH,
        pack: if c.snow > 0.0 { 0.5 + 0.5 * c.snow } else { 0.0 },
        wind_time: 0.0,
        wind_drift: 0.0,
        aim: Aim { year: c.year, day: c.day, cold: c.cold, weather: c.weather },
        easing: false,
        spell: c.weather,
        spell_left: f64::INFINITY,
        rng: c.seed,
        pushed: 0.0,
        push_weather: PushWeather::default(),
        push_ease: PUSH_EASE,
    };
    let w = now.c.weather;
    derive(&mut now.c, &w);
    now
}

/// `now` dt seconds on: toward `goal` if it is a new one, else the simulation runs on at `rates`
pub fn step_climate(now: &mut ClimateNow, goal: &Climate, dt: f64, gentle: bool, rates: &ClimateRates, push: Option<&ClimatePush>) {
    if !same_aim(&now.aim, goal) {
        retarget(now, goal);
    }
    if let Some(p) = push {
        now.push_weather = p.weather;
        now.push_ease = p.ease.unwrap_or(PUSH_EASE);
    }
    let weight = push.map(|p| p.weight).unwrap_or(0.0);
    if gentle {
        if now.easing {
            arrive(now);
        }
        now.pushed = weight;
        felt(now);
        if rates.wet > 0.0 {
            now.wet = wet_level(&now.c);
        }
        if rates.soak > 0.0 {
            now.soak = now.c.rain * SOAK_DEPTH;
        }
        if rates.pack > 0.0 {
            now.pack = pack_level(now);
        }
        return;
    }
    if now.easing {
        ease(now, dt);
    } else {
        run(now, dt, rates);
    }
    now.pushed = approach(now.pushed, weight, 1.0 - (-dt / now.push_ease).exp());
    felt(now);
    now.wet = approach(now.wet, wet_level(&now.c), 1.0 - (-rates.wet * dt).exp());
    now.soak = approach(now.soak, now.c.rain * SOAK_DEPTH, 1.0 - (-rates.soak * dt).exp());
    now.pack = approach(now.pack, pack_level(now), 1.0 - (-rates.pack * dt).exp());
    step_wind(now, dt);
}

/// on to a new slice of forest: everything carries over; a re-target under way arrives
pub fn enter_slice(now: &mut ClimateNow) {
    if now.easing {
        arrive(now);
    }
    felt(now);
}

pub fn set_clock(now: &mut ClimateNow, day: Option<f64>, year: Option<f64>) {
    if now.easing {
        arrive(now);
    }
    if let Some(d) = day {
        now.c.day = wrap(d, 1.0);
    }
    if let Some(y) = year {
        now.c.year = wrap(y, 4.0);
    }
    felt(now);
}

pub fn pass_year(now: &mut ClimateNow, seasons: f64) {
    if now.easing {
        arrive(now);
    }
    let y = now.c.year + seasons;
    to_year(now, y);
    felt(now);
}

/// an edit's journey: `share` of the way from `from` to `to` (settled), the day and the year the shorter way round
pub fn travel_climate(now: &mut ClimateNow, from: &ClimateNow, to: &ClimateNow, share: f64) {
    let k = share.clamp(0.0, 1.0);
    now.c.day = wrap(from.c.day + shortest(to.c.day - from.c.day, 1.0) * k, 1.0);
    now.c.year = wrap(from.c.year + shortest(to.c.year - from.c.year, 4.0) * k, 4.0);
    now.c.cold = lerp(from.c.cold, to.c.cold, k);
    let (a, b) = (from.c.weather, to.c.weather);
    let w = &mut now.c.weather;
    if a.snows == b.snows {
        w.fall = lerp(a.fall, b.fall, k);
        w.snows = b.snows;
    } else if k < 0.5 {
        w.fall = a.fall * (1.0 - 2.0 * k);
        w.snows = a.snows;
    } else {
        w.fall = b.fall * (2.0 * k - 1.0);
        w.snows = b.snows;
    }
    w.cloud = lerp(a.cloud, b.cloud, k);
    w.storm = lerp(a.storm, b.storm, k);
    w.fog = lerp(a.fog, b.fog, k);
    w.mist = lerp(a.mist, b.mist, k);
    w.dir = lerp(a.dir, b.dir, k);
    now.wet = lerp(from.wet, to.wet, k);
    now.soak = lerp(from.soak, to.soak, k);
    now.pack = lerp(from.pack, to.pack, k);
    now.aim = to.aim;
    now.spell = to.spell;
    now.spell_left = f64::INFINITY;
    now.c.seed = to.c.seed;
    now.rng = to.rng;
    now.easing = false;
    felt(now);
}

/// the live climate as a new slice's world reads it, `seasons` on
pub fn climate_of(now: &ClimateNow, seasons: f64) -> Climate {
    climate(wrap(now.c.year + seasons, 4.0), now.c.day, now.c.weather, now.c.cold, now.c.seed)
}

fn same_aim(aim: &Aim, goal: &Climate) -> bool {
    let (a, b) = (&aim.weather, &goal.weather);
    aim.year == goal.year
        && aim.day == goal.day
        && aim.cold == goal.cold
        && a.cloud == b.cloud
        && a.fall == b.fall
        && a.snows == b.snows
        && a.storm == b.storm
        && a.fog == b.fog
        && a.mist == b.mist
}

fn retarget(now: &mut ClimateNow, goal: &Climate) {
    now.aim = Aim { year: goal.year, day: goal.day, cold: goal.cold, weather: goal.weather };
    now.spell = goal.weather;
    now.spell_left = f64::INFINITY;
    now.c.seed = goal.seed;
    now.rng = goal.seed;
    now.easing = true;
}

fn arrive(now: &mut ClimateNow) {
    now.c.year = now.aim.year;
    now.c.day = now.aim.day;
    now.c.cold = now.aim.cold;
    now.c.weather = now.spell;
    now.easing = false;
}

fn ease(now: &mut ClimateNow, dt: f64) {
    let k = 1.0 - (-dt / EASE).exp();
    let day = wrap(now.aim.day - now.c.day, 1.0);
    let year = wrap(now.aim.year - now.c.year, 4.0);
    now.c.day = wrap(now.c.day + day * k, 1.0);
    now.c.year = wrap(now.c.year + year * k, 4.0);
    now.c.cold = approach(now.c.cold, now.aim.cold, k);
    let spell = now.spell;
    let left = turn(&mut now.c.weather, &spell, k);
    let there = |d: f64, period: f64| d < SETTLE || d > period - SETTLE;
    if there(day * (1.0 - k), 1.0) && there(year * (1.0 - k), 4.0) && now.c.cold == now.aim.cold && left < SETTLE {
        arrive(now);
    }
}

fn run(now: &mut ClimateNow, dt: f64, rates: &ClimateRates) {
    now.c.day = wrap(now.c.day + rates.day * dt, 1.0);
    let y = now.c.year + rates.year * dt;
    to_year(now, y);
    if rates.weather <= 0.0 {
        return;
    }
    if now.spell_left == f64::INFINITY {
        now.spell_left = spell_length(now, rates);
    }
    now.spell_left -= dt;
    if now.spell_left <= 0.0 {
        let u = rand(now);
        let next = pick(&next_weights(spell_of(&now.spell)), u);
        // Object.assign(spell, SPELLS[next]): every field but the direction
        let s = spell_weather(next);
        let dir = now.spell.dir;
        now.spell = Weather { dir, ..s };
        now.spell.snows = now.spell.fall > 0.0 && snowy(now.c.year);
        now.spell_left = spell_length(now, rates);
    }
    let spell = now.spell;
    turn(&mut now.c.weather, &spell, 1.0 - ((-dt * rates.weather) / TURN).exp());
}

fn to_year(now: &mut ClimateNow, year: f64) {
    let wintry = snowy(now.c.year);
    now.c.year = wrap(year, 4.0);
    if now.spell.fall > 0.0 && snowy(now.c.year) != wintry {
        now.spell.snows = !wintry;
    }
}

fn spell_length(now: &mut ClimateNow, rates: &ClimateRates) -> f64 {
    let u = rand(now);
    (-(1.0 - u).ln() / rates.weather) * spell_length_of(spell_of(&now.spell))
}

fn spell_of(w: &Weather) -> Spell {
    if w.storm > 0.0 {
        Spell::Storm
    } else if w.fall > 0.0 {
        Spell::Fall
    } else if w.fog > 0.0 {
        Spell::Fog
    } else if w.cloud > 0.0 {
        Spell::Cloud
    } else {
        Spell::Clear
    }
}

fn pick(weights: &[f64; 5], u: f64) -> Spell {
    let mut sum = 0.0;
    for w in weights {
        sum += w;
    }
    let mut at = u * sum;
    for (k, w) in SPELL_ORDER.iter().zip(weights) {
        at -= w;
        if at < 0.0 {
            return *k;
        }
    }
    SPELL_ORDER[4]
}

fn rand(now: &mut ClimateNow) -> f64 {
    let u = Mulberry32::new(now.rng).next();
    now.rng = now.rng.wrapping_add(0x6d2b79f5);
    u
}

fn turn(w: &mut Weather, to: &Weather, k: f64) -> f64 {
    let mut left: f64 = 0.0;
    if w.snows != to.snows {
        if w.fall > 0.0 {
            w.fall = approach(w.fall, 0.0, k);
            left = 1.0;
        }
        if w.fall == 0.0 {
            w.snows = to.snows;
        }
    }
    if w.snows == to.snows {
        w.fall = approach(w.fall, to.fall, k);
    }
    w.cloud = approach(w.cloud, to.cloud, k);
    w.storm = approach(w.storm, to.storm, k);
    w.fog = approach(w.fog, to.fog, k);
    w.mist = approach(w.mist, to.mist, k);
    w.dir = approach(w.dir, to.dir, k);
    left.max((to.fall - w.fall).abs())
        .max((to.cloud - w.cloud).abs())
        .max((to.storm - w.storm).abs())
        .max((to.fog - w.fog).abs())
        .max((to.mist - w.mist).abs())
        .max((to.dir - w.dir).abs())
}

fn approach(x: f64, y: f64, k: f64) -> f64 {
    let v = x + (y - x) * k;
    if (y - v).abs() < SETTLE {
        y
    } else {
        v
    }
}

fn felt(now: &mut ClimateNow) {
    let p = now.pushed;
    let w = now.c.weather;
    if p <= 0.0 {
        derive(&mut now.c, &w);
        return;
    }
    let to = now.push_weather;
    let fall = to.fall.unwrap_or(w.fall);
    let snows = to.snows.unwrap_or(w.snows);
    let felt = Weather {
        cloud: lerp(w.cloud, to.cloud.unwrap_or(w.cloud), p),
        storm: lerp(w.storm, to.storm.unwrap_or(w.storm), p),
        fog: lerp(w.fog, to.fog.unwrap_or(w.fog), p),
        mist: lerp(w.mist, to.mist.unwrap_or(w.mist), p),
        dir: lerp(w.dir, to.dir.unwrap_or(w.dir), p),
        fall: if snows == w.snows {
            lerp(w.fall, fall, p)
        } else if p < 0.5 {
            w.fall * (1.0 - 2.0 * p)
        } else {
            fall * (2.0 * p - 1.0)
        },
        snows: if snows == w.snows || p < 0.5 { w.snows } else { snows },
    };
    derive(&mut now.c, &felt);
}

fn lerp(a: f64, b: f64, f: f64) -> f64 {
    a + (b - a) * f
}

fn wrap(x: f64, period: f64) -> f64 {
    x - (x / period).floor() * period
}

fn shortest(d: f64, period: f64) -> f64 {
    wrap(d + period / 2.0, period) - period / 2.0
}

fn lerp_air(out: &mut Air, a: &Air, b: &Air, f: f64) {
    for ((o, x), y) in out.parts_mut().into_iter().zip(a.parts()).zip(b.parts()) {
        for i in 0..3 {
            o[i] = lerp(x[i], y[i], f);
        }
    }
}

fn mix_air(out: &mut Air, to: &Air, w: f64) {
    if w <= 0.0 {
        return;
    }
    for (o, t) in out.parts_mut().into_iter().zip(to.parts()) {
        for i in 0..3 {
            o[i] += (t[i] - o[i]) * w;
        }
    }
}

/// the air for `now`: the season's, turned by the time of day, greyed by cloud, rain and snow, paled by fog
pub fn air_of(now: &ClimateNow) -> Air {
    let mut air = AIR;
    let seasons = season_air();
    let ats = seasons.each_ref().map(|s| s.0);
    let (i, j, f) = seek(&ats, 4.0, now.c.year);
    lerp_air(&mut air, &seasons[i].1, &seasons[j].1, f);
    let (i, j, f) = seek(&day_ats(), 1.0, now.c.day);
    let mut day_air = AIR;
    lerp_air(&mut day_air, &DAY[i].air, &DAY[j].air, f);
    mix_air(&mut air, &day_air, lerp(DAY[i].mix, DAY[j].mix, f));
    overcast(&mut air, &OVERCAST_CLOUD, now.c.cloud);
    overcast(&mut air, &OVERCAST_RAIN, now.c.rain);
    overcast(&mut air, &OVERCAST_SNOW, now.c.snow);
    mix_air(&mut air, &FOG_AIR, FOG_THICK * now.c.fog);
    air
}

/// where the key light comes from, a unit vector toward it
pub fn sun_dir(slant: f64) -> [f64; 2] {
    let l = slant.hypot(1.0);
    [-slant / l, 1.0 / l]
}

/// whether `now` brings any weather to the surfaces: the frame then draws with the lit programs' weather twins
pub fn weathered(now: &ClimateNow) -> bool {
    now.c.night > 0.0 || now.wet > 0.0 || now.pack > 0.0
}

/// the shared uniforms the climate fills (litOf, windOf, airOf, uMoon), by name
pub fn uniforms(now: &ClimateNow) -> Vec<(&'static str, Vec<f64>)> {
    let air = air_of(now);
    vec![
        ("uSkyHigh", air.sky_high.to_vec()),
        ("uSkyLow", air.sky_low.to_vec()),
        ("uLight", air.light.to_vec()),
        ("uTint", air.tint.to_vec()),
        ("uDeep", air.deep.to_vec()),
        ("uMoon", MOON.to_vec()),
        ("uNight", vec![now.c.night]),
        ("uWet", vec![now.wet]),
        ("uSoak", vec![now.soak]),
        ("uPack", vec![now.pack]),
        ("uSunStrength", vec![now.c.sun.strength]),
        ("uSunDir", sun_dir(now.c.sun.slant).to_vec()),
        ("uSunWarmth", vec![now.c.sun.warmth]),
        ("uFog", vec![now.c.fog]),
        ("uWindTime", vec![now.wind_time]),
        ("uWindDir", vec![now.c.wind.dir]),
        ("uWindBreeze", vec![now.c.wind.breeze]),
        ("uWindGust", vec![now.c.wind.gust]),
        ("uWindDrift", vec![now.wind_drift]),
    ]
}
