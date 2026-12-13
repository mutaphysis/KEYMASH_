//! slice.ts's shade map: the canopy's shade baked into tiles of one texture (shade.frag) instead of every pixel of every
//! frame looping over the pieces. Per tile a picture of the whole world, red how much sky light the column shade under
//! the crowns leaves, green how much of what lies there shows past the pieces drawn in front of it: the floor's two,
//! one per trunk, one per piece, the sun shafts' two. Baked again whenever the sun has moved far enough to show.
use crate::climate::calm;
use crate::crown::CROWN_PIECES;
use crate::ground::WORLD;
use crate::gpu::{Bindings, Program};
use crate::trees::TREES_MAX;

use super::canopy::{Canopy, Step, SHADE_PIECE};
use super::trunks::{SHADE_TRUNK, TREE_STRIDE, TREE_VERTS};
use super::{Depth, Draw, Use};

/// view units per texel over the whole world (the shade is soft: its narrowest edges are 60 units)
const SHADE_TEXEL: f64 = 16.0;
pub const SHADE_W: u32 = ((WORLD.x1 - WORLD.x0) / SHADE_TEXEL).ceil() as u32;
pub const SHADE_H: u32 = ((WORLD.top - WORLD.bottom) / SHADE_TEXEL).ceil() as u32;
const SHADE_COLS: u32 = 9;
pub const SHADE_RAYS: usize = SHADE_PIECE as usize + CROWN_PIECES;
const SHADE_FLOOR2: usize = SHADE_RAYS + 2;
const TILES: usize = SHADE_FLOOR2 + 1;
const SHADE_ROWS: u32 = (TILES as u32).div_ceil(SHADE_COLS);
/// the tiles each pair blends: the sun shafts', the floor's
const RAY_TILES: [usize; 2] = [SHADE_RAYS, SHADE_RAYS + 1];
const FLOOR_TILES: [usize; 2] = [0, SHADE_FLOOR2];
pub const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg8Unorm;
pub const SIZE: [u32; 2] = [SHADE_W * SHADE_COLS, SHADE_H * SHADE_ROWS];
/// how dark the crown's shade gets right under a piece: on its crown's other pieces and the trunks, and on the floor
const CROWN_SHADOW: f64 = 0.6;
const FLOOR_SHADOW: f64 = 0.4;
/// the shade leans with the sun, half as far: SHADE_SLANT under the calm afternoon's sun, SHADE_LEAN of how far the sun
/// stands off that. The trunks' and pieces' tiles are baked again once the lean is RESHADE off the sun's; the floor's
/// follow it as a LeanPair, FLOOR_STEP at a time, the shafts the sun's own lean, RAY_STEP at a time
const SHADE_SLANT: f64 = 0.18;
const SHADE_LEAN: f64 = 0.5;
const RESHADE: f64 = 0.01;
const FLOOR_STEP: f64 = 0.002;
const RAY_STEP: f64 = 0.002;

pub fn shade_slant(sun: f64) -> f64 {
    SHADE_SLANT + SHADE_LEAN * (sun - calm().sun.slant)
}

/// the shared values that find the tiles (shademap.glsl): the world a tile covers (x0, y0, 1 / width, 1 / height);
/// tiles across and down, half a texel of a tile across and down
pub fn rect() -> [f64; 4] {
    [WORLD.x0, WORLD.bottom, 1.0 / (SHADE_W as f64 * SHADE_TEXEL), 1.0 / (SHADE_H as f64 * SHADE_TEXEL)]
}
pub fn grid() -> [f64; 4] {
    [SHADE_COLS as f64, SHADE_ROWS as f64, 0.5 / SHADE_W as f64, 0.5 / SHADE_H as f64]
}

/// two tiles baked at two leans either side of a lean that moves, blended by where it lies between them, so what they
/// cast moves on with the sun instead of jumping at each bake (slice.ts LeanPair)
struct LeanPair {
    leans: [f64; 2],
    mix: f64,
    step: f64,
}

impl LeanPair {
    fn new(lean: f64, step: f64) -> LeanPair {
        LeanPair { leans: [lean, lean], mix: 0.0, step }
    }

    /// on to `lean`: the tiles (0, 1) to bake at their new leans
    fn follow(&mut self, lean: f64) -> Vec<usize> {
        let l = &mut self.leans;
        let mut bake = vec![];
        if lean < l[0].min(l[1]) || lean > l[0].max(l[1]) {
            let near = if (lean - l[0]).abs() <= (lean - l[1]).abs() { 0 } else { 1 };
            let dir = (lean - l[near]).signum();
            if (lean - l[near]).abs() > self.step {
                l[near] = lean;
                bake = vec![0, 1];
            } else {
                bake = vec![1 - near];
            }
            l[1 - near] = lean + dir * self.step;
        }
        self.mix = if l[0] == l[1] { 0.0 } else { ((lean - l[0]) / (l[1] - l[0])).clamp(0.0, 1.0) };
        bake
    }
}

/// the tile's texels (a scissor: x, y, width, height) over the vertices `count` from `at`, `stride` floats apart in v
/// (position first), a texel more around for the filtering
fn shade_box(v: &[f32], at: usize, count: usize, stride: usize) -> [u32; 4] {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for k in (at * stride..(at + count) * stride).step_by(stride) {
        x0 = x0.min(v[k] as f64);
        x1 = x1.max(v[k] as f64);
        y0 = y0.min(v[k + 1] as f64);
        y1 = y1.max(v[k + 1] as f64);
    }
    let c0 = (((x0 - WORLD.x0) / SHADE_TEXEL).floor() - 1.0).max(0.0);
    let r0 = (((y0 - WORLD.bottom) / SHADE_TEXEL).floor() - 1.0).max(0.0);
    let c1 = (((x1 - WORLD.x0) / SHADE_TEXEL).ceil() + 1.0).min(SHADE_W as f64);
    let r1 = (((y1 - WORLD.bottom) / SHADE_TEXEL).ceil() + 1.0).min(SHADE_H as f64);
    [c0 as u32, r0 as u32, (c1 - c0).max(0.0) as u32, (r1 - r0).max(0.0) as u32]
}

/// what a tile is baked from: its strength, the pieces cast (from, to, one left out), the first occluding, its box
struct Tile {
    dark: f64,
    cast: [f64; 3],
    first: f64,
    bbox: [u32; 4],
}

pub struct Shade {
    draw: Draw,
    uses: Vec<Use>,
    target: wgpu::TextureView,
    tiles: Vec<Option<Tile>>,
    /// the pieces as the canopy hangs them
    pieces: Vec<f64>,
    shape: Vec<f64>,
    count: usize,
    lean: f64,
    floor: LeanPair,
    rays: LeanPair,
    /// the tiles to bake again, each at its slant and ray as it last moved: a bake draws a tile whole, so only its
    /// last one counts, and following the sun frame by frame without baking ends where baking each frame does
    due: std::collections::BTreeMap<usize, (f64, f64)>,
}

impl Shade {
    /// `target`: the map (Stock::shade); the trunks' meshes, the canopy and the forest's order give the tiles; `sun`:
    /// the sun's slant to bake at first (none: the calm afternoon's, as the web's slice starts)
    pub fn new(
        device: &wgpu::Device,
        shaders: &crate::gpu::Shaders,
        target: wgpu::TextureView,
        canopy: &Canopy,
        trunks: &[f32],
        order: &[Step],
        sun: Option<f64>,
    ) -> Result<Shade, String> {
        let draw = Draw::with_format(device, shaders, "shade", FORMAT, true, &[], None, Depth::None)?;
        let uses = (0..TILES).map(|_| draw.fork(device, &Default::default())).collect();
        let n = canopy.count as f64;
        let mut tiles: Vec<Option<Tile>> = (0..TILES).map(|_| None).collect();
        let whole = [0, 0, SHADE_W, SHADE_H];
        for k in RAY_TILES {
            tiles[k] = Some(Tile { dark: 0.0, cast: [0.0, 0.0, -1.0], first: n, bbox: whole });
        }
        for k in FLOOR_TILES {
            tiles[k] = Some(Tile { dark: FLOOR_SHADOW, cast: [0.0, n, -1.0], first: n, bbox: whole });
        }
        for s in order {
            match s.piece {
                None => {
                    let bbox = shade_box(trunks, s.tree * TREE_VERTS, TREE_VERTS, TREE_STRIDE);
                    tiles[SHADE_TRUNK as usize + s.tree] = Some(Tile { dark: CROWN_SHADOW, cast: [0.0, n, -1.0], first: s.first as f64, bbox });
                }
                Some(p) => {
                    let (verts, per, stride) = canopy.mesh();
                    let bbox = shade_box(verts, p * per, per, stride);
                    tiles[SHADE_PIECE as usize + p] =
                        Some(Tile { dark: CROWN_SHADOW, cast: [s.start as f64, s.end as f64, p as f64], first: p as f64 + 1.0, bbox });
                }
            }
        }
        debug_assert!(TREES_MAX + SHADE_TRUNK as usize <= SHADE_PIECE as usize);
        let sun = sun.unwrap_or(calm().sun.slant);
        let lean = if sun == calm().sun.slant { SHADE_SLANT } else { shade_slant(sun) };
        Ok(Shade {
            draw,
            uses,
            target,
            tiles,
            pieces: canopy.pieces.clone(),
            shape: canopy.shape.clone(),
            count: canopy.count,
            lean,
            floor: LeanPair::new(lean, FLOOR_STEP),
            rays: LeanPair::new(sun, RAY_STEP),
            due: Default::default(),
        })
    }

    /// every tile at the leans it starts at
    pub fn bake_all(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) {
        self.mark(true, &[0, 1], &[0, 1]);
        self.bake(device, queue);
    }

    /// on to the sun's lean `sun`: the tiles it moved too far for baked again
    pub fn frame(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, sun: f64) {
        self.follow(sun);
        self.bake(device, queue);
    }

    /// on to the sun's lean `sun`, the tiles it moved too far for due; the next frame bakes them
    pub fn follow(&mut self, sun: f64) {
        let lean = shade_slant(sun);
        let all = (lean - self.lean).abs() > RESHADE;
        if all {
            self.lean = lean;
        }
        let floors = self.floor.follow(lean);
        let rays = self.rays.follow(sun);
        self.mark(all, &floors, &rays);
    }

    /// these tiles due, at the leans they stand at now
    fn mark(&mut self, all: bool, floors: &[usize], rays: &[usize]) {
        for &k in rays {
            self.due.insert(RAY_TILES[k], (self.lean, self.rays.leans[k]));
        }
        for &k in floors {
            self.due.insert(FLOOR_TILES[k], (self.floor.leans[k], 0.0));
        }
        if all {
            for i in SHADE_TRUNK as usize..RAY_TILES[0] {
                if self.tiles[i].is_some() {
                    self.due.insert(i, (self.lean, 0.0));
                }
            }
        }
    }

    /// the shared values that read the map
    pub fn shared(&self) -> [(&'static str, Vec<f64>); 4] {
        [
            ("uShadeRect", rect().to_vec()),
            ("uShadeGrid", grid().to_vec()),
            ("uRays", vec![RAY_TILES[0] as f64, RAY_TILES[1] as f64, self.rays.mix]),
            ("uFloorShade", vec![FLOOR_TILES[0] as f64, FLOOR_TILES[1] as f64, self.floor.mix]),
        ]
    }

    /// the tiles asked for, in one pass: each its tile as the viewport (the full-screen triangle spans the world in
    /// it), its box as the scissor; the other tiles kept
    fn bake(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) {
        if self.due.is_empty() {
            return;
        }
        let hw = SHADE_W as f64 * SHADE_TEXEL / 2.0;
        let hh = SHADE_H as f64 * SHADE_TEXEL / 2.0;
        let cam = [WORLD.x0 + hw, WORLD.bottom + hh, hw, hh];
        let which: Vec<(usize, f64, f64)> = std::mem::take(&mut self.due).into_iter().map(|(i, (slant, ray))| (i, slant, ray)).collect();
        let count = [self.count as f64];
        for &(i, slant, ray) in &which {
            let t = self.tiles[i].as_ref().unwrap();
            let beams = [if RAY_TILES.contains(&i) { 1.0 } else { 0.0 }];
            // the bake's camera sees the whole world as it stands, no journey on (camera.glsl)
            let own: [(&str, &[f64]); 12] = [
                ("uCam", &cam),
                ("uForward", &[0.0]),
                ("uReach", &[0.0]),
                ("uPieces", &self.pieces),
                ("uPieceShape", &self.shape),
                ("uPieceCount", &count),
                ("uShadeSlant", &[slant]),
                ("uRaySlant", &[ray]),
                ("uCrownShadow", &[t.dark]),
                ("uCast", &t.cast),
                ("uFirst", &[t.first]),
                ("uBeams", &beams),
            ];
            self.draw.set_use(&mut self.uses[i], &[], &own);
        }
        let mut enc = device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("shade"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            for &(i, _, _) in &which {
                let b = self.tiles[i].as_ref().unwrap().bbox;
                if b[2] == 0 || b[3] == 0 {
                    continue;
                }
                let (x, y) = ((i as u32 % SHADE_COLS) * SHADE_W, (i as u32 / SHADE_COLS) * SHADE_H);
                // rows as WebGL counts them: the pass stores them bottom-up (FLIP_Y), so a tile's row is its texture's
                pass.set_viewport(x as f32, y as f32, SHADE_W as f32, SHADE_H as f32, 0.0, 1.0);
                pass.set_scissor_rect(x + b[0], y + b[1], b[2], b[3]);
                self.draw.bind_use(&mut pass, &self.uses[i]);
                pass.draw(0..3, 0..1);
            }
        }
        self.draw.program.uniforms().flush(queue);
        queue.submit([enc.finish()]);
    }

    pub fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        // only the tiles a forest has are ever set
        self.uses.iter().zip(&self.tiles).filter(|(_, t)| t.is_some()).map(|(u, _)| (&self.draw.program, &u.bind)).collect()
    }
}
