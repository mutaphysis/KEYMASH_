//! ground.ts: the terrain read from the text, and the floor's height, moss and hill at any x. f64 throughout, as JS.
use crate::rng::Mulberry32;

/// the world in view units (3.75 per cm); y up, the forest floor near y = 0. 10 m wide
pub struct World {
    pub x0: f64,
    pub x1: f64,
    pub top: f64,
    pub bottom: f64,
}
pub const WORLD: World = World { x0: -1875.0, x1: 1875.0, top: 1700.0, bottom: -2200.0 };

/// the ground's shape (ground.ts Terrain)
#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct Terrain {
    /// gentle swells, long to short: amplitude, frequency (per unit), phase
    pub waves: Vec<[f64; 3]>,
    /// mounds (height > 0) and hollows: centre x, width, height
    pub bumps: Vec<[f64; 3]>,
    /// depths below the surface where leafy humus turns dark, dark turns plain, plain turns stony
    pub bands: [f64; 3],
    /// where the soil's noise is read: a different place per text
    pub drift: [f64; 2],
    /// how thick the moss is along the floor, as waves around 1: amplitude, frequency, phase
    pub moss: Vec<[f64; 3]>,
    /// the mossy hill's cushions: centre x, half width left, half width right, top y
    pub ridge: Vec<[f64; 4]>,
}

pub const RIDGE_SPACING: f64 = 650.0;
pub const RIDGE_RISE: f64 = 80.0;
const RIDGE_DOME: f64 = 200.0;
const RIDGE_MERGE: f64 = 12.0;

/// the terrain from its stream (world.ts: 'terrain'); the order of draws is ground.ts readTerrain's, to the call
pub fn read_terrain(r: &mut Mulberry32) -> Terrain {
    let mut span = |a: f64, b: f64| a + (b - a) * r.next();
    let waves = vec![
        [span(16.0, 30.0), span(0.0018, 0.003), span(0.0, 6.3)],
        [span(7.0, 14.0), span(0.006, 0.009), span(0.0, 6.3)],
        [span(2.0, 5.0), span(0.02, 0.03), span(0.0, 6.3)],
    ];
    let mut bumps = Vec::new();
    for _ in 0..5 {
        let w = span(90.0, 260.0);
        let c = span(WORLD.x0, WORLD.x1);
        // sign(): r() < 0.5 ? -1 : 1, a draw of its own
        let sign = if span(0.0, 1.0) < 0.5 { -1.0 } else { 1.0 };
        bumps.push([c, w, sign * span(0.1, 0.3) * w]);
    }
    let b0 = span(190.0, 250.0);
    let b1 = b0 + span(90.0, 170.0);
    let b2 = b1 + span(120.0, 240.0);
    let drift = [span(-500.0, 500.0), span(-500.0, 500.0)];
    let moss = vec![[span(0.18, 0.3), span(0.0018, 0.0035), span(0.0, 6.3)], [span(0.08, 0.14), span(0.007, 0.012), span(0.0, 6.3)]];
    let n = ((WORLD.x1 - WORLD.x0) / RIDGE_SPACING).round() as usize + 2;
    let mut ridge = Vec::new();
    let mut centres = Vec::new();
    for i in 0..n {
        let c = WORLD.x0 + (i as f64 - 0.5 + span(-0.25, 0.25)) * RIDGE_SPACING;
        centres.push(c);
        let (wl, wr) = (span(172.0, 218.0), span(172.0, 218.0));
        ridge.push([c, wl, wr, height(&waves, &bumps, c) + RIDGE_RISE * span(0.85, 1.15)]);
    }
    for i in 0..n - 1 {
        let c = centres[i] + (centres[i + 1] - centres[i]) * span(0.4, 0.6);
        let (wl, wr) = (span(126.0, 167.0), span(126.0, 167.0));
        ridge.push([c, wl, wr, height(&waves, &bumps, c) + RIDGE_RISE * span(0.25, 0.6)]);
    }
    Terrain { waves, bumps, bands: [b0, b1, b2], drift, moss, ridge }
}

fn height(waves: &[[f64; 3]], bumps: &[[f64; 3]], x: f64) -> f64 {
    let mut y = 0.0;
    for [a, f, p] in waves {
        y += a * (x * f + p).sin();
    }
    for [c, w, h] in bumps {
        let d = (x - c) / w;
        y += h * (-(d * d)).exp();
    }
    y
}

impl Terrain {
    /// the top of the forest floor at x
    pub fn height_at(&self, x: f64) -> f64 {
        height(&self.waves, &self.bumps, x)
    }

    /// how thick the moss is at x: 1 as photographed, within MOSS_RANGE
    pub fn moss_at(&self, x: f64) -> f64 {
        let mut s = 1.0;
        for [a, f, p] in &self.moss {
            s += a * (x * f + p).sin();
        }
        s.clamp(MOSS_RANGE[0], MOSS_RANGE[1])
    }

    /// the top of the mossy hill behind the floor at x: its cushions' domes joined by a smooth maximum
    pub fn ridge_at(&self, x: f64) -> f64 {
        let dome = |r: &[f64; 4]| {
            let [c, wl, wr, top] = *r;
            let d = (x - c) / if x < c { wl } else { wr };
            top - RIDGE_DOME * (1.0 - (1.0 - d * d).max(0.0).sqrt())
        };
        let mut base = -RIDGE_DOME;
        for [a, f, p] in &self.waves {
            base += a * (x * f + p).sin();
        }
        let top = self.ridge.iter().map(dome).fold(base, f64::max);
        // added up in the TS order: the base's term first
        let mut sum = ((base - top) / RIDGE_MERGE).exp();
        for r in &self.ridge {
            sum += ((dome(r) - top) / RIDGE_MERGE).exp();
        }
        top + RIDGE_MERGE * sum.ln()
    }
}

pub const MOSS_RANGE: [f64; 2] = [0.6, 1.45];

/// the strip's scale (ground.ts): one strip width covers STRIP_TILE view units of the curve
pub const STRIP_TILE: f64 = 335.0;
/// how far a tree's foot stands in the floor: about 7 cm into the dense moss
pub const TREE_SINK: f64 = 45.0;
pub const STRIP_LIFT: f64 = 0.1;
pub const STRIP_MOSS: f64 = 0.57;
/// the pictures' sizes (assets/manifest.json: tex-ground 1376 × 589, tex-soil-0 479 wide); tests/terrain.rs checks
pub const GROUND_PICTURE: [f64; 2] = [1376.0, 589.0];
pub const SOIL_PICTURE_W: f64 = 479.0;
pub const STRIP_H: f64 = STRIP_TILE * GROUND_PICTURE[1] / GROUND_PICTURE[0];
pub const SOIL_TILE: f64 = SOIL_PICTURE_W * STRIP_TILE / GROUND_PICTURE[0];
