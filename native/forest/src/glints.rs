//! glints.ts: when buried treasure catches the light. A piece the camera comes to rest on, near the view's middle and
//! big enough to look at, glints once it has been there a moment, then again with the piano's strong chords, never two
//! within GLINT_GAP. The buried layer feeds it the view, the clock and the piano each frame.
pub const GLINT_MIDDLE: f64 = 0.25;
pub const GLINT_SIZE: f64 = 0.2;
pub const GLINT_WIDEST: f64 = 360.0;
pub const GLINT_SETTLE: f64 = 0.6;
pub const GLINT_GAP: f64 = 1.5;
pub const GLINT_ACCENT: f64 = 1.4;
pub const NEVER: f64 = 1e3;

/// a piece of treasure: its centre in the world, its reach (view units)
#[derive(Clone, Copy, Debug)]
pub struct Piece {
    pub x: f64,
    pub y: f64,
    pub r: f64,
}

pub struct Glints {
    pub pieces: Vec<Piece>,
    held: Vec<f64>,
    at: Vec<f64>,
    count: Vec<f64>,
    last: f64,
}

impl Glints {
    pub fn new(pieces: Vec<Piece>) -> Glints {
        let n = pieces.len();
        Glints { pieces, held: vec![0.0; n], at: vec![f64::NEG_INFINITY; n], count: vec![0.0; n], last: f64::NEG_INFINITY }
    }

    /// a frame at clock `time`, `dt` after the last, the view's centre and half height, the piano's accent
    pub fn step(&mut self, time: f64, dt: f64, view: [f64; 3], accent: f64) {
        if time == self.last {
            return;
        }
        self.last = time;
        let [vx, vy, hh] = view;
        for (i, p) in self.pieces.iter().enumerate() {
            let near = (p.x - vx).abs().max((p.y - vy).abs()) < GLINT_MIDDLE * hh;
            if !near || p.r < GLINT_SIZE * hh || hh > GLINT_WIDEST {
                self.held[i] = 0.0;
                continue;
            }
            let was = self.held[i];
            let held = was + dt;
            self.held[i] = held;
            if time - self.at[i] < GLINT_GAP {
                continue;
            }
            let settled = was < GLINT_SETTLE && held >= GLINT_SETTLE;
            if settled || (held >= GLINT_SETTLE && accent >= GLINT_ACCENT) {
                self.at[i] = time;
                self.count[i] += 1.0;
            }
        }
    }

    /// per piece two floats: seconds since its last glint (NEVER if none), how many it has had
    pub fn write(&self, time: f64, out: &mut [f64]) {
        for i in 0..self.pieces.len() {
            out[i * 2] = NEVER.min(time - self.at[i]);
            out[i * 2 + 1] = self.count[i];
        }
    }
}
