//! sound/composer.ts: MYCELIUM_'s piano music, composed as it plays: one bar at a time, from a seed, so the same text
//! and moment always play the same music and nothing loops. In the manner of quiet piano records: the left hand breaks
//! open chords (root, fifth, ninth, tenth), the right hand plays a short tune that comes back varied, the pedal changes
//! with each chord, and phrases breathe at their ends. Pure: it only says what to play (beats, MIDI notes,
//! velocities); the music schedules it on the piano.
//!
//! The music changes on three scales, so it never sits still for long:
//!   bar      the left hand's figure is redrawn now and then within its family, a passing note in the bass leads
//!            into the next chord, voicings change colour
//!   phrase   eight bars over four chords, twice; the tune: a two-bar motif (A), the same a step lower (A'), higher
//!            and louder (A''), then a cadence
//!   song     four phrases, A A B A: B its own progression, its own figure, its own motif, higher; the last A the
//!            first one varied. Then a new song, new material in the same key
//! The season picks the mode, the progressions, the figures, the tempo and the register; night makes any season
//! slower, lower, softer, calmer. A new season or time of day is taken at the next phrase.
//!
//! Christmas is a style of its own: carols. Bright major, 3/4 or 4/4, the carols' chords from outside the key, long
//! notes now and then doubled an octave up like bells; every other song or so quotes an old carol (public domain) as
//! its A. Every number drawn is drawn in the TS's order: the same seed plays the same notes (tests/sound.rs).
use crate::rng::Mulberry32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Style {
    Summer,
    Autumn,
    Winter,
    Spring,
    Christmas,
}

impl Style {
    pub fn of(name: &str) -> Style {
        match name {
            "autumn" => Style::Autumn,
            "winter" => Style::Winter,
            "spring" => Style::Spring,
            "christmas" => Style::Christmas,
            _ => Style::Summer,
        }
    }
}

/// beats a bar
pub type Meter = u32;

/// a chord: a degree of the scale (0 the tonic), with steps of the scale altered (semitones) while it sounds, for
/// chords from outside the key (none: a chord of the key); the tune over it takes the altered steps too
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chord {
    pub deg: i64,
    pub alter: &'static [(i64, f64)],
}

const fn c(deg: i64) -> Chord {
    Chord { deg, alter: &[] }
}
/// in major: iv (the sixth step flat), I7 (the seventh flat: V of IV), III7 (the fifth sharp: V of vi), II7 (the
/// fourth sharp: V of V), VI7 (the tonic sharp: V of ii)
const IV_MINOR: Chord = Chord { deg: 3, alter: &[(5, -1.0)] };
const I7: Chord = Chord { deg: 0, alter: &[(6, -1.0)] };
const III7: Chord = Chord { deg: 2, alter: &[(4, 1.0)] };
const II7: Chord = Chord { deg: 1, alter: &[(3, 1.0)] };
const VI7: Chord = Chord { deg: 5, alter: &[(0, 1.0)] };

fn altered(alter: &[(i64, f64)], k: i64) -> f64 {
    alter.iter().find(|a| a.0 == k).map_or(0.0, |a| a.1)
}

/// the left hand's figures: a family of patterns, one redrawn now and then within a phrase
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    Flow,
    Rise,
    Pulse,
    Roll,
}

impl Family {
    pub fn name(self) -> &'static str {
        match self {
            Family::Flow => "flow",
            Family::Rise => "rise",
            Family::Pulse => "pulse",
            Family::Roll => "roll",
        }
    }
}

/// what a style plays: a mode, its progressions, how likely each left-hand family is (in the TS's key order, which
/// its draws walk), tempo, where the tune sits, how loud, its energy and how its tunes lean
pub struct Mood {
    pub scale: [f64; 7],
    pub progs: &'static [&'static [Chord]],
    pub families: [(Family, f64); 4],
    pub bpm: [f64; 2],
    pub register: f64,
    pub loud: f64,
    pub energy: f64,
    pub climb: f64,
    pub meters: &'static [Meter],
    pub bells: f64,
    pub carols: f64,
}

const IONIAN: [f64; 7] = [0.0, 2.0, 4.0, 5.0, 7.0, 9.0, 11.0];
const AEOLIAN: [f64; 7] = [0.0, 2.0, 3.0, 5.0, 7.0, 8.0, 10.0];
const DORIAN: [f64; 7] = [0.0, 2.0, 3.0, 5.0, 7.0, 9.0, 10.0];

use Family::*;

pub const SUMMER: Mood = Mood {
    scale: IONIAN,
    progs: &[&[c(0), c(5), c(3), c(4)], &[c(0), c(4), c(5), c(3)], &[c(3), c(4), c(0), c(5)], &[c(0), c(3), c(5), c(4)], &[c(5), c(3), c(0), c(4)], &[c(3), c(0), c(4), c(5)]],
    families: [(Flow, 0.55), (Rise, 0.15), (Pulse, 0.28), (Roll, 0.02)],
    bpm: [68.0, 74.0],
    register: 75.0,
    loud: 0.46,
    energy: 0.6,
    climb: 0.15,
    meters: &[4],
    bells: 0.0,
    carols: 0.0,
};
pub const AUTUMN: Mood = Mood {
    scale: AEOLIAN,
    progs: &[&[c(0), c(5), c(2), c(6)], &[c(0), c(3), c(5), c(6)], &[c(5), c(6), c(0), c(0)], &[c(0), c(6), c(5), c(6)], &[c(3), c(0), c(5), c(6)], &[c(5), c(2), c(6), c(0)]],
    families: [(Rise, 0.5), (Flow, 0.3), (Pulse, 0.1), (Roll, 0.1)],
    bpm: [58.0, 64.0],
    register: 72.0,
    loud: 0.44,
    energy: 0.3,
    climb: 0.0,
    meters: &[4],
    bells: 0.0,
    carols: 0.0,
};
pub const WINTER: Mood = Mood {
    scale: DORIAN,
    progs: &[&[c(0), c(3), c(0), c(6)], &[c(0), c(6), c(3), c(4)], &[c(5), c(3), c(0), c(6)], &[c(3), c(6), c(0), c(0)]],
    families: [(Rise, 0.45), (Roll, 0.3), (Flow, 0.2), (Pulse, 0.05)],
    bpm: [54.0, 60.0],
    register: 77.0,
    loud: 0.38,
    energy: 0.1,
    climb: 0.0,
    meters: &[4],
    bells: 0.0,
    carols: 0.0,
};
pub const SPRING: Mood = Mood {
    scale: IONIAN,
    progs: &[&[c(0), c(3), c(4), c(0)], &[c(0), c(4), c(3), c(4)], &[c(3), c(4), c(0), c(0)], &[c(0), c(1), c(3), c(4)], &[c(3), c(0), c(4), c(4)]],
    families: [(Flow, 0.5), (Pulse, 0.4), (Rise, 0.1), (Roll, 0.0)],
    bpm: [70.0, 76.0],
    register: 77.0,
    loud: 0.46,
    energy: 0.75,
    climb: 0.45,
    meters: &[4],
    bells: 0.0,
    carols: 0.0,
};
pub const CHRISTMAS: Mood = Mood {
    scale: IONIAN,
    progs: &[&[c(0), c(5), c(1), c(4)], &[c(0), c(3), IV_MINOR, c(0)], &[c(0), I7, c(3), IV_MINOR], &[c(0), III7, c(5), c(3)], &[c(0), c(5), II7, c(4)], &[c(0), VI7, c(1), c(4)]],
    families: [(Flow, 0.35), (Pulse, 0.35), (Rise, 0.2), (Roll, 0.1)],
    bpm: [66.0, 74.0],
    register: 77.0,
    loud: 0.44,
    energy: 0.45,
    climb: 0.2,
    meters: &[3, 4],
    bells: 0.55,
    carols: 0.5,
};

pub fn mood(s: Style) -> &'static Mood {
    match s {
        Style::Summer => &SUMMER,
        Style::Autumn => &AUTUMN,
        Style::Winter => &WINTER,
        Style::Spring => &SPRING,
        Style::Christmas => &CHRISTMAS,
    }
}

/// an old carol's opening, as sung: its meter, and per bar its chord and its tune (beat, scale step from the tonic in
/// octave 4, beats held), in a major key
pub struct Carol {
    pub name: &'static str,
    pub meter: Meter,
    pub bars: Vec<CarolBar>,
}
#[derive(Clone)]
pub struct CarolBar {
    pub chord: Chord,
    pub tune: Vec<[f64; 3]>,
}

fn bar(chord: Chord, tune: &[[f64; 3]]) -> CarolBar {
    CarolBar { chord, tune: tune.to_vec() }
}

const SILENT: [[f64; 3]; 4] = [[0.0, 4.0, 0.75], [0.75, 5.0, 0.25], [1.0, 4.0, 0.5], [1.5, 2.0, 1.5]];
const ROUND: [[f64; 3]; 5] = [[0.0, 5.0, 1.0], [1.0, 5.0, 0.5], [1.5, 7.0, 0.75], [2.25, 6.0, 0.25], [2.5, 5.0, 0.5]];
const JINGLE: [[f64; 3]; 3] = [[0.0, 2.0, 1.0], [1.0, 2.0, 1.0], [2.0, 2.0, 2.0]];
const ALL_THE_WAY: [[f64; 3]; 4] = [[0.0, 2.0, 1.0], [1.0, 4.0, 1.0], [2.0, 0.0, 1.5], [3.5, 1.0, 0.5]];
const WHAT_FUN: [[f64; 3]; 4] = [[0.0, 3.0, 1.0], [1.0, 3.0, 1.0], [2.0, 3.0, 1.5], [3.5, 3.0, 0.5]];
const TO_RIDE: [[f64; 3]; 5] = [[0.0, 3.0, 1.0], [1.0, 2.0, 1.0], [2.0, 2.0, 1.0], [3.0, 2.0, 0.5], [3.5, 2.0, 0.5]];

/// O Tannenbaum's first line (twice: before its middle, and to end on)
fn tannenbaum() -> Vec<CarolBar> {
    vec![
        bar(c(0), &[[0.0, 0.0, 0.75], [0.75, 0.0, 0.25], [1.0, 0.0, 1.0], [2.0, 1.0, 1.0]]),
        bar(c(0), &[[0.0, 2.0, 0.75], [0.75, 2.0, 0.25], [1.0, 2.0, 1.5], [2.5, 2.0, 0.5]]),
        bar(c(4), &[[0.0, 1.0, 0.5], [0.5, 2.0, 0.5], [1.0, 3.0, 1.0], [2.0, -1.0, 1.0]]),
    ]
}

pub fn carols() -> &'static [Carol] {
    static CAROLS: std::sync::OnceLock<Vec<Carol>> = std::sync::OnceLock::new();
    CAROLS.get_or_init(|| {
        vec![
            // Stille Nacht (Gruber, 1818), its 6/8 as 3/4, as sung today
            Carol {
                name: "Stille Nacht",
                meter: 3,
                bars: vec![
                    bar(c(0), &SILENT),
                    bar(c(0), &SILENT),
                    bar(c(4), &[[0.0, 8.0, 1.0], [1.0, 8.0, 0.5], [1.5, 6.0, 1.5]]),
                    bar(c(0), &[[0.0, 7.0, 1.0], [1.0, 7.0, 0.5], [1.5, 4.0, 1.5]]),
                    bar(c(3), &ROUND),
                    bar(c(0), &SILENT),
                    bar(c(3), &ROUND),
                    bar(c(0), &SILENT),
                    bar(c(4), &[[0.0, 8.0, 1.0], [1.0, 8.0, 0.5], [1.5, 10.0, 0.75], [2.25, 8.0, 0.25], [2.5, 6.0, 0.5]]),
                    bar(c(0), &[[0.0, 7.0, 1.5], [1.5, 9.0, 1.5]]),
                    bar(c(0), &[[0.0, 7.0, 0.75], [0.75, 4.0, 0.25], [1.0, 2.0, 0.5], [1.5, 4.0, 0.75], [2.25, 3.0, 0.25], [2.5, 1.0, 0.5]]),
                    bar(c(0), &[[0.0, 0.0, 3.0]]),
                ],
            },
            // We Wish You a Merry Christmas (traditional), from "wish"
            Carol {
                name: "We Wish You a Merry Christmas",
                meter: 3,
                bars: vec![
                    bar(c(0), &[[0.0, 0.0, 1.0], [1.0, 0.0, 0.5], [1.5, 1.0, 0.5], [2.0, 0.0, 0.5], [2.5, -1.0, 0.5]]),
                    bar(c(3), &[[0.0, -2.0, 1.0], [1.0, -2.0, 1.0], [2.0, -2.0, 1.0]]),
                    bar(II7, &[[0.0, 1.0, 1.0], [1.0, 1.0, 0.5], [1.5, 2.0, 0.5], [2.0, 1.0, 0.5], [2.5, 0.0, 0.5]]),
                    bar(c(4), &[[0.0, -1.0, 1.0], [1.0, -3.0, 1.0], [2.0, -3.0, 1.0]]),
                    bar(III7, &[[0.0, 2.0, 1.0], [1.0, 2.0, 0.5], [1.5, 3.0, 0.5], [2.0, 2.0, 0.5], [2.5, 1.0, 0.5]]),
                    bar(c(5), &[[0.0, 0.0, 1.0], [1.0, -2.0, 1.0], [2.0, -3.0, 0.5], [2.5, -3.0, 0.5]]),
                    bar(c(4), &[[0.0, -2.0, 1.0], [1.0, 1.0, 1.0], [2.0, -1.0, 1.0]]),
                    bar(c(0), &[[0.0, 0.0, 3.0]]),
                ],
            },
            // Jingle Bells (Pierpont, 1857), its chorus
            Carol {
                name: "Jingle Bells",
                meter: 4,
                bars: vec![
                    bar(c(0), &JINGLE),
                    bar(c(0), &JINGLE),
                    bar(c(0), &ALL_THE_WAY),
                    bar(c(0), &[[0.0, 2.0, 4.0]]),
                    bar(c(3), &WHAT_FUN),
                    bar(c(0), &TO_RIDE),
                    bar(II7, &[[0.0, 2.0, 1.0], [1.0, 1.0, 1.0], [2.0, 1.0, 1.0], [3.0, 2.0, 1.0]]),
                    bar(c(4), &[[0.0, 1.0, 2.0], [2.0, 4.0, 2.0]]),
                    bar(c(0), &JINGLE),
                    bar(c(0), &JINGLE),
                    bar(c(0), &ALL_THE_WAY),
                    bar(c(0), &[[0.0, 2.0, 4.0]]),
                    bar(c(3), &WHAT_FUN),
                    bar(c(0), &TO_RIDE),
                    bar(c(4), &[[0.0, 4.0, 1.0], [1.0, 4.0, 1.0], [2.0, 3.0, 1.0], [3.0, 1.0, 1.0]]),
                    bar(c(0), &[[0.0, 0.0, 4.0]]),
                ],
            },
            // O Tannenbaum (traditional, Anschütz's words, 1824): its line, its middle, its line again
            Carol {
                name: "O Tannenbaum",
                meter: 3,
                bars: tannenbaum()
                    .into_iter()
                    .chain([
                        bar(c(0), &[[0.0, 1.0, 1.0], [1.0, 0.0, 1.0], [2.5, 4.0, 0.5]]),
                        bar(c(3), &[[0.0, 4.0, 0.5], [0.5, 2.0, 0.5], [1.0, 5.0, 1.5], [2.5, 4.0, 0.5]]),
                        bar(c(4), &[[0.0, 4.0, 0.5], [0.5, 3.0, 0.5], [1.0, 3.0, 1.5], [2.5, 3.0, 0.5]]),
                        bar(c(4), &[[0.0, 3.0, 0.5], [0.5, 1.0, 0.5], [1.0, 4.0, 1.5], [2.5, 3.0, 0.5]]),
                        bar(c(0), &[[0.0, 3.0, 0.5], [0.5, 2.0, 0.5], [1.0, 2.0, 1.0], [2.5, -3.0, 0.5]]),
                    ])
                    .chain(tannenbaum())
                    .chain([bar(c(0), &[[0.0, 1.0, 1.0], [1.0, 0.0, 2.0]])])
                    .collect(),
            },
            // Deck the Halls (Welsh, traditional), its first line
            Carol {
                name: "Deck the Halls",
                meter: 4,
                bars: vec![
                    bar(c(0), &[[0.0, 4.0, 1.5], [1.5, 3.0, 0.5], [2.0, 2.0, 1.0], [3.0, 1.0, 1.0]]),
                    bar(c(0), &[[0.0, 0.0, 1.0], [1.0, 1.0, 1.0], [2.0, 2.0, 1.0], [3.0, 0.0, 1.0]]),
                    bar(c(4), &[[0.0, 1.0, 0.5], [0.5, 2.0, 0.5], [1.0, 3.0, 0.5], [1.5, 1.0, 0.5], [2.0, 2.0, 1.5], [3.5, 1.0, 0.5]]),
                    bar(c(0), &[[0.0, 0.0, 1.0], [1.0, -1.0, 1.0], [2.0, 0.0, 2.0]]),
                ],
            },
        ]
    })
}

/// how night changes any style: tempo, the tune's register (semitones), loudness, the families leaning calm
const NIGHT_BPM: f64 = 0.86;
const NIGHT_REGISTER: f64 = -5.0;
const NIGHT_LOUD: f64 = 0.8;
const NIGHT_CALM: f64 = 0.7;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hand {
    Lh,
    Rh,
}

/// a note to play: its beat within the bar, MIDI note, beats held, velocity 0 … 1, which hand
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    pub beat: f64,
    pub midi: f64,
    pub dur: f64,
    pub vel: f64,
    pub hand: Hand,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Section {
    A,
    B,
    A2,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pedal {
    pub beat: f64,
    pub down: bool,
}

/// one bar: its beats, stretched (a phrase's last bar slows); its notes, its pedal, what it plays over
#[derive(Clone, Debug, PartialEq)]
pub struct Bar {
    pub beats: f64,
    pub bpm: f64,
    pub stretch: f64,
    pub notes: Vec<Note>,
    pub pedal: [Pedal; 2],
    pub chord: String,
    /// its chord's root, third, fifth, seventh and ninth (MIDI, about octave 4)
    pub tones: [f64; 5],
    /// where in the phrase: 0 … 7
    pub index: u32,
    pub section: Section,
    pub family: Family,
    pub carol: Option<&'static str>,
}

const FLATS: [&str; 12] = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const SHARPS: [&str; 12] = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/// keys spelled with sharps (as their major scale is): G D A E B F♯
const SHARP_KEYS: [i64; 6] = [7, 2, 9, 4, 11, 6];

/// a motif: two bars of rhythm (beats; a negative one is a rest) and its contour in scale steps between notes
#[derive(Clone, Debug)]
struct Motif {
    rhythm: [&'static [f64]; 2],
    steps: Vec<i64>,
}

struct Rhythms {
    plain: &'static [&'static [f64]],
    lively: &'static [&'static [f64]],
    calm: &'static [&'static [f64]],
    endings: &'static [&'static [f64]],
}
const RHYTHM_4: Rhythms = Rhythms {
    plain: &[&[1.5, 0.5, 2.0], &[1.0, 1.0, 2.0], &[2.0, 1.0, 1.0], &[3.0, 1.0], &[1.0, 0.5, 0.5, 2.0], &[-1.0, 1.0, 2.0], &[-0.5, 0.5, 1.0, 2.0], &[2.0, 2.0]],
    lively: &[&[0.5, 0.5, 1.0, 2.0], &[1.0, 0.5, 0.5, 1.0, 1.0], &[0.5, 1.0, 0.5, 2.0], &[1.5, 0.5, 1.0, 1.0], &[-0.5, 0.5, 0.5, 0.5, 2.0]],
    calm: &[&[3.0, 1.0], &[2.0, 2.0], &[-1.0, 1.0, 2.0], &[1.5, 0.5, 2.0], &[4.0], &[-1.0, 3.0]],
    endings: &[&[4.0], &[3.0, 1.0], &[2.0, 2.0], &[-1.0, 3.0]],
};
const RHYTHM_3: Rhythms = Rhythms {
    plain: &[&[2.0, 1.0], &[1.0, 1.0, 1.0], &[1.5, 0.5, 1.0], &[1.0, 2.0], &[-1.0, 2.0], &[1.0, 0.5, 0.5, 1.0]],
    lively: &[&[0.5, 0.5, 1.0, 1.0], &[1.0, 0.5, 0.5, 1.0], &[0.5, 0.5, 0.5, 0.5, 1.0], &[1.5, 0.5, 0.5, 0.5]],
    calm: &[&[3.0], &[2.0, 1.0], &[-1.0, 2.0], &[1.0, 2.0]],
    endings: &[&[3.0], &[2.0, 1.0], &[-1.0, 2.0]],
};
fn rhythms(m: Meter) -> &'static Rhythms {
    if m == 3 {
        &RHYTHM_3
    } else {
        &RHYTHM_4
    }
}
/// a bell's octave goes no higher (MIDI)
const BELL_TOP: f64 = 100.0;

/// a figure's note: when, which tone of the voicing (low to high: root, fifth, ninth, tenth, the fifth an octave up),
/// how long
#[derive(Clone, Copy)]
struct Fig {
    at: f64,
    k: usize,
    dur: f64,
}

fn eighths(ks: &[usize]) -> Vec<Fig> {
    ks.iter().enumerate().map(|(j, &k)| Fig { at: j as f64 / 2.0, k, dur: 0.5 }).collect()
}
fn quarters(ks: &[usize]) -> Vec<Fig> {
    ks.iter().enumerate().map(|(j, &k)| Fig { at: j as f64, k, dur: 1.0 }).collect()
}
fn placed(fs: &[(f64, usize, f64)]) -> Vec<Fig> {
    fs.iter().map(|&(at, k, dur)| Fig { at, k, dur }).collect()
}

/// the left hand's figures of a family in a meter
fn figures(m: Meter, f: Family) -> &'static [Vec<Fig>] {
    static FIGS: std::sync::OnceLock<[[Vec<Vec<Fig>>; 4]; 2]> = std::sync::OnceLock::new();
    let all = FIGS.get_or_init(|| {
        [
            // 4/4: flow, rise, pulse (the bass held, two tones above it on the off-beats), roll (a rolled chord, the
            // bass again on three)
            [
                vec![eighths(&[0, 1, 2, 3, 2, 1, 2, 1]), eighths(&[0, 1, 2, 1, 3, 1, 2, 1]), eighths(&[0, 1, 2, 3, 4, 3, 2, 1]), eighths(&[0, 2, 1, 3, 2, 4, 3, 2])],
                vec![quarters(&[0, 1, 2, 3]), quarters(&[0, 1, 3, 2]), quarters(&[0, 2, 3, 4]), placed(&[(0.0, 0, 2.0), (1.0, 1, 1.0), (1.5, 2, 2.5), (3.0, 3, 1.0)])],
                vec![
                    placed(&[(0.0, 0, 2.0), (0.5, 2, 0.5), (0.5, 3, 0.5), (1.5, 2, 0.5), (1.5, 3, 0.5), (2.0, 1, 2.0), (2.5, 2, 0.5), (2.5, 3, 1.0)]),
                    placed(&[(0.0, 0, 3.0), (1.0, 1, 1.0), (1.5, 3, 1.0), (2.5, 2, 1.0), (3.0, 4, 1.0)]),
                ],
                vec![
                    placed(&[(0.0, 0, 4.0), (0.1, 1, 4.0), (0.2, 2, 4.0), (0.3, 3, 4.0), (2.0, 0, 2.0), (2.5, 1, 1.5)]),
                    placed(&[(0.0, 0, 4.0), (0.12, 1, 4.0), (0.24, 3, 4.0), (3.0, 2, 1.0)]),
                ],
            ],
            // 3/4: eighths turning, a chord climbing, oom-pah-pah, a rolled chord
            [
                vec![eighths(&[0, 1, 2, 3, 2, 1]), eighths(&[0, 1, 3, 4, 3, 1]), eighths(&[0, 2, 1, 3, 2, 1])],
                vec![placed(&[(0.0, 0, 3.0), (1.0, 1, 2.0), (2.0, 3, 1.0)]), placed(&[(0.0, 0, 3.0), (1.0, 2, 2.0), (2.0, 3, 1.0)])],
                vec![
                    placed(&[(0.0, 0, 1.0), (1.0, 2, 0.9), (1.0, 3, 0.9), (2.0, 2, 0.9), (2.0, 3, 0.9)]),
                    placed(&[(0.0, 0, 3.0), (1.0, 1, 0.9), (1.0, 3, 0.9), (2.0, 1, 0.9), (2.0, 3, 0.9)]),
                ],
                vec![
                    placed(&[(0.0, 0, 3.0), (0.1, 1, 3.0), (0.2, 2, 3.0), (0.3, 3, 3.0)]),
                    placed(&[(0.0, 0, 3.0), (0.12, 1, 3.0), (0.24, 3, 3.0), (2.0, 2, 1.0)]),
                ],
            ],
        ]
    });
    let fi = match f {
        Flow => 0,
        Rise => 1,
        Pulse => 2,
        Roll => 3,
    };
    &all[if m == 3 { 1 } else { 0 }][fi]
}

/// a section's material: its progression (by index into the mood's, or none for a carol), its family, its motif, how
/// much higher its tune sits, a carol quoted instead
#[derive(Clone)]
struct Material {
    prog: usize,
    family: Family,
    motif: Motif,
    lift: f64,
    carol: Option<usize>,
}

/// the phrase playing: its mood, tempo, time of day, section, material, meter; a carol's bar it starts from and the
/// octaves its tune is moved by
struct Live {
    mood: &'static Mood,
    bpm: f64,
    night: f64,
    section: Section,
    m: Material,
    meter: Meter,
    from: usize,
    shift: f64,
}

struct Song {
    a: Material,
    b: Material,
    bpm: f64,
    meter: Meter,
    style: Style,
}

pub struct Composer {
    r: Mulberry32,
    /// the key: its tonic, 0 C … 11 B
    pub key: i64,
    pub season: Style,
    /// 0 day … 1 night; taken at the next phrase
    pub night: f64,
    live: Option<Live>,
    song: Option<Song>,
    /// the scale's steps altered while the bar's chord sounds
    alter: &'static [(i64, f64)],
    phrase: u32,
    bar: u32,
    figure: usize,
    /// the tune's notes for the two bars of a pair, worked out at its first
    pending: [Vec<Note>; 2],
    /// a bar worked out before its turn (peek)
    ahead: Option<Bar>,
}

fn pcf(m: f64) -> f64 {
    m.rem_euclid(12.0)
}

/// JS's Math.round
fn round(x: f64) -> f64 {
    (x + 0.5).floor()
}

impl Composer {
    pub fn new(seed: u32, season: Style, night: f64, key: Option<i64>) -> Composer {
        let mut r = Mulberry32::new(seed);
        let key = key.unwrap_or_else(|| (r.next() * 12.0).floor() as i64);
        Composer { r, key, season, night, live: None, song: None, alter: &[], phrase: 0, bar: 0, figure: 0, pending: [vec![], vec![]], ahead: None }
    }

    fn rnd(&mut self) -> f64 {
        self.r.next()
    }

    /// an index into a list of n, bias > 0 leaning toward its front (its likeliest)
    fn pick(&mut self, n: usize, bias: f64) -> usize {
        let u = self.rnd().powf(1.0 + bias);
        ((u * n as f64).floor() as usize).min(n - 1)
    }

    /// a family drawn by the style's weights, night leaning to the calm ones; never `not`
    fn family(&mut self, mood: &Mood, night: f64, not: Option<Family>) -> Family {
        let mut w = mood.families;
        for (f, x) in &mut w {
            match f {
                Rise | Roll => *x += night * NIGHT_CALM * 0.5,
                Flow | Pulse => *x *= 1.0 - night * NIGHT_CALM,
            }
            if Some(*f) == not {
                *x = 0.0;
            }
        }
        let total = w.iter().fold(0.0, |a, b| a + b.1);
        let total = if total == 0.0 { 1.0 } else { total };
        let mut u = self.rnd() * total;
        for (f, x) in w {
            u -= x;
            if u <= 0.0 {
                return f;
            }
        }
        Rise
    }

    /// a motif: its rhythm from the calm pool at night, from the lively one as likely as the mood's energy, its
    /// contour mostly steps, now and then a leap, leaning upward as the mood climbs
    fn new_motif(&mut self, mood: &Mood, night: f64, meter: Meter) -> Motif {
        let energy = mood.energy * (1.0 - night);
        let r = rhythms(meter);
        let pool = |c: &mut Composer| if night > 0.5 { r.calm } else if c.rnd() < energy { r.lively } else { r.plain };
        let p0 = pool(self);
        let first = p0[self.pick(p0.len(), 0.0)];
        let p1 = if self.rnd() < 0.5 { pool(self) } else { r.endings };
        let second = p1[self.pick(p1.len(), 0.0)];
        let rhythm = [first, second];
        let n = rhythm.iter().flat_map(|b| b.iter()).filter(|&&b| b > 0.0).count();
        let up = 0.5 + mood.climb * 0.5;
        let steps = (0..n.saturating_sub(1))
            .map(|_| {
                let dir = if self.rnd() < up { 1 } else { -1 };
                let u = self.rnd();
                dir * if u < 0.7 {
                    1
                } else if u < 0.9 {
                    2
                } else {
                    3
                }
            })
            .collect();
        Motif { rhythm, steps }
    }

    /// a variation: one step of the contour turned, the second bar's rhythm now and then redrawn
    fn vary(&mut self, m: &Motif, meter: Meter) -> Motif {
        let mut steps = m.steps.clone();
        if !steps.is_empty() {
            let i = (self.rnd() * steps.len() as f64).floor() as usize;
            steps[i] = -steps[i];
        }
        let second = if self.rnd() < 0.35 {
            let p = rhythms(meter).plain;
            p[self.pick(p.len(), 0.0)]
        } else {
            m.rhythm[1]
        };
        let rhythm = [m.rhythm[0], second];
        let n = rhythm.iter().flat_map(|b| b.iter()).filter(|&&b| b > 0.0).count();
        while steps.len() + 1 < n {
            steps.push(if self.rnd() < 0.5 { 1 } else { -1 });
        }
        steps.truncate(n.saturating_sub(1));
        Motif { rhythm, steps }
    }

    fn start_phrase(&mut self) {
        let mood = mood(self.season);
        let night = self.night.clamp(0.0, 1.0);
        // a new style starts a song of its own
        if self.song.as_ref().is_some_and(|s| s.style != self.season) {
            self.phrase -= self.phrase % 4;
        }
        let at = self.phrase % 4;
        if at == 0 || self.song.is_none() {
            // a new song: perhaps a carol for its A (its meter the song's), else a meter of the mood's
            let carol = if mood.carols > 0.0 && self.rnd() < mood.carols { Some(self.pick(carols().len(), 0.0)) } else { None };
            let meter = match carol {
                Some(k) => carols()[k].meter,
                None if mood.meters.len() > 1 => mood.meters[self.pick(mood.meters.len(), 0.0)],
                None => mood.meters[0],
            };
            // A's material, and B's apart from it (another progression, another family, its own motif, higher)
            let prog = self.pick(mood.progs.len(), 0.3);
            let family = self.family(mood, night, None);
            let motif = self.new_motif(mood, night, meter);
            let a = Material { prog, family, motif, lift: 0.0, carol };
            let others: Vec<usize> = (0..mood.progs.len()).filter(|&p| p != prog).collect();
            let bprog = others[self.pick(others.len(), 0.0)];
            let bfamily = self.family(mood, night, Some(a.family));
            let bmotif = self.new_motif(mood, night, meter);
            let b = Material { prog: bprog, family: bfamily, motif: bmotif, lift: 3.0, carol: None };
            let bpm = mood.bpm[0] + self.rnd() * (mood.bpm[1] - mood.bpm[0]);
            self.song = Some(Song { a, b, bpm, meter, style: self.season });
        }
        let (sa, sb, sbpm, smeter) = {
            let s = self.song.as_ref().unwrap();
            (s.a.clone(), s.b.clone(), s.bpm, s.meter)
        };
        // A A B A, the last A varied: its motif turned a little, its figure perhaps of another family
        let section = match at {
            2 => Section::B,
            3 => Section::A2,
            _ => Section::A,
        };
        let m = match section {
            Section::B => sb,
            Section::A2 => {
                let motif = self.vary(&sa.motif, smeter);
                let family = if self.rnd() < 0.4 { self.family(mood, night, None) } else { sa.family };
                Material { motif, family, ..sa }
            }
            Section::A => sa,
        };
        // night came on since the song began: a busy family calms down
        let family = if night > 0.5 && matches!(m.family, Flow | Pulse) && self.rnd() < night { self.family(mood, night, None) } else { m.family };
        // the song's tempo, drifting a little per phrase
        let bpm = sbpm * (0.99 + self.rnd() * 0.02) * (1.0 - (1.0 - NIGHT_BPM) * night);
        // a carol: its opening for the first A, its next eight bars for the second (if it has them), its last eight
        // for the last; its tune moved by octaves to sit near the register
        let (mut from, mut shift) = (0, 0.0);
        if let Some(k) = m.carol {
            let carol = &carols()[k];
            let n = carol.bars.len();
            from = if section == Section::A2 {
                n.saturating_sub(8)
            } else if at == 1 && n >= 16 {
                8
            } else {
                0
            };
            let steps: Vec<f64> = carol.bars.iter().flat_map(|b| b.tune.iter().map(|t| t[1])).collect();
            let mean = steps.iter().fold(0.0, |a, b| a + b) / steps.len() as f64;
            let mid = self.scale_midi(mood, mean);
            shift = 12.0 * round((mood.register + NIGHT_REGISTER * night - mid) / 12.0);
        }
        self.live = Some(Live { mood, bpm, night, section, m: Material { family, ..m }, meter: smeter, from, shift });
        self.figure = 0;
        self.phrase += 1;
    }

    /// scale step s (0 the tonic in octave 4 of the key) as MIDI, as altered while the bar's chord sounds
    fn step_midi(&self, s: i64) -> f64 {
        let sc = &self.live.as_ref().unwrap().mood.scale;
        let o = s.div_euclid(7);
        let k = s.rem_euclid(7);
        60.0 + self.key as f64 + 12.0 * o as f64 + sc[k as usize] + altered(self.alter, k)
    }

    /// a fractional scale step of a mood, roughly, as MIDI (where a carol's tune sits)
    fn scale_midi(&self, mood: &Mood, s: f64) -> f64 {
        let k = s.floor() as i64;
        let at = |j: i64| 60.0 + self.key as f64 + 12.0 * j.div_euclid(7) as f64 + mood.scale[j.rem_euclid(7) as usize];
        at(k) + (at(k + 1) - at(k)) * (s - k as f64)
    }

    /// the scale step nearest to MIDI note m (below when between)
    fn midi_step(&self, m: f64) -> i64 {
        let (mut best, mut d) = (0, 1e9);
        for s in -28..=28 {
            let x = (self.step_midi(s) - m).abs();
            if x < d {
                d = x;
                best = s;
            }
        }
        best
    }

    /// chord on degree `deg`: its tones as scale steps (root, third, fifth, seventh, ninth)
    fn chord_steps(deg: i64) -> [i64; 5] {
        [0, 2, 4, 6, 8].map(|k| deg + k)
    }

    /// the chord tone (root, third or fifth, else the ninth) nearest to MIDI note m
    fn nearest_chord_tone(&self, deg: i64, m: f64, with_ninth: bool) -> f64 {
        let ks: &[i64] = if with_ninth { &[0, 2, 4, 1] } else { &[0, 2, 4] };
        let tones: Vec<i64> = ks.iter().map(|k| (deg + k) % 7).collect();
        let (mut best, mut d) = (m, 1e9);
        for s in -28i64..=28 {
            if !tones.contains(&s.rem_euclid(7)) {
                continue;
            }
            let x = (self.step_midi(s) - m).abs();
            if x < d {
                d = x;
                best = self.step_midi(s);
            }
        }
        best
    }

    /// the left hand's voicing of degree `deg`, open and rising: root low (MIDI 34 … 45), its fifth, an octave up its
    /// ninth and its third (the tenth), the fifth an octave up on top; `colour` swaps the ninth for the seventh, as
    /// does any chord whose ninth lies a half step over its root (a clash)
    fn voicing(&self, deg: i64, mut colour: bool) -> [f64; 5] {
        let [r, third, fifth, seventh, ninth] = Self::chord_steps(deg).map(|s| self.step_midi(s));
        if (ninth - r) % 12.0 == 1.0 {
            colour = true;
        }
        let mut root = r;
        while root > 45.0 {
            root -= 12.0;
        }
        while root < 34.0 {
            root += 12.0;
        }
        let k = root - r;
        [root, fifth + k, (if colour { seventh } else { ninth }) + k, third + k + 12.0, fifth + k + 12.0]
    }

    fn chord_name(&self, deg: i64) -> String {
        let [r, third, fifth, seventh, _] = Self::chord_steps(deg).map(|s| self.step_midi(s));
        let q = if (third - r + 12.0) % 12.0 == 3.0 {
            if fifth - r == 6.0 {
                "°"
            } else {
                "m"
            }
        } else {
            ""
        };
        // an altered chord a dominant seventh (I7, II7, III7, VI7): named so
        let seven = if !self.alter.is_empty() && q.is_empty() && seventh - r == 10.0 { "7" } else { "" };
        format!("{}{q}{seven}", self.names()[(r % 12.0) as usize])
    }

    /// the tempo it plays at (the phrase's, before the first: its style's middle)
    pub fn tempo(&self) -> f64 {
        let m = mood(self.season);
        self.live.as_ref().map_or(((m.bpm[0] + m.bpm[1]) / 2.0) * (1.0 - (1.0 - NIGHT_BPM) * self.night), |l| l.bpm)
    }

    /// the next bar to play
    pub fn next(&mut self) -> Bar {
        match self.ahead.take() {
            Some(b) => b,
            None => self.compose(),
        }
    }

    /// the next bar, without playing it: next() gives the same one
    pub fn peek(&mut self) -> &Bar {
        if self.ahead.is_none() {
            self.ahead = Some(self.compose());
        }
        self.ahead.as_ref().unwrap()
    }

    fn compose(&mut self) -> Bar {
        if self.bar % 8 == 0 || self.live.is_none() {
            self.start_phrase();
        }
        let (mood, lbpm, lnight, section, family, meter, from, shift, carol, prog) = {
            let l = self.live.as_ref().unwrap();
            (l.mood, l.bpm, l.night, l.section, l.m.family, l.meter, l.from, l.shift, l.m.carol, l.m.prog)
        };
        let index = self.bar % 8;
        self.bar += 1;
        let mf = meter as f64;
        let carol_bar = |i: u32| -> &'static CarolBar {
            let c = &carols()[carol.unwrap()];
            &c.bars[(from + i as usize) % c.bars.len()]
        };
        let chord_at = |i: u32| -> Chord { if carol.is_some() { carol_bar(i).chord } else { mood.progs[prog][(i % 4) as usize] } };
        let chord = chord_at(index);
        let next = chord_at(index + 1);
        let deg = chord.deg;
        let next_deg = next.deg;
        self.alter = chord.alter;
        let mut notes: Vec<Note> = vec![];
        let end = index == 7;
        let loud = mood.loud * (1.0 - (1.0 - NIGHT_LOUD) * lnight) * if section == Section::B { 1.08 } else { 1.0 };
        // breath: a phrase's last bar slows
        let stretch = if end { 1.12 } else { 1.0 };

        // the left hand: the bar's figure, kept or now and then redrawn within the family
        fn lh(c: &mut Composer, notes: &mut Vec<Note>, beat: f64, midi: f64, dur: f64, vel: f64) {
            let loose = (c.rnd() - 0.5) * 0.03;
            let beat = (beat + loose).max(0.0);
            let vel = vel * (0.92 + c.rnd() * 0.12);
            notes.push(Note { beat, midi, dur, vel, hand: Hand::Lh });
        }
        let figs = figures(meter, family);
        if index > 0 && self.rnd() < 0.3 {
            self.figure = (self.rnd() * figs.len() as f64).floor() as usize;
        }
        let colour = self.rnd() < 0.25;
        let v = self.voicing(deg, colour);
        let base = loud * 0.72;
        if end && self.rnd() < 0.6 {
            // the phrase's end: the chord rolled and held
            for (j, &m) in v[..4].iter().enumerate() {
                lh(self, &mut notes, j as f64 * 0.1, m, mf, base * (1.0 - j as f64 * 0.06));
            }
        } else {
            let fig = &figs[self.figure % figs.len()];
            for (j, n) in fig.iter().enumerate() {
                lh(self, &mut notes, n.at, v[n.k], n.dur, if j == 0 { base * 1.25 } else { base });
            }
            // a passing note in the bass, a scale step from the next chord's root, on the bar's last half beat
            let root_step = self.midi_step(v[0]);
            self.alter = next.alter;
            let next_root = self.midi_step(self.voicing(next_deg, false)[0]);
            self.alter = chord.alter;
            let gap = next_root - root_step;
            if gap.abs() >= 2 && gap.abs() <= 4 && self.rnd() < 0.35 {
                let pass = self.step_midi(next_root - gap.signum());
                notes.retain(|n| !(n.hand == Hand::Lh && n.beat >= mf - 0.6));
                lh(self, &mut notes, mf - 0.5, pass, 0.5, base * 0.9);
            }
        }
        // a section's first bar: the bass doubled an octave down, deep and soft
        if index == 0 && v[0] - 12.0 >= 28.0 && self.rnd() < 0.6 {
            lh(self, &mut notes, 0.0, v[0] - 12.0, mf, base * 0.8);
        }

        // the right hand: the motif's two bars over this pair of chords, worked out at the pair's first bar
        let arc = 0.9 + 0.3 * (std::f64::consts::PI * (index as f64 + 0.5) / 8.0).sin();
        fn rh(c: &mut Composer, notes: &mut Vec<Note>, beat: f64, midi: f64, dur: f64, vel: f64) {
            let loose = (c.rnd() - 0.5) * 0.03;
            let beat = (beat + loose + 0.015).max(0.0);
            let vel = vel * (0.94 + c.rnd() * 0.1);
            notes.push(Note { beat, midi, dur, vel, hand: Hand::Rh });
        }
        let pair = index / 2;
        // a carol's bar: its tune as sung (moved by octaves to the register), else the motif's pair
        let tune: Vec<Note> = if carol.is_some() {
            carol_bar(index)
                .tune
                .iter()
                .map(|&[beat, step, len]| {
                    let dur = len + if len >= 2.0 { 0.5 } else { 0.1 };
                    Note { beat, midi: self.step_midi(step as i64) + shift, dur, vel: if beat == 0.0 { 1.06 } else { 1.0 }, hand: Hand::Rh }
                })
                .collect()
        } else {
            if index % 2 == 0 {
                self.pending = self.tune_pair(pair, chord, next, index == 6);
            }
            self.pending[(index % 2) as usize].clone()
        };
        // the high pair (A''): in a lively mood, its longer notes doubled a third below; a carol's long notes now and
        // then an octave up too, softly, like a bell
        let energy = mood.energy * (1.0 - lnight);
        let bells = mood.bells;
        for n in tune {
            let vel = loud * arc * (if pair == 2 { 1.18 } else { 1.0 }) * n.vel;
            rh(self, &mut notes, n.beat, n.midi, n.dur, vel);
            if pair == 2 && n.dur >= 1.0 && self.rnd() < energy {
                let m = self.step_midi(self.midi_step(n.midi) - 2);
                rh(self, &mut notes, n.beat + 0.01, m, n.dur, vel * 0.55);
            }
            if bells > 0.0 && n.dur >= 1.0 && n.midi + 12.0 <= BELL_TOP && self.rnd() < bells {
                rh(self, &mut notes, n.beat + 0.02, n.midi + 12.0, n.dur, vel * 0.4);
            }
        }

        Bar {
            beats: mf,
            bpm: lbpm,
            stretch,
            notes,
            pedal: [Pedal { beat: 0.03, down: true }, Pedal { beat: mf - 0.08, down: false }],
            chord: self.chord_name(deg),
            tones: Self::chord_steps(deg).map(|s| self.step_midi(s)),
            index,
            section,
            family,
            carol: carol.map(|k| carols()[k].name),
        }
    }

    /// the tune over a pair of bars on chords c0, c1: the motif starting on a chord tone near the register lifted by
    /// the pair (A, A' lower, A'' higher) and the section, each note a step of the contour from the last; long notes
    /// and a cadence's last note rest on the chord under them
    fn tune_pair(&mut self, pair: u32, c0: Chord, c1: Chord, cadence: bool) -> [Vec<Note>; 2] {
        let (reg, motif, meter, mlift) = {
            let l = self.live.as_ref().unwrap();
            (l.mood.register + NIGHT_REGISTER * l.night, l.m.motif.clone(), l.meter, l.m.lift)
        };
        let second = if pair == 3 {
            let e = rhythms(meter).endings;
            e[self.pick(e.len(), 0.0)]
        } else {
            motif.rhythm[1]
        };
        let rhythm = [motif.rhythm[0], second];
        let lift = [0.0, -2.0, 3.0, 0.0][pair as usize] + mlift;
        let mut out: [Vec<Note>; 2] = [vec![], vec![]];
        let mut s = self.midi_step(self.nearest_chord_tone(c0.deg, reg + 2.0 * lift, false));
        let mut j = 0usize;
        let count = rhythm.iter().flat_map(|b| b.iter()).filter(|&&x| x > 0.0).count();
        for (half, parts) in rhythm.iter().enumerate() {
            let mut beat = 0.0;
            let deg = if half == 1 { c1.deg } else { c0.deg };
            // each half in its chord's scale (its alterations)
            self.alter = if half == 1 { c1.alter } else { c0.alter };
            for &len in parts.iter() {
                if len < 0.0 {
                    beat -= len;
                    continue;
                }
                if j > 0 {
                    s += match motif.steps.get((j - 1) % motif.steps.len().max(1)) {
                        Some(&x) => x,
                        None => {
                            if self.rnd() < 0.5 {
                                1
                            } else {
                                -1
                            }
                        }
                    };
                }
                let mut m = self.step_midi(s);
                while m > reg + 12.0 {
                    m -= 12.0;
                }
                while m < reg - 9.0 {
                    m += 12.0;
                }
                if len >= 2.0 || (cadence && j == count - 1) {
                    m = self.nearest_chord_tone(deg, m, false);
                }
                s = self.midi_step(m);
                out[half].push(Note { beat, midi: m, dur: len + if len >= 2.0 { 0.5 } else { 0.1 }, vel: if j == 0 { 1.06 } else { 1.0 }, hand: Hand::Rh });
                beat += len;
                j += 1;
            }
        }
        self.alter = c0.alter;
        out
    }

    /// note names as the key spells them: by its parent major (G minor is B♭ major's: flats)
    fn names(&self) -> &'static [&'static str; 12] {
        let sc = mood(self.season).scale;
        // the mode is the major scale begun on its degree d: its parent major's tonic lies IONIAN[d] below
        let d = (0..7).find(|&i| (0..7).all(|j| (IONIAN[(i + j) % 7] - IONIAN[i] + 12.0) % 12.0 == sc[j])).unwrap_or(0);
        let parent = (self.key - IONIAN[d] as i64 + 12) % 12;
        if SHARP_KEYS.contains(&parent) {
            &SHARPS
        } else {
            &FLATS
        }
    }

    /// the key's name
    pub fn key_name(&self) -> &'static str {
        self.names()[self.key as usize]
    }

    /// a pitch class's name as this key spells it
    pub fn spell(&self, pc: f64) -> &'static str {
        self.names()[pcf(pc) as usize]
    }
}

/// a note of a bridge: seconds from its start
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TimedNote {
    pub t: f64,
    pub midi: f64,
    pub dur: f64,
    pub vel: f64,
    pub hand: Hand,
}

/// scale step s of a key in a scale as MIDI (0: the tonic in octave 4)
fn pitch(key: i64, scale: &[f64; 7], s: i64) -> f64 {
    60.0 + key as f64 + 12.0 * s.div_euclid(7) as f64 + scale[s.rem_euclid(7) as usize]
}
/// pitch class pc in the octave from `lo` up
fn from(pc: f64, lo: f64) -> f64 {
    lo + (pc - lo).rem_euclid(12.0)
}

/// the MIDI note of a pitch class in `pcs` nearest to m (below when between)
fn nearest(m: f64, pcs: &[f64]) -> f64 {
    for d in 0..12 {
        let d = d as f64;
        if pcs.contains(&pcf(m - d)) {
            return m - d;
        }
        if pcs.contains(&pcf(m + d + 1.0)) && !pcs.contains(&pcf(m - d - 1.0)) {
            return m + d + 1.0;
        }
    }
    m
}

/// voices led to the chord `pcs` (its most needed tones first): each to its nearest tone of the chord, then a tone
/// no voice took by the doubled voice it costs least to move
fn led(voices: &[f64], pcs: &[f64]) -> Vec<f64> {
    let mut out: Vec<f64> = voices.iter().map(|&v| nearest(v, pcs)).collect();
    for &want in pcs {
        if out.iter().any(|&m| pcf(m) == want) {
            continue;
        }
        let (mut best, mut cost) = (None, 1e9);
        for (i, &m) in out.iter().enumerate() {
            if out.iter().filter(|&&x| pcf(x) == pcf(m)).count() < 2 {
                continue;
            }
            let c = (nearest(voices[i], &[want]) - voices[i]).abs();
            if c < cost {
                cost = c;
                best = Some(i);
            }
        }
        if let Some(b) = best {
            out[b] = nearest(voices[b], &[want]);
        }
    }
    out.sort_by(|a, b| a.partial_cmp(b).unwrap());
    out
}

/// The chord a bridge turns on, between the chord sounding as the old piece stops (`sounding`: its root's pitch
/// class) and the dominant `dom` of where the new piece starts (`land`): one of the old key's triads, not the one
/// sounding nor the dominant nor the landing, none diminished; the one in both keys if it can (a pivot), sharing tones
/// with the dominant, its root a fourth or a step below the dominant's, else the old key's IV; the ninth when it is a
/// whole step up
fn pivot(old: &Composer, next: &Composer, sounding: Option<f64>, dom: &[f64], land: f64) -> Vec<f64> {
    let scale = &mood(old.season).scale;
    let in_new: Vec<f64> = mood(next.season).scale.iter().map(|s| pcf(next.key as f64 + s)).collect();
    let (mut best, mut score) = (vec![], -1e9);
    for d in [3, 1, 5, 0, 2, 4, 6] {
        let [r, third, fifth, ninth] = [0, 2, 4, 8].map(|k| pitch(old.key, scale, d + k));
        if fifth - r == 6.0 {
            continue;
        }
        let root = pcf(r);
        if Some(root) == sounding || root == dom[0] || root == land {
            continue;
        }
        let triad = [r, third, fifth].map(pcf);
        let up = pcf(dom[0] - root);
        let s = triad.iter().filter(|x| in_new.contains(x)).count() as f64
            + triad.iter().filter(|x| dom.contains(x)).count() as f64
            + if up == 5.0 {
                2.0
            } else if up == 2.0 {
                1.5
            } else if up == 7.0 {
                0.5
            } else {
                0.0
            }
            + if d == 3 { 0.25 } else { 0.0 };
        if s > score {
            score = s;
            best = if ninth - r == 14.0 { vec![triad[0], triad[1], triad[2], pcf(ninth)] } else { triad.to_vec() };
        }
    }
    best
}

/// a bridge: its notes, and the chords it goes through (seconds from its start, named; the last the new piece's
/// first, at the landing)
#[derive(Clone, Debug, PartialEq)]
pub struct Bridge {
    pub notes: Vec<TimedNote>,
    pub chords: Vec<(f64, String)>,
}

/// where a bridge sets out from: the old piece's beat (seconds; it stopped on one) and the chord it stopped on
#[derive(Clone, Debug, PartialEq)]
pub struct Handover {
    pub beat: f64,
    pub tones: Option<[f64; 5]>,
}

/// What the piano plays while the forest moves on (`sec`: from where the old piece stopped, on its beat, to the
/// landing): a chord between the two keys (pivot) on the old piece's beat, its root low and its tones climbing a beat
/// apart as the camera rises; then the dominant of the new piece's first chord with a fourth for its third and a ninth
/// when the new key has it, rolled up while the rows pass, a high note falling onto the landing chord's root over it;
/// the new piece's first bar resolves it. Each chord's voices move to the next chord's nearest tones. Soft.
pub fn bridge(old: &Composer, next: &mut Composer, sec: f64, handover: &Handover) -> Bridge {
    let night = old.night.clamp(0.0, 1.0);
    let low = round(-5.0 * night);
    let beat = handover.beat.min(sec / 6.0);
    let mut notes: Vec<TimedNote> = vec![];
    let mut chords = vec![];
    let mut play = |t: f64, midi: f64, end: f64, vel: f64, hand: Hand| {
        notes.push(TimedNote { t, midi, dur: (sec.min(end) - t).max(0.2), vel: vel * (1.0 - 0.2 * night), hand });
    };
    // where it lands: the new piece's first chord; its dominant sus4 add9, the tones the new key lacks left out
    let land = pcf(next.peek().tones[0]);
    let in_new: Vec<f64> = mood(next.season).scale.iter().map(|s| pcf(next.key as f64 + s)).collect();
    let dom: Vec<f64> = [7.0, 0.0, 2.0, 9.0].iter().map(|k| pcf(land + k)).enumerate().filter(|(i, x)| *i == 0 || in_new.contains(x)).map(|(_, x)| x).collect();
    // the voices: the chord the old piece stopped on, climbing from G3 (or the old key's tonic chord)
    let was: Vec<f64> = match &handover.tones {
        Some(t) => [0, 1, 2, 4].iter().map(|&k| t[k]).collect(),
        None => [0, 2, 4, 8].iter().map(|&k| pitch(old.key, &mood(old.season).scale, k)).collect(),
    };
    let mut m = 54.0 + low;
    let mut voices: Vec<f64> = was
        .iter()
        .map(|&p| {
            m = from(pcf(p), m + 1.0);
            m
        })
        .collect();
    // the pivot, if the journey has the beats for it: its root on the beat the old piece stopped on, its tones climbing
    let beats = (sec / beat + 1e-6).floor();
    let turn = if beats >= 5.0 { beat * (beats - 2.0).min(3f64.max(round((sec * 0.45) / beat))) } else { 0.0 };
    if turn > 0.0 {
        let chord = pivot(old, next, handover.tones.map(|t| pcf(t[0])), &dom, land);
        let minor = pcf(chord[1] - chord[0]) == 3.0;
        chords.push((0.0, format!("{}{}{}", old.spell(chord[0]), if minor { "m" } else { "" }, if chord.len() > 3 { "add9" } else { "" })));
        play(0.0, from(chord[0], 34.0 + low), turn + 0.3, 0.34, Hand::Lh);
        voices = led(&voices, &chord);
        let step = if turn >= beat * 5.0 { beat } else { beat / 2.0 };
        for (i, &p) in voices.iter().enumerate() {
            play(step * (i + 1) as f64, p, turn + 0.4, 0.3 - 0.02 * i as f64, Hand::Rh);
        }
    }
    // the dominant: its root deep, its voices rolled up, ringing into the landing
    chords.push((turn, format!("{}sus4{}", next.spell(dom[0]), if dom.contains(&pcf(land + 9.0)) { "add9" } else { "" })));
    play(turn, from(dom[0], 31.0 + low), sec, 0.3, Hand::Lh);
    voices = led(&voices, &dom);
    let roll = 0.17f64.min((sec - turn) / 10.0);
    for (i, &p) in voices.iter().enumerate() {
        play(turn + roll * i as f64, p, sec, 0.27 - 0.01 * i as f64, Hand::Rh);
    }
    // a high note on a beat, falling onto the landing chord's root (the dominant's fourth) a beat later
    let shimmer = beat * round((turn + (sec - turn) * 0.55) / beat);
    if shimmer > turn && shimmer + beat < sec - 0.3 {
        let high = from(if dom.contains(&pcf(land + 9.0)) { land + 9.0 } else { land + 2.0 }, 79.0 + low);
        play(shimmer, high, sec, 0.2, Hand::Rh);
        let fall = match pcf(high - land) {
            0.0 => 12.0,
            x => x,
        };
        play(shimmer + beat, high - fall, sec, 0.18, Hand::Rh);
    }
    chords.push((sec, next.peek().chord.clone()));
    Bridge { notes, chords }
}
