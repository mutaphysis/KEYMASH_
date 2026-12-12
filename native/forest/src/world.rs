//! world.ts: a text's random streams. Only the terrain's so far.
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
