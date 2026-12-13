//! sound/mood.ts: what the forest should sound like now, from what it is: the climate (season, time of day, weather,
//! wind), what the director does (the camera's story through the slice, or a journey to the next) and where the camera
//! is (in the soil, everything above is muffled). Pure: the sound eases its voices toward it.
use crate::climate::ClimateNow;
use crate::composer::Style;
use crate::director::Phase;
use crate::ease::smoothstep;
use crate::layers::fireflies::flies_out;
use crate::wind::{wind_at, BREEZE, GUST};

/// a mushroom coming up in view: seconds from now to it (a few either way), and who it is (a mushroom's life:
/// answered once)
#[derive(Clone, Debug, PartialEq)]
pub struct Bloom {
    pub id: String,
    pub at: f64,
}

/// what the sound reads of the forest, once a frame
pub struct Listening<'a> {
    pub climate: &'a ClimateNow,
    /// the director's phase, and what its camera does while the forest grows (story shot names, "hand", "still")
    pub phase: Phase,
    pub shot: &'a str,
    pub blooms: &'a [Bloom],
    /// the view's middle, its width (view units), the floor's height under it
    pub cam: [f64; 2],
    pub view_w: f64,
    pub floor_y: f64,
    /// the text names Christmas: its carols play while the year is in winter
    pub christmas: bool,
}

/// how strong the wind blows at the view's left and right edge (0 calm … 1 a full storm), how leafy the crowns are,
/// how dry their leaves, how much the twigs whistle and the trees creak
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WindNow {
    pub left: f64,
    pub right: f64,
    pub leafy: f64,
    pub dry: f64,
    pub whistle: f64,
    pub creak: f64,
}

/// how hard it rains, how wet the forest is, how leafy the crowns, how strongly the wind blows
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RainNow {
    pub rain: f64,
    pub wet: f64,
    pub leafy: f64,
    pub gust: f64,
}

/// how many crickets are out (the fireflies' night), how warm it is, how strongly the wind blows
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CricketsNow {
    pub out: f64,
    pub warm: f64,
    pub wind: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SoundMood {
    pub season: Style,
    /// what the piano plays: the season's music, or Christmas's in a Christmas text's winter
    pub style: Style,
    pub night: f64,
    /// the music's level, 0 … 1
    pub music: f64,
    /// the wind's (and what else is above ground) level: 1, more on a journey
    pub nature: f64,
    pub wind: WindNow,
    pub rain: RainNow,
    pub crickets: CricketsNow,
    /// 0 above ground … 1 deep in the soil: what is above comes through the earth, dull
    pub muffle: f64,
    /// snow swallowing the highs of everything
    pub hush: f64,
}

/// the composer's season at a point in the year (0 summer, 2 autumn's peak, 3 winter, from 3.5 spring): the turning
/// is autumn's already, the music changes before the leaves do
pub fn season_of_year(year: f64) -> Style {
    let y = year.rem_euclid(4.0);
    if y >= 3.5 {
        Style::Spring
    } else if y < 0.8 {
        Style::Summer
    } else if y < 2.7 {
        Style::Autumn
    } else {
        Style::Winter
    }
}

/// the crowns per season: how leafy (the rustle), how dry their leaves, how much bare twigs whistle
fn crowns(s: Style) -> (f64, f64, f64) {
    match s {
        Style::Autumn => (0.75, 0.85, 0.15),
        Style::Winter => (0.12, 1.0, 0.8),
        Style::Spring => (0.85, 0.0, 0.05),
        _ => (1.0, 0.0, 0.0),
    }
}

/// the music's level per shot of the camera's story: softly close to the hyphae, open when the mushroom comes up
fn shot_level(shot: &str) -> f64 {
    match shot {
        "follow" => 0.6,
        "net" => 0.75,
        "treasure" => 0.9,
        _ => 1.0,
    }
}
fn phase_level(p: Phase) -> f64 {
    if p == Phase::Landing {
        0.7
    } else {
        1.0
    }
}
/// a mushroom coming up in view: the music leans in over the seconds before and settles after
const LEAN: f64 = 0.2;
const LEAN_BEFORE: f64 = 3.5;
const LEAN_AFTER: f64 = 1.5;
/// on a journey the wind comes up a little: the camera flies through it
const JOURNEY_WIND: f64 = 1.1;
/// how warm a night is by the year: the crickets sing slower as it cools
const WARM_SPRING: [f64; 2] = [3.4, 3.9];
const WARM_TURN: [f64; 2] = [0.5, 1.3];
/// how far under the floor the camera's middle has to be for everything above to be muffled wholly
const MUFFLE_DEPTH: f64 = 220.0;

fn clamp01(x: f64) -> f64 {
    x.clamp(0.0, 1.0)
}

pub fn mood_of(l: &Listening) -> SoundMood {
    let now = l.climate;
    let c = &now.c;
    let season = season_of_year(c.year);
    let (leafy, dry, whistle) = crowns(season);
    let storm = c.weather.storm;
    // the wind where the view's edges are: a gust rolling through crosses the stereo field
    let strength = |x: f64| clamp01(wind_at(now, x).abs() / (BREEZE + GUST));
    let wind = WindNow {
        left: strength(l.cam[0] - l.view_w / 2.0),
        right: strength(l.cam[0] + l.view_w / 2.0),
        leafy,
        dry,
        whistle: clamp01(whistle + 0.4 * storm),
        creak: clamp01(0.25 + 0.75 * storm),
    };
    let story = if l.phase == Phase::Growing { shot_level(l.shot) } else { phase_level(l.phase) };
    // the nearest mushroom's moment: rising to it (eased), dying away after
    let mut lean: f64 = 0.0;
    for b in l.blooms {
        let u = if b.at > 0.0 { clamp01(1.0 - b.at / LEAN_BEFORE) } else { (b.at / LEAN_AFTER).exp() };
        lean = lean.max(if b.at > 0.0 { u * u * (3.0 - 2.0 * u) } else { u });
    }
    // rain and storms take the piano back, it never stops
    let weather = (1.0 - 0.35 * c.rain) * (1.0 - 0.4 * storm);
    let gust = (wind.left + wind.right) / 2.0;
    SoundMood {
        season,
        style: if l.christmas && season == Style::Winter { Style::Christmas } else { season },
        night: clamp01(c.night),
        music: story * weather * (1.0 + LEAN * lean),
        rain: RainNow { rain: c.rain, wet: now.wet, leafy, gust },
        // the crickets sing when the fireflies are out
        crickets: CricketsNow {
            out: flies_out(now),
            warm: if c.year >= 3.0 { smoothstep(WARM_SPRING[0], WARM_SPRING[1], c.year) } else { 1.0 - smoothstep(WARM_TURN[0], WARM_TURN[1], c.year) },
            wind: gust,
        },
        nature: if l.phase == Phase::Growing { 1.0 } else { JOURNEY_WIND },
        wind,
        muffle: clamp01((l.floor_y - l.cam[1]) / MUFFLE_DEPTH),
        hush: clamp01(0.6 * c.snow + 0.25 * now.pack),
    }
}
