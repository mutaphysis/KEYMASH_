//! src/ui/budget.ts: a slow device draws fewer pixels. Watches how fast frames come and steps down a ladder of pixel
//! budgets, never up on its own (stepping back up would make a borderline device flicker between sizes). Frames while
//! the app is away (the host says so: hidden, in the background) don't count, and coming back returns to the last
//! budget whose frames came fast enough: a throttled background app is not a slow device.

/// pixel budgets for the scene target, largest first (the renderer puts "a pixel per output pixel" on top)
pub const LADDER: [f64; 7] = [1400000.0, 900000.0, 600000.0, 420000.0, 300000.0, 210000.0, 150000.0];
/// above this many pixels a frame must come within 24 ms; at and below it only one slower than 58 ms is too slow
const SHARP: f64 = 420000.0;
/// frames are judged in windows of this many
const WINDOW: usize = 30;
/// a gap this long (ms) between two frames means the app was away
const GAP: f64 = 500.0;
/// frames after coming back that are not judged: the first ones are slow while the GPU wakes up
const SETTLE: u32 = 30;

pub struct PixelBudget {
    ladder: Vec<f64>,
    i: usize,
    /// the rung whose last window of frames came in fast enough
    good: Option<usize>,
    last: Option<f64>,
    times: Vec<f64>,
    away: bool,
    settle: u32,
}

impl PixelBudget {
    pub fn new(ladder: Vec<f64>, start: usize) -> PixelBudget {
        let i = start.min(ladder.len() - 1);
        PixelBudget { ladder, i, good: None, last: None, times: vec![], away: false, settle: 0 }
    }

    /// pixels allowed now
    pub fn pixels(&self) -> f64 {
        self.ladder[self.i]
    }

    /// scale per side (at most 1) that fits w × h pixels into the budget
    pub fn scale(&self, w: u32, h: u32) -> f64 {
        (self.pixels() / (w as f64 * h as f64).max(1.0)).sqrt().min(1.0)
    }

    /// the app is away (hidden, in the background): its frames say nothing about the device
    pub fn away(&mut self) {
        self.away = true;
        self.times.clear();
    }

    /// once per drawn frame, `now` in ms; true when the budget has just changed. A frame drawn with no time passing
    /// (dt 0: a start's first frame) is not the loop's and says nothing
    pub fn frame(&mut self, dt: f64, now: f64) -> bool {
        if dt <= 0.0 {
            return false;
        }
        let mut moved = false;
        if self.away || self.last.is_some_and(|l| now - l >= GAP) {
            self.away = false;
            self.times.clear();
            self.settle = SETTLE;
            if let Some(g) = self.good.filter(|&g| g < self.i) {
                self.i = g;
                moved = true;
            }
        } else if let Some(l) = self.last {
            if self.settle > 0 {
                self.settle -= 1;
            } else {
                self.times.push(now - l);
            }
            if self.times.len() >= WINDOW {
                let mean = self.times.iter().sum::<f64>() / self.times.len() as f64;
                self.times.clear();
                if mean <= if self.pixels() > SHARP { 24.0 } else { 58.0 } {
                    self.good = Some(self.i);
                } else if self.i < self.ladder.len() - 1 {
                    self.i += 1;
                    moved = true;
                }
            }
        }
        self.last = Some(now);
        moved
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_down_when_slow_and_back_to_the_good_rung_after_away() {
        let mut b = PixelBudget::new([f64::INFINITY].into_iter().chain(LADDER).collect(), 0);
        let mut t = 0.0;
        // fast frames: the top rung is good
        for _ in 0..40 {
            t += 16.0;
            b.frame(0.016, t);
        }
        assert_eq!(b.pixels(), f64::INFINITY);
        // slow frames step it down
        for _ in 0..70 {
            t += 40.0;
            b.frame(0.04, t);
        }
        assert!(b.pixels() < f64::INFINITY);
        // away and back: the last good rung again
        b.away();
        assert!(b.frame(0.016, t + 16.0));
        assert_eq!(b.pixels(), f64::INFINITY);
    }
}
