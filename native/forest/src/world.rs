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
use crate::buried::{read_buried, Buried};
use crate::far::{fresh_trunks, read_far, FarRow};
use crate::ground::TREE_SINK;
use crate::manifest::Manifest;
use crate::hyphae::{read_hyphae, Hyphae};
use crate::roots::{read_roots, Root};
use crate::undergrowth::{read_plants, read_shrooms, Plant, Shroom};
use crate::space::{Soil, Surface, SurfaceKind};
use crate::trees::{TREE_SCALE, TRUNK_FRAMES};
use crate::ground::{read_terrain, Terrain, WORLD};
use crate::lexicon::{read_words_units, Words};
use crate::rng::hash_units;
use crate::trees::{all_trunks, read_trees, Tree};

/// what a slice stands on when the forest flies on to it: the far woods' front row, its trees on its terrain. The
/// text gives the rest
#[derive(Clone, Debug, PartialEq)]
pub struct Stand {
    pub trees: Vec<Tree>,
    pub terrain: Terrain,
}

/// what else a world is read from than its text (world.ts WorldOptions)
#[derive(Clone, Debug, Default)]
pub struct WorldOptions {
    /// which slice of the text's forest: 0 the first, each further one a forest of its own
    pub slice: u32,
    /// the session's climate going on, when this slice comes after another
    pub ongoing: Option<Climate>,
    /// what it stands on, else its terrain and trees from its own streams
    pub stand: Option<Stand>,
}

/// a slice of a text's forest (world.ts readWorld, readGround)
pub struct World {
    /// which slice it is, and whether its climate is the session's going on (Ground.carried)
    pub slice: u32,
    pub carried: bool,
    pub words: Words,
    pub terrain: Terrain,
    pub trees: Vec<Tree>,
    pub crown: Crown,
    pub flecks: Flecks,
    /// the far woods, back to front
    pub far: Vec<FarRow>,
    pub climate: Climate,
    pub buried: Vec<Buried>,
    pub roots: Vec<Root>,
    pub hyphae: Hyphae,
    pub plants: Vec<Plant>,
    pub shrooms: Vec<Shroom>,
    /// how the camera's story ends this forest (story.ts FINALES), 0 … 1
    pub finale: f64,
    /// the readers' claims (world.ts keeps them in its World, the ground doesn't carry them)
    pub soil: Soil,
    pub surface: Surface,
}

/// a trunk's foot where it meets the floor, left and right of its anchor in library units (unmirrored), in TRUNKS
/// order (world.ts FEET)
const FEET: [[f64; 2]; 14] = [
    [-150.0, 169.0],
    [-114.0, 124.0],
    [-119.0, 130.0],
    [-64.0, 85.0],
    [-94.0, 91.0],
    [-106.0, 109.0],
    [-120.0, 122.0],
    [-105.0, 105.0],
    [-107.0, 95.0],
    [-120.0, 117.0],
    [-112.0, 114.0],
    [-109.0, 109.0],
    [-127.0, 126.0],
    [-119.0, 116.0],
];
/// a tree stands in front (its bark a walk) when it is less than this far back; the bark's walk ends this far under
/// the lowest leaves over its trunk
const FRONT: f64 = 0.5;
const BARK_GAP: f64 = 60.0;

/// the library's manifest, which the readers measure pictures by
pub fn manifest() -> &'static Manifest {
    static M: std::sync::OnceLock<Manifest> = std::sync::OnceLock::new();
    M.get_or_init(|| Manifest::parse(include_str!("../../../src/modes/mycelium/assets/manifest.json")).expect("manifest"))
}

pub fn read_world(src: &str) -> World {
    read_world_units(&src.encode_utf16().collect::<Vec<_>>())
}

/// the first slice of the text given as UTF-16 units (as JS holds it)
pub fn read_world_units(units: &[u16]) -> World {
    read_world_with(units, &WorldOptions::default())
}

/// slice `o.slice` of the text given as UTF-16 units, standing on `o.stand`, in `o.ongoing`
pub fn read_world_with(units: &[u16], o: &WorldOptions) -> World {
    let seed = hash_units(units.iter().copied());
    let slice = o.slice;
    let words = read_words_units(units);
    let terrain_of = |k: u32| read_terrain(&mut stream(seed, "terrain", k));
    let terrain = match &o.stand {
        Some(s) => s.terrain.clone(),
        None => terrain_of(slice),
    };
    let m = manifest();
    let mut soil = Soil::new(&terrain);
    let mut surface = Surface::new(&terrain);
    let trees = match &o.stand {
        Some(s) => s.trees.clone(),
        None => read_trees(&mut stream(seed, "trees", slice), WORLD.x0, WORLD.x1, &all_trunks()),
    };
    for t in &trees {
        let k = TREE_SCALE * t.scale;
        let [l, r] = FEET[t.trunk];
        let (a, b) = if t.flip { (-r, -l) } else { (l, r) };
        surface.claim(SurfaceKind::Trunk, "trees", t.x + a * k, t.x + b * k, None);
    }
    let mut crown = read_crown(&mut stream(seed, "crown", slice), &trees, WORLD.x0, WORLD.x1);
    // the crown lays the bark's walks: it alone knows how low its leaves hang over each trunk
    let feet: Vec<usize> = surface.claims.iter().filter(|c| c.kind == SurfaceKind::Trunk && c.owner == "trees").map(|c| c.id).collect();
    for (i, t) in trees.iter().enumerate() {
        if t.depth >= FRONT || i >= feet.len() {
            continue;
        }
        let floor = terrain.height_at(t.x);
        let f = m.frame(TRUNK_FRAMES[t.trunk]);
        let h = f.ay * f.s * TREE_SCALE * t.scale * t.stretch;
        let top = floor - TREE_SINK + h * t.tilt.cos();
        let mut low = top;
        for p in &crown.pieces {
            let u = (p.dx / if p.dx > 0.0 { p.left } else { p.right }).abs();
            if p.tree != i || u >= 1.0 {
                continue;
            }
            let ry = p.ry * TREE_SCALE;
            low = low.min(top + p.bottom * TREE_SCALE + ry - ry * (1.0 - u.powf(p.round)).powf(1.0 / p.round));
        }
        let up = ((low - BARK_GAP - floor) / t.tilt.cos()).max(0.0);
        let pts = [t.x, floor, t.x + up * t.tilt.sin(), floor + up * t.tilt.cos()];
        surface.walk(feet[i], pts.iter().map(|&v| v as f32).collect());
    }
    let flecks = read_flecks(&mut stream(seed, "flecks", slice));
    // the back row's fresh trunks from a stream of their own, so the rows in front read as they did without them
    let fresh = fresh_trunks(&mut stream(seed, "far.fresh", slice), &trees);
    let far = read_far(&mut stream(seed, "far", slice), &trees, WORLD.x0, WORLD.x1, |k| terrain_of(slice + k), &fresh);
    let plants = read_plants(&mut stream(seed, "plants", slice), &trees, &terrain, &mut surface, WORLD.x0, WORLD.x1);
    let climate = match o.ongoing {
        Some(c) => c,
        None => read_climate(&words, stream(seed, "climate", slice).next(), crown.season),
    };
    // the one place weather and words may move the season the crown drew: the crown turns to it
    if climate.season != crown.season {
        crown.season = climate.season;
        crown.seasons = trees.iter().map(|t| tree_season(climate.season, t)).collect();
    }
    // the soil: what lies buried claims its room first, then the roots around it
    let buried = read_buried(m, &mut stream(seed, "buried", slice), terrain.bands, WORLD.x0, WORLD.x1, &mut soil);
    let roots = read_roots(&mut stream(seed, "roots", slice), &trees, &mut soil);
    let hyphae = read_hyphae(&mut stream(seed, "hyphae", slice), &trees, &roots, &mut soil, WORLD.x0, WORLD.x1);
    let shrooms = read_shrooms(m, &mut stream(seed, "mushrooms", slice), &hyphae.rises, climate.season, &mut surface, WORLD.x0, WORLD.x1);
    let finale = stream(seed, "finale", slice).next();
    World { slice, carried: o.ongoing.is_some(), words, terrain, trees, crown, flecks, far, climate, buried, roots, hyphae, plants, shrooms, finale, soil, surface }
}
