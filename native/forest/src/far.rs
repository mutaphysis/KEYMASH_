//! far.ts: the far woods, rows of trees further back than the forest, each row the forest of a slice still to come,
//! on that slice's terrain, standing the forest's own trunks (the back row a few fresh ones too). The camera has no
//! perspective: a row at depth d shows 1/d the size and pans 1/d as fast, its floor sinking toward the camera's
//! height (shaders/far.glsl).
use crate::ground::Terrain;
use crate::manifest::{Frame, Manifest};
use crate::rng::Mulberry32;
use crate::trees::{all_trunks, read_trees, Tree, TREE_SCALE, TRUNK_FRAMES};

/// how far apart the rows stand, and the forest from the front one
pub const FAR_STEP: f64 = 1.0;
/// the rows' depths, back to front
pub const FAR_ROWS: [f64; 5] = [6.0, 5.0, 4.0, 3.0, 2.0];
pub const FAR_BACK: f64 = FAR_ROWS[0];
pub const FAR_FRONT: f64 = FAR_ROWS[FAR_ROWS.len() - 1];
/// the widest half view the rows must fill; at most FAR_MAX far trees
pub const FAR_REACH: f64 = 1900.0;
pub const FAR_MAX: usize = 320;
/// how many trunks the back row stands that its forest doesn't, so the woods don't narrow to a handful of trees
pub const FAR_FRESH: usize = 2;

/// a row: how deep it stands, the terrain it stands on, its trees in x order
#[derive(Clone, Debug, PartialEq)]
pub struct FarRow {
    pub depth: f64,
    pub terrain: Terrain,
    pub trees: Vec<Tree>,
}

/// how far either side of the world a row at depth d reaches: all it shows, even a step closer
pub fn far_reach(d: f64) -> f64 {
    FAR_REACH * (d + FAR_STEP)
}

/// the height of row r's floor's line at x, in its row's units
pub fn far_floor_at(r: &FarRow, x: f64) -> f64 {
    r.terrain.height_at(x)
}

/// where a far tree's picture spans in its row's units: left and right, its height, the picture's frame
pub fn far_box<'m>(m: &'m Manifest, t: &Tree) -> (f64, f64, f64, &'m Frame) {
    let f = m.frame(TRUNK_FRAMES[t.trunk]);
    let k = TREE_SCALE * t.scale;
    let w = f.w * f.s * k;
    let ax = if t.flip { 1.0 - f.ax / f.w } else { f.ax / f.w };
    (t.x - ax * w, t.x + (1.0 - ax) * w, f.h * f.s * k * t.stretch, f)
}

/// FAR_FRESH trunks the forest of `trees` doesn't stand, picked by `r`
pub fn fresh_trunks(r: &mut Mulberry32, trees: &[Tree]) -> Vec<usize> {
    let mut free: Vec<usize> = all_trunks().into_iter().filter(|k| !trees.iter().any(|t| t.trunk == *k)).collect();
    let mut out = vec![];
    while out.len() < FAR_FRESH && !free.is_empty() {
        let i = (r.next() * free.len() as f64).floor() as usize;
        out.push(free.remove(i));
    }
    out
}

/// the far woods behind a forest of `trees` over x0 … x1 (far.ts readFar), back to front: each row the forest k
/// slices on (`terrain_of(k)`), its trees read as a forest's are, stretch by stretch across all the row can show
pub fn read_far(r: &mut Mulberry32, trees: &[Tree], x0: f64, x1: f64, terrain_of: impl Fn(u32) -> Terrain, fresh: &[usize]) -> Vec<FarRow> {
    let mut own: Vec<usize> = trees.iter().map(|t| t.trunk).collect();
    own.sort_unstable();
    own.dedup();
    let mut back: Vec<usize> = own.iter().chain(fresh).copied().collect();
    back.sort_unstable();
    back.dedup();
    let w = x1 - x0;
    FAR_ROWS
        .iter()
        .map(|&depth| {
            let terrain = terrain_of(((depth - 1.0) / FAR_STEP).round() as u32);
            let trunks = if depth == FAR_BACK { &back } else { &own };
            if trunks.is_empty() {
                return FarRow { depth, terrain, trees: vec![] };
            }
            let reach = far_reach(depth);
            let n = (reach / w).ceil() as i32;
            let mut row = read_trees(r, x0, x1, trunks);
            for k in 1..=n {
                for side in [-1.0, 1.0] {
                    let off = side * k as f64 * w;
                    row.extend(read_trees(r, x0 + off, x1 + off, trunks).into_iter().filter(|t| t.x > x0 - reach && t.x < x1 + reach));
                }
            }
            // stable, as JS's sort is
            row.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap());
            FarRow { depth, terrain, trees: row }
        })
        .collect()
}

/// what the next slice stands on: the front row's trees over the world's width x0 … x1, and its terrain
pub fn front_of(rows: &[FarRow], x0: f64, x1: f64) -> Option<crate::world::Stand> {
    rows.iter().find(|r| r.depth == FAR_FRONT).map(|r| crate::world::Stand { trees: r.trees.iter().filter(|t| t.x >= x0 && t.x < x1).cloned().collect(), terrain: r.terrain.clone() })
}

/// woods `rows` with its front row `row` (an edit's forest, at FAR_FRONT)
pub fn ahead(rows: &[FarRow], row: &FarRow) -> Vec<FarRow> {
    let mut out: Vec<FarRow> = rows.iter().filter(|r| r.depth != FAR_FRONT).cloned().collect();
    out.push(FarRow { depth: FAR_FRONT, ..row.clone() });
    out.sort_by(|a, b| b.depth.partial_cmp(&a.depth).unwrap());
    out
}

/// the woods a slice takes over from the one before, once the journey has flown FAR_STEP: every row of `from` a step
/// closer, behind them the back row of its own woods `own`
pub fn onward(from: &[FarRow], own: &[FarRow]) -> Vec<FarRow> {
    own.iter().filter(|r| r.depth == FAR_BACK).cloned().chain(from.iter().map(|r| FarRow { depth: r.depth - FAR_STEP, ..r.clone() })).collect()
}

/// woods without the rows nearer than FAR_FRONT: the one that came to stand where its forest stands
pub fn settled(rows: &[FarRow]) -> Vec<FarRow> {
    rows.iter().filter(|r| r.depth >= FAR_FRONT).cloned().collect()
}
