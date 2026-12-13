//! layers/roots.ts: the trees' roots at the soil.roots anchor, over the soil and under the trunks. One ribbon buffer
//! built at the shadow's width, with caps, drawn twice: every root's soft shadow first (so no root's shadow darkens
//! another's bark), then the bark, tree by tree from the back, each in its own trunk's picture.
use std::collections::HashMap;

use crate::ground::Terrain;
use crate::gpu::{Bindings, Program};
use crate::ribbon::{Reach, Ribbons};
use crate::roots::{Root, ROOT_LINES, ROOT_POINTS, ROOT_STRIDE};
use crate::trees::Tree;

use super::trunks::{pictures, trunk_frame};
use super::{buffer, Anchor, Depth, Draw, Frame, Kit, Layer, Use};

const SHADOW_WIDEN: f64 = 3.0;
const SHADOW_PAD: f64 = 4.0;
const SHADOW: f64 = 0.7;
const BARK_PAD: f64 = 1.0;
const BARK_SCALE: f64 = 2.2;
const DIM: f64 = 0.8;

/// a ribbon buffer's vertex layout (gl.ts ribbonMesh): the fixed attributes, the caps', then `extra` floats one a
/// location
pub fn ribbon_attributes(extra: usize) -> Vec<wgpu::VertexAttribute> {
    let mut sizes = vec![2, 2, 1, 1, 1, 1, 2];
    sizes.extend(std::iter::repeat_n(1, extra));
    let mut at = 0;
    sizes
        .iter()
        .enumerate()
        .map(|(i, &n)| {
            let a = wgpu::VertexAttribute {
                format: if n == 2 { wgpu::VertexFormat::Float32x2 } else { wgpu::VertexFormat::Float32 },
                offset: at * 4,
                shader_location: i as u32,
            };
            at += n;
            a
        })
        .collect()
}

/// a ribbon buffer's vertices and triangles, uploaded
pub fn ribbon_buffers(kit: &Kit, label: &str, r: &Ribbons) -> (wgpu::Buffer, wgpu::Buffer) {
    let v = &r.verts[..r.vertex_count * r.stride];
    let vbo = buffer(kit.device, kit.queue, label, wgpu::BufferUsages::VERTEX, bytemuck::cast_slice(v));
    let ibo = buffer(kit.device, kit.queue, label, wgpu::BufferUsages::INDEX, bytemuck::cast_slice(&r.tris[..r.tri_count]));
    (vbo, ibo)
}

pub struct Roots {
    draw: Draw,
    shadow: Use,
    /// per tree its bark's use and its triangles (first index, how many)
    bark: Vec<(Use, u32, u32)>,
    /// the trees from the back
    back: Vec<usize>,
    trees: Vec<Tree>,
    tris: u32,
    vbo: wgpu::Buffer,
    ibo: wgpu::Buffer,
}

impl Roots {
    pub fn new(kit: &Kit, terrain: &Terrain, trees: &[Tree], roots: &[Root]) -> Result<Roots, String> {
        let (device, queue, a) = (kit.device, kit.queue, kit.assets);
        let mut r = Ribbons::new(ROOT_POINTS, ROOT_LINES, ROOT_STRIDE - 3, true);
        let mut lines = vec![(0usize, 0usize); trees.len()];
        for root in roots {
            let Some(id) = r.add(terrain, &root.pts, 0, root.pts.len() / ROOT_STRIDE, Reach { widen: SHADOW_WIDEN, pad: SHADOW_PAD }, root.along0) else { break };
            let l = &mut lines[root.tree];
            if l.1 == l.0 {
                l.0 = id;
            }
            l.1 = id + 1;
        }
        let attrs = ribbon_attributes(ROOT_STRIDE - 3);
        let layout = wgpu::VertexBufferLayout { array_stride: (r.stride * 4) as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &attrs };
        let draw = Draw::new(device, kit.shaders, "roots", None, &[Some(layout)], Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), Depth::Test)?;
        // the trunks' pictures: the bark of a tree's roots is its trunk's
        let mut pages: HashMap<usize, wgpu::TextureView> = HashMap::new();
        for t in trees {
            pages.entry(t.trunk).or_insert_with(|| a.texture(device, queue, &[&pictures(&a.manifest, t)[0]]).create_view(&Default::default()));
        }
        let s = kit.stock;
        let any = pages.values().next().cloned().unwrap_or_else(|| s.strip.clone());
        let mut tex = s.textures();
        tex.insert("uTree", (&any, &s.clamp));
        let shadow = draw.fork(device, &tex);
        let bark = trees
            .iter()
            .enumerate()
            .map(|(n, t)| {
                let mut tex = s.textures();
                tex.insert("uTree", (&pages[&t.trunk], &s.clamp));
                let (first, count) = r.tris_of(lines[n].0, lines[n].1);
                (draw.fork(device, &tex), first as u32, count as u32)
            })
            .collect();
        let mut back: Vec<usize> = (0..trees.len()).collect();
        back.sort_by(|&p, &q| trees[q].depth.partial_cmp(&trees[p].depth).unwrap());
        let (vbo, ibo) = ribbon_buffers(kit, "roots", &r);
        Ok(Roots { draw, shadow, bark, back, trees: trees.to_vec(), tris: r.tri_count as u32, vbo, ibo })
    }
}

impl Layer for Roots {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        let base: [(&str, &[f64]); 3] = [("uDim", &[DIM]), ("uBarkScale", &[BARK_SCALE]), ("uBuilt", &[SHADOW_WIDEN, SHADOW_PAD])];
        let none = [0.0; 4];
        let shadow: [(&str, &[f64]); 7] = [base[0], base[1], base[2], ("uPass", &[1.0]), ("uWiden", &[SHADOW_WIDEN]), ("uPad", &[SHADOW_PAD]), ("uDark", &[SHADOW])];
        let shadow = [&shadow[..], &[("uBark", &none[..]), ("uGrade", &none[..])]].concat();
        self.draw.set_use(&mut self.shadow, queue, &f.shared, &shadow);
        let m = crate::world::manifest();
        for (t, (u, _, _)) in self.trees.iter().zip(&mut self.bark) {
            let fr = trunk_frame(m, t);
            let page = m.page(fr);
            let bark = [(fr.x + fr.ax) / page.w, (fr.y + 0.45 * fr.h) / page.h, 50.0 / page.w, (0.4 * fr.h) / page.h];
            let grade = [t.tint[0], t.tint[1], t.tint[2], t.saturation];
            let own: [(&str, &[f64]); 9] = [
                base[0],
                base[1],
                base[2],
                ("uPass", &[0.0]),
                ("uWiden", &[1.0]),
                ("uPad", &[BARK_PAD]),
                ("uDark", &[SHADOW]),
                ("uBark", &bark),
                ("uGrade", &grade),
            ];
            self.draw.set_use(u, queue, &f.shared, &own);
        }
    }

    fn id(&self) -> &'static str {
        "roots"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::SoilRoots]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, _f: &Frame) {
        if self.tris == 0 {
            return;
        }
        pass.set_vertex_buffer(0, self.vbo.slice(..));
        pass.set_index_buffer(self.ibo.slice(..), wgpu::IndexFormat::Uint16);
        self.draw.bind_use(pass, &self.shadow);
        pass.draw_indexed(0..self.tris, 0, 0..1);
        for &n in &self.back {
            let (u, first, count) = &self.bark[n];
            if *count == 0 {
                continue;
            }
            self.draw.bind_use(pass, u);
            pass.draw_indexed(*first..first + count, 0, 0..1);
        }
    }

    fn bindings(&self) -> Vec<(&Program, &Bindings)> {
        std::iter::once(&self.shadow).chain(self.bark.iter().map(|b| &b.0)).map(|u| (&self.draw.program, &u.bind)).collect()
    }
}
