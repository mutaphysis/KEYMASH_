//! world.ts: a text's random streams, and a slice read from them.
use crate::rng::{hash, Mulberry32};

/// the salt of stream `name` in a slice (world.ts saltOf): the first slice keeps the salts main's readers had
pub fn salt_of(name: &str, slice: u32) -> u32 {
    if slice != 0 {
        return hash(&format!("{slice}\u{0}{name}"));
    }
    match name {
        "terrain" => 0,
        "buried" => 0x9e3779b9,
        "trees" => 0x27d4eb2f,
        "crown" => 0x85ebca6b,
        _ => hash(name),
    }
}

/// stream `name` of slice `slice` of the text whose hash is `seed` (rng::hash)
pub fn stream(seed: u32, name: &str, slice: u32) -> Mulberry32 {
    Mulberry32::new(seed ^ salt_of(name, slice))
}

use crate::climate::{read_climate, Climate};
use crate::crown::{read_crown, read_flecks, tree_season, Crown, Flecks};
use crate::far::{fresh_trunks, read_far, FarRow};
use crate::ground::{read_terrain, Terrain, WORLD};
use crate::lexicon::{read_words_units, Words};
use crate::rng::hash_units;
use crate::trees::{all_trunks, read_trees, Tree};

/// a slice of a text's forest, read up to its climate (world.ts readWorld; the later stages are still to port)
pub struct World {
    pub words: Words,
    pub terrain: Terrain,
    pub trees: Vec<Tree>,
    pub crown: Crown,
    pub flecks: Flecks,
    /// the far woods, back to front
    pub far: Vec<FarRow>,
    pub climate: Climate,
}

pub fn read_world(src: &str) -> World {
    read_world_units(&src.encode_utf16().collect::<Vec<_>>())
}

/// the first slice of the text given as UTF-16 units (as JS holds it)
pub fn read_world_units(units: &[u16]) -> World {
    let seed = hash_units(units.iter().copied());
    let words = read_words_units(units);
    let terrain = read_terrain(&mut stream(seed, "terrain", 0));
    let trees = read_trees(&mut stream(seed, "trees", 0), WORLD.x0, WORLD.x1, &all_trunks());
    let mut crown = read_crown(&mut stream(seed, "crown", 0), &trees, WORLD.x0, WORLD.x1);
    let flecks = read_flecks(&mut stream(seed, "flecks", 0));
    // the back row's fresh trunks from a stream of their own, so the rows in front read as they did without them
    let fresh = fresh_trunks(&mut stream(seed, "far.fresh", 0), &trees);
    let far = read_far(&mut stream(seed, "far", 0), &trees, WORLD.x0, WORLD.x1, |k| read_terrain(&mut stream(seed, "terrain", k)), &fresh);
    let climate = read_climate(&words, stream(seed, "climate", 0).next(), crown.season);
    // the one place weather and words may move the season the crown drew: the crown turns to it
    if climate.season != crown.season {
        crown.season = climate.season;
        crown.seasons = trees.iter().map(|t| tree_season(climate.season, t)).collect();
    }
    World { words, terrain, trees, crown, flecks, far, climate }
}
