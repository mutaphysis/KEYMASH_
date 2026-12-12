//! The port reads what the TS readers read: fixtures/terrain.json (`bun native/forest/fixtures/terrain.ts`).
use forest::floor::{build, AT_STRIDE, STRIDE};
use forest::ground::{read_terrain, Terrain, GROUND_PICTURE, SOIL_PICTURE_W};
use forest::rng::hash_units;
use forest::world::stream;

#[derive(serde::Deserialize)]
struct Case {
    /// the text's UTF-16 code units (it may hold a lone surrogate)
    units: Vec<u16>,
    terrain: Terrain,
    every: usize,
    verts: Vec<f64>,
    at: Vec<f64>,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!("../fixtures/terrain.json")).unwrap()
}

/// equal, or a few ulps apart: Math.sin and exp may round the last bit unlike the platform's libm
fn close(a: f64, b: f64, what: &str) {
    let tol = 1e-9 * a.abs().max(b.abs()).max(1.0);
    assert!((a - b).abs() <= tol, "{what}: {a} vs {b}");
}

#[test]
fn terrain_matches_ts() {
    for c in cases() {
        let t = read_terrain(&mut stream(hash_units(c.units.iter().copied()), "terrain", 0));
        let flat = |t: &Terrain| -> Vec<f64> {
            let mut v = Vec::new();
            t.waves.iter().chain(&t.bumps).chain(&t.moss).for_each(|w| v.extend(w));
            v.extend(t.bands);
            v.extend(t.drift);
            t.ridge.iter().for_each(|r| v.extend(r));
            v
        };
        let (mine, theirs) = (flat(&t), flat(&c.terrain));
        assert_eq!(mine.len(), theirs.len(), "{:?}", c.units);
        for (i, (a, b)) in mine.iter().zip(&theirs).enumerate() {
            close(*a, *b, &format!("{:?} terrain[{i}]", c.units));
        }
    }
}

#[test]
fn floor_matches_ts() {
    for c in cases() {
        let f = build(&c.terrain);
        let n = 3 * STRIDE;
        for (k, col) in c.verts.chunks(n).enumerate() {
            let i = k * c.every;
            for (j, b) in col.iter().enumerate() {
                let a = f.verts[i * n + j] as f64;
                // f32s: a libm ulp in a double may round to the neighbouring float
                assert!((a - b).abs() <= 1e-4 * b.abs().max(1.0), "{:?} column {i} vert float {j}: {a} vs {b}", c.units);
            }
        }
        for (k, col) in c.at.chunks(AT_STRIDE).enumerate() {
            let i = k * c.every;
            for (j, b) in col.iter().enumerate() {
                let a = f.at[i * AT_STRIDE + j] as f64;
                assert!((a - b).abs() <= 1e-4 * b.abs().max(1.0), "{:?} column {i} at {j}: {a} vs {b}", c.units);
            }
        }
    }
}

#[test]
fn picture_sizes_match_the_manifest() {
    let m: serde_json::Value = serde_json::from_str(include_str!("../../../src/modes/mycelium/assets/manifest.json")).unwrap();
    let t = &m["textures"];
    assert_eq!(t["ground"]["w"].as_f64(), Some(GROUND_PICTURE[0]));
    assert_eq!(t["ground"]["h"].as_f64(), Some(GROUND_PICTURE[1]));
    assert_eq!(t["soil-0"]["w"].as_f64(), Some(SOIL_PICTURE_W));
}
