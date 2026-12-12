//! trees.ts: a row of trunks across the world, each its own picture, lean, size, bark and leaves.
use crate::rng::Mulberry32;

/// the trunks a forest is made of: tree frames of the library, each on a page of its own with its relief
pub const TRUNK_FRAMES: [&str; 14] = [
    "trees-a/03",
    "trunk-beech/00",
    "trunk-hornbeam/00",
    "trunk-oak/00",
    "trunk-forked/00",
    "trunks-row-a/00",
    "trunks-row-a/01",
    "trunks-row-a/02",
    "trunks-row-a/03",
    "trunks-row-a/04",
    "trunks-row-b/01",
    "trunks-row-b/02",
    "trunks-row-b/03",
    "trunks-row-b/04",
];
/// how many pictures the library has (trees.ts TRUNKS)
pub const TRUNKS: usize = TRUNK_FRAMES.len();
pub const TREE_SCALE: f64 = 1.2;
pub const TREES_MIN: usize = 5;
pub const TREES_MAX: usize = 8;
pub const DEPTH_SHRINK: f64 = 0.16;
const STRETCH: [f64; 2] = [1.05, 1.45];
const UNIQUE: usize = 7;
/// the kinds of leaves: birch, oak, beech, maple
pub const LEAVES: usize = 4;

#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct Tree {
    pub x: f64,
    pub trunk: usize,
    pub flip: bool,
    pub tilt: f64,
    pub scale: f64,
    pub stretch: f64,
    pub tint: [f64; 3],
    pub saturation: f64,
    pub seed: [f64; 2],
    pub climb: f64,
    pub leaves: usize,
    pub foliage: [f64; 3],
    pub pace: f64,
    pub depth: f64,
}

/// the trees of a text from its stream, spread over x0 … x1, their pictures out of `trunks` (every one by default).
/// The draws come in readTrees' order, to the call
pub fn read_trees(r: &mut Mulberry32, x0: f64, x1: f64, trunks: &[usize]) -> Vec<Tree> {
    let n = TREES_MIN + (r.next() * (TREES_MAX - TREES_MIN + 1) as f64).floor() as usize;
    let slot = (x1 - x0) / n as f64;
    let mut trees = Vec::with_capacity(n);
    let mut recent: Vec<usize> = Vec::new();
    let unique = UNIQUE.min(trunks.len().saturating_sub(1));
    let mut last_leaves: Option<usize> = None;
    let back_first = r.next() < 0.5;
    for i in 0..n {
        let free: Vec<usize> = trunks.iter().copied().filter(|k| !recent.contains(k)).collect();
        let trunk = free[(r.next() * free.len() as f64).floor() as usize];
        recent.push(trunk);
        if recent.len() > unique {
            recent.remove(0);
        }
        let leaves = match last_leaves {
            None => (r.next() * LEAVES as f64).floor() as usize,
            Some(l) => (l + 1 + (r.next() * (LEAVES - 1) as f64).floor() as usize) % LEAVES,
        };
        last_leaves = Some(leaves);
        let mut span = |a: f64, b: f64| a + (b - a) * r.next();
        let light = span(0.86, 1.1);
        let warm = span(-0.05, 0.06);
        let leaf_light = span(0.9, 1.08);
        let leaf_warm = span(-0.05, 0.05);
        let leaf_green = span(-0.04, 0.05);
        let depth = if (i % 2 == 0) == back_first { span(0.6, 1.0) } else { span(0.0, 0.3) };
        let x = x0 + (i as f64 + 0.5 + span(-0.22, 0.22)) * slot;
        let flip = span(0.0, 1.0) < 0.5;
        let tilt = span(-0.045, 0.045);
        let scale = span(0.92, 1.1) * (1.0 - DEPTH_SHRINK * depth);
        let stretch = span(STRETCH[0], STRETCH[1]);
        let saturation = span(0.75, 1.15);
        let seed = [span(-300.0, 300.0), span(-300.0, 300.0)];
        let climb = span(0.7, 1.35);
        let pace = span(-1.0, 1.0);
        trees.push(Tree {
            x,
            trunk,
            flip,
            tilt,
            scale,
            stretch,
            tint: [light * (1.0 + warm), light, light * (1.0 - warm)],
            saturation,
            seed,
            climb,
            leaves,
            foliage: [leaf_light * (1.0 + leaf_warm), leaf_light * (1.0 + leaf_green), leaf_light * (1.0 - leaf_warm)],
            pace,
            depth,
        });
    }
    trees
}

/// every picture of the library
pub fn all_trunks() -> Vec<usize> {
    (0..TRUNKS).collect()
}
