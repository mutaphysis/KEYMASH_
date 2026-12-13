//! layers/buried.ts: treasure and stones in the soil, at the soil.front anchor. One quad each from the library's
//! atlases, in four passes over the same buffer (shaders/buried.frag): the treasures' halos, every shadow, the
//! pictures, the glints (glints.rs says when).
use crate::buried::{is_gem, is_treasure, reach as reach_of, Buried};
use crate::glints::{Glints, Piece};
use crate::ground::Terrain;
use crate::gpu::{Bindings, Program};
use crate::manifest::Manifest;

use super::{buffer, Anchor, Frame, Kit, Layer, Lit, Use};

const PAD: f64 = 6.0;
/// floats per vertex: position, uv, depth, the picture's rect in its atlas, the halo's reach, gem or not
const STRIDE: usize = 11;
const GEM_STAIN: f64 = 0.25;
const GEM_LIGHT: f64 = 0.9;
const SHADOW: f64 = 0.55;
const SHADOW_DROP: f64 = 3.0;
const HALO_REACH: f64 = 0.3;
const HALO_PAD: f64 = 14.0;
const HALO_DARK: f64 = 0.5;
const DIM: f64 = 0.8;
/// the atlases buried things come from (assets.ts ATLASES)
pub const ATLASES: [&str; 2] = ["underground-0", "ground-0"];
/// buried.frag's passes
const PICTURE: f64 = 0.0;
const SHADOW_PASS: f64 = 1.0;
const HALO: f64 = 2.0;
const GLINT: f64 = 3.0;

/// the atlases' files
pub fn pictures(m: &Manifest) -> Vec<String> {
    ATLASES.iter().map(|k| m.atlases[*k].file.clone()).collect()
}

/// one quad over thing b's picture, `pad` texels past it, turned with it; `reach` as the halo's
fn quad(m: &Manifest, t: &Terrain, b: &Buried, pad: f64, reach: f64, v: &mut Vec<f32>) {
    let f = m.frame(&b.frame);
    let a = &m.atlases[&f.atlas];
    let k = f.s * b.scale;
    let hx = (f.w / 2.0 + pad) * k;
    let hy = (f.h / 2.0 + pad) * k;
    let cy = t.height_at(b.x) - b.depth;
    let (sin, cos) = b.tilt.sin_cos();
    let u0 = (if b.flip { f.x + f.w + pad } else { f.x - pad }) / a.w;
    let u1 = (if b.flip { f.x - pad } else { f.x + f.w + pad }) / a.w;
    let vt = (f.y - pad) / a.h;
    let vb = (f.y + f.h + pad) / a.h;
    for c in 0..4 {
        let px = if c & 1 == 1 { hx } else { -hx };
        let py = if c < 2 { hy } else { -hy };
        let x = b.x + px * cos - py * sin;
        let y = cy + px * sin + py * cos;
        let vals = [
            x,
            y,
            if c & 1 == 1 { u1 } else { u0 },
            if c < 2 { vt } else { vb },
            t.height_at(x) - y,
            f.x / a.w,
            f.y / a.h,
            (f.x + f.w) / a.w,
            (f.y + f.h) / a.h,
            reach,
            if is_gem(&b.frame) { 1.0 } else { 0.0 },
        ];
        v.extend(vals.map(|x| x as f32));
    }
}

pub struct BuriedLayer {
    /// its atlases' pictures, by ATLASES (the falling leaves are on the ground's)
    pub views: Vec<wgpu::TextureView>,
    draw: Lit,
    /// per pass, per atlas: its uniforms and textures, the first quad and how many
    passes: Vec<(f64, Vec<([Use; 2], u32, u32)>)>,
    glints: Glints,
    things: f64,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
}

impl BuriedLayer {
    pub fn new(kit: &Kit, terrain: &Terrain, buried: &[Buried]) -> Result<BuriedLayer, String> {
        let (device, queue, a) = (kit.device, kit.queue, kit.assets);
        let m = &a.manifest;
        let mut v = Vec::new();
        let mut counts = [0u32; 2];
        for (i, atlas) in ATLASES.iter().enumerate() {
            for b in buried.iter().filter(|b| m.frame(&b.frame).atlas == *atlas) {
                quad(m, terrain, b, PAD, 0.0, &mut v);
                counts[i] += 1;
            }
        }
        let mut halos = [0u32; 2];
        let mut pieces = vec![];
        for (i, atlas) in ATLASES.iter().enumerate() {
            for b in buried.iter().filter(|b| m.frame(&b.frame).atlas == *atlas && is_treasure(&b.frame)) {
                let f = m.frame(&b.frame);
                pieces.push(Piece { x: b.x, y: terrain.height_at(b.x) - b.depth, r: reach_of(m, &b.frame, b.scale) });
                let k = f.s * b.scale;
                let reach = HALO_REACH * f.w.min(f.h) + HALO_PAD / k;
                quad(m, terrain, b, reach, reach, &mut v);
                halos[i] += 1;
            }
        }
        let things = counts.iter().sum::<u32>();
        let quads = (v.len() / (4 * STRIDE)) as u16;
        let idx: Vec<u16> = (0..quads).flat_map(|i| [0, 2, 1, 1, 2, 3].map(|c| i * 4 + c)).collect();
        let attrs = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32, 3 => Float32x4, 4 => Float32, 5 => Float32];
        let layout = wgpu::VertexBufferLayout { array_stride: (STRIDE * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = Lit::bare(kit, "buried", &[Some(layout)])?;
        let s = kit.stock;
        let views: Vec<wgpu::TextureView> = pictures(m).iter().map(|k| a.texture(device, queue, &[k]).create_view(&Default::default())).collect();
        let per_atlas = |counts: [u32; 2], first: u32| {
            let mut at = first;
            (0..ATLASES.len())
                .map(|i| {
                    let mut tex = s.textures();
                    tex.insert("uAtlas", (&views[i], &s.clamp));
                    let u = (draw.fork(device, &tex), at, counts[i]);
                    at += counts[i];
                    u
                })
                .collect::<Vec<_>>()
        };
        // halos, every shadow, the pictures, then the glints on the halo quads
        let passes = vec![(HALO, per_atlas(halos, things)), (SHADOW_PASS, per_atlas(counts, 0)), (PICTURE, per_atlas(counts, 0)), (GLINT, per_atlas(halos, things))];
        let vbo = buffer(device, queue, "buried", wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(&v));
        let ibo = buffer(device, queue, "buried", wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&idx));
        Ok(BuriedLayer { views, draw, passes, glints: Glints::new(pieces), things: things as f64, vbo, ibo })
    }
}

impl Layer for BuriedLayer {
    fn set(&mut self, _queue: &wgpu::Queue, f: &Frame) {
        let mut glint = vec![0.0; crate::buried::TREASURE_MAX * 2];
        if !f.gentle {
            self.glints.step(f.time, f.dt, [f.cam[0], f.cam[1], f.cam[3]], f.piano.accent);
            self.glints.write(f.time, &mut glint);
        }
        self.draw.share(&f.shared);
        for (pass, uses) in &mut self.passes {
            let dark = if *pass == HALO {
                HALO_DARK
            } else if *pass == SHADOW_PASS {
                SHADOW
            } else {
                0.0
            };
            let drop = if *pass == SHADOW_PASS { -SHADOW_DROP } else { 0.0 };
            let own: [(&str, &[f64]); 9] = [
                ("uDim", &[DIM]),
                ("uGemStain", &[GEM_STAIN]),
                ("uGemLight", &[GEM_LIGHT]),
                ("uTime", &[f.time]),
                ("uGlint", &glint),
                ("uFirst", &[self.things]),
                ("uPass", &[*pass]),
                ("uDark", &[dark]),
                ("uOffset", &[0.0, drop]),
            ];
            for (u, _, _) in uses {
                self.draw.set_from(u, &own);
            }
        }
    }

    fn id(&self) -> &'static str {
        "buried"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::SoilFront]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, f: &Frame) {
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        for (p, uses) in &self.passes {
            if *p == GLINT && f.gentle {
                continue;
            }
            for (u, first, n) in uses {
                if *n == 0 {
                    continue;
                }
                self.draw.bind_use(pass, u, f);
                pass.draw_indexed(first * 6..(first + n) * 6, 0, 0..1);
            }
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        self.passes.iter().flat_map(|(_, u)| u.iter().flat_map(|(u, _, _)| self.draw.use_bindings(u))).collect()
    }
}
