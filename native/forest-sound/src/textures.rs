//! The made voices' textures (sound/wind.ts, rain.ts, crickets.ts): noise, leaf ticks, rain's patter, crickets'
//! songs. Pure and seeded, so they are the same every time; made once, at RATE, played at any context's rate.
use std::f64::consts::PI;
use std::sync::OnceLock;

/// the textures' rate
pub const RATE: f64 = 44100.0;

/// a tiny seeded random (xorshift), as wind.ts's rng
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Rng {
        Rng(if seed == 0 { 1 } else { seed })
    }
    pub fn next(&mut self) -> f64 {
        let mut s = self.0;
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        self.0 = s;
        s as f64 / 4294967296.0
    }
}

/// a random seed from the clock: where a loop starts (Math.random on the web)
pub fn loose() -> Rng {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.subsec_nanos() ^ d.as_secs() as u32);
    Rng::new(t | 1)
}

pub fn white(sec: f64, seed: u32) -> Vec<f32> {
    let mut r = Rng::new(seed);
    (0..(RATE * sec) as usize).map(|_| (r.next() * 2.0 - 1.0) as f32).collect()
}

/// brown noise: each sample a little walk from the last
pub fn brown(sec: f64, seed: u32) -> Vec<f32> {
    let mut r = Rng::new(seed);
    let mut last = 0.0f32;
    (0..(RATE * sec) as usize)
        .map(|_| {
            last = (last + 0.02 * (r.next() * 2.0 - 1.0) as f32) / 1.02;
            last * 3.5
        })
        .collect()
}

/// a tick: how long its burst lasts (s), the band it rings in (Hz), how sharply (Q), how loud, how uneven
#[derive(Clone, Copy)]
pub struct Tick {
    pub len: [f64; 2],
    pub f: [f64; 2],
    pub q: [f64; 2],
    pub amp: f64,
    pub skew: f64,
}

pub const GREEN: Tick = Tick { len: [0.002, 0.007], f: [2000.0, 6500.0], q: [1.0, 2.5], amp: 0.6, skew: 1.5 };
pub const DRY: Tick = Tick { len: [0.0015, 0.0055], f: [2500.0, 8500.0], q: [3.0, 8.0], amp: 0.9, skew: 1.6 };
/// a raindrop on a leaf, on the litter, a drip from the crown
pub const TAP: Tick = Tick { len: [0.001, 0.003], f: [900.0, 3500.0], q: [3.0, 8.0], amp: 0.9, skew: 2.0 };
pub const THUD: Tick = Tick { len: [0.002, 0.006], f: [400.0, 1600.0], q: [1.0, 2.5], amp: 0.8, skew: 1.8 };
pub const DRIP: Tick = Tick { len: [0.002, 0.004], f: [1400.0, 3600.0], q: [6.0, 12.0], amp: 1.0, skew: 0.5 };

/// one tick into `d` from sample `start` (wrapping round its end): decaying noise through a two-pole resonator
pub fn add_tick(d: &mut [f32], start: usize, tick: &Tick, r: &mut Rng) {
    let mut span = |a: [f64; 2]| a[0] + r.next() * (a[1] - a[0]);
    let n = d.len();
    let len = (RATE * span(tick.len)) as usize;
    let f = span(tick.f);
    let q = span(tick.q);
    let w = 2.0 * PI * f / RATE;
    let rad = (-w / (2.0 * q)).exp();
    let (c1, c2) = (2.0 * rad * w.cos(), -rad * rad);
    let amp = r.next().powf(tick.skew) * tick.amp;
    let (mut y1, mut y2) = (0.0, 0.0);
    for i in 0..len * 3 {
        let env = if i < len { (-4.0 * i as f64 / len as f64).exp() } else { 0.0 };
        let x = (r.next() * 2.0 - 1.0) * env * amp;
        let y = x + c1 * y1 + c2 * y2;
        y2 = y1;
        y1 = y;
        d[(start + i) % n] += (y * (1.0 - rad)) as f32;
    }
}

/// a rustle: `sec` seconds of ticks at `density` a second on average, the density wandering; loops seamlessly
pub fn rustle(sec: f64, density: f64, tick: &Tick, seed: u32) -> Vec<f32> {
    let n = (RATE * sec) as usize;
    let mut d = vec![0.0f32; n];
    let mut r = Rng::new(seed);
    let swells: Vec<(f64, f64, f64)> = (0..5).map(|_| ((1.0 + (r.next() * 4.0).floor()) / sec, r.next() * PI * 2.0, 0.3 + r.next() * 0.5)).collect();
    let at = |t: f64| (1.0 + swells.iter().fold(0.0, |s, w| s + w.2 * (2.0 * PI * w.0 * t + w.1).sin())).max(0.05);
    let mut t = 0.0;
    while t < sec {
        t += -(1.0 - r.next()).ln() / (density * at(t));
        add_tick(&mut d, (t * RATE) as usize, tick, &mut r);
    }
    d
}

/// patter: a rustle's taps, and clusters of them on top (a leaf letting go of what it gathered)
pub fn patter(sec: f64, density: f64, clusters: f64, tick: &Tick, seed: u32) -> Vec<f32> {
    let mut d = rustle(sec, density, tick, seed);
    let mut r = Rng::new(seed ^ 0x5bd1);
    let mut t = 0.0;
    loop {
        t += -(1.0 - r.next()).ln() / clusters;
        if t >= sec {
            break;
        }
        let n = 2 + (r.next() * 15.0).floor() as usize;
        let mut at = t;
        for _ in 0..n {
            add_tick(&mut d, (at * RATE) as usize, tick, &mut r);
            let u = r.next();
            at += 0.006 + 0.034 * u * u * (1.0 + u) * 0.5;
        }
    }
    d
}

/// a cricket's song: pitch (Hz), its pulses (length and gap, s), how many a chirp (0: a trill), how often it chirps
#[derive(Clone, Copy)]
pub struct Song {
    pub f: f64,
    pub pulse: f64,
    pub gap: f64,
    pub pulses: u32,
    pub period: f64,
}

pub fn song_of(trill: bool, seed: u32) -> Song {
    let mut r = Rng::new(seed.wrapping_mul(7919).wrapping_add(1));
    let mut span = |a: f64, b: f64| a + r.next() * (b - a);
    if trill {
        Song { f: span(2600.0, 3200.0), pulse: span(0.012, 0.016), gap: span(0.006, 0.01), pulses: 0, period: 0.0 }
    } else {
        let f = span(4000.0, 5200.0);
        let pulse = span(0.011, 0.017);
        let gap = span(0.012, 0.02);
        let pulses = 3 + (span(0.0, 1.0) * 3.0).floor() as u32;
        let period = span(0.3, 0.48);
        Song { f, pulse, gap, pulses, period }
    }
}

/// a cricket's song as a loop of `sec` seconds: chirps on their beat a little unsteady, or a trill with a slow swell;
/// each pulse a tone falling a few per cent with a second harmonic, its edges rounded
pub fn song(s: &Song, sec: f64, seed: u32) -> Vec<f32> {
    let n = (RATE * sec) as usize;
    let mut d = vec![0.0f32; n];
    let mut r = Rng::new(seed);
    let pulse = |d: &mut [f32], r: &mut Rng, start: usize, amp: f64| {
        let len = (s.pulse * (0.9 + 0.2 * r.next()) * RATE) as usize;
        let edge = ((0.0015 * RATE) as usize).max(1) as f64;
        let f = s.f * (0.99 + 0.02 * r.next());
        let mut ph = 0.0;
        for i in 0..len {
            let k = i as f64 / len as f64;
            ph += 2.0 * PI * f * (1.0 - 0.04 * k) / RATE;
            let env = 1f64.min(i as f64 / edge).min((len - i) as f64 / edge);
            let e = env * env * (3.0 - 2.0 * env);
            d[(start + i) % n] += (amp * e * (ph.sin() + 0.15 * (2.0 * ph + 0.6).sin())) as f32;
        }
    };
    let step = s.pulse + s.gap;
    if s.pulses > 0 {
        let chirps = ((sec / s.period + 0.5).floor()).max(1.0);
        let period = sec / chirps;
        for c in 0..chirps as usize {
            let at = c as f64 * period + (r.next() - 0.5) * 0.08 * period;
            let amp = 0.75 + 0.25 * r.next();
            for p in 0..s.pulses {
                let a = amp * if p == 0 { 0.7 } else { 1.0 };
                pulse(&mut d, &mut r, (((at + p as f64 * step + sec) % sec) * RATE) as usize, a);
            }
        }
    } else {
        let pulses = ((sec / step + 0.5).floor()).max(1.0);
        let each = sec / pulses;
        for p in 0..pulses as usize {
            let swell = 0.75 + 0.25 * (2.0 * PI * p as f64 / pulses + seed as f64).sin();
            let amp = swell * (0.9 + 0.1 * r.next());
            pulse(&mut d, &mut r, (p as f64 * each * RATE) as usize, amp);
        }
    }
    let peak = d.iter().fold(0.0f32, |m, x| m.max(x.abs()));
    if peak > 0.0 {
        d.iter_mut().for_each(|x| *x /= peak);
    }
    d
}

/// the wind's: the roar's noise, per side the rustles (sparse and dense, green and dry), the whistles' wobble, white
/// noise (a creak's friction, the rain's hiss)
pub struct WindTextures {
    pub air: Vec<f32>,
    pub sides: [[Vec<f32>; 4]; 2],
    pub wobble: [Vec<f32>; 2],
    pub grain: Vec<f32>,
}

/// made once: the rustles are 7 s and 5 s loops, never in step, each side its own seeds
pub fn wind() -> &'static WindTextures {
    static T: OnceLock<WindTextures> = OnceLock::new();
    T.get_or_init(|| WindTextures {
        air: brown(4.0, 3),
        sides: [0, 1].map(|i| [rustle(7.0, 120.0, &GREEN, 11 + i), rustle(5.0, 700.0, &GREEN, 21 + i), rustle(7.0, 90.0, &DRY, 31 + i), rustle(5.0, 500.0, &DRY, 41 + i)]),
        wobble: [brown(3.0, 51), brown(3.0, 52)],
        grain: white(2.0, 61),
    })
}

/// the rain's: per side the patter sparse and dense and the thuds; the far patter; single drips
pub struct RainTextures {
    pub sides: [[Vec<f32>; 3]; 2],
    pub far: Vec<f32>,
    pub drips: Vec<Vec<f32>>,
}

/// clusters of drops in the patter a second at the rain's fullest
const CLUSTERS: f64 = 3.0;

pub fn rain() -> &'static RainTextures {
    static T: OnceLock<RainTextures> = OnceLock::new();
    T.get_or_init(|| RainTextures {
        sides: [0, 1].map(|i| [patter(7.0, 90.0, CLUSTERS * 0.4, &TAP, 71 + i), patter(5.0, 700.0, CLUSTERS, &TAP, 81 + i), rustle(6.0, 70.0, &THUD, 91 + i)]),
        far: rustle(6.3, 1600.0, &TAP, 97),
        drips: (0..12)
            .map(|k| {
                let mut d = vec![0.0f32; (RATE * 0.12) as usize];
                add_tick(&mut d, 0, &DRIP, &mut Rng::new(101 + k));
                // its own loudness is the gain's
                let peak = d.iter().fold(0.0f32, |m, x| m.max(x.abs()));
                if peak > 0.0 {
                    d.iter_mut().for_each(|x| *x /= peak);
                }
                d
            })
            .collect(),
    })
}

/// the crickets in a field: trill or chirp, place (pan, distance 0 near … 1 far), seed
pub const FIELD: [(bool, f64, f64, u32); 8] =
    [(false, -0.6, 0.2, 11), (false, 0.45, 0.35, 12), (false, 0.85, 0.7, 13), (false, -0.25, 0.6, 14), (false, -0.9, 0.9, 15), (false, 0.15, 1.0, 16), (true, 0.6, 0.55, 21), (true, -0.5, 0.85, 22)];

/// a loop per cricket of the field, their lengths apart so they never line up again
pub fn crickets() -> &'static [Vec<f32>] {
    static T: OnceLock<Vec<Vec<f32>>> = OnceLock::new();
    T.get_or_init(|| FIELD.iter().enumerate().map(|(i, &(trill, _, _, seed))| song(&song_of(trill, seed), 4.1 + 0.73 * i as f64, seed)).collect())
}
