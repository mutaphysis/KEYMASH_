//! The picture, as render.ts draws it: the frame's shared values (the climate's light, air and wind; what the layers
//! measured), each layer's passes of its own (the sky worked out small), then the scene in a target of its own, the
//! layers back to front at their anchors (layer.ts ANCHORS: sky, ridge, ground, the trunks so far), and post finishing it onto
//! the output. The climate is stepped by whoever runs the frames.
use std::collections::HashMap;
use std::path::Path;

use crate::assets::Assets;
use crate::climate::{self, ClimateNow};
use crate::crown::{fleck_light, fleck_share, Flecks};
use crate::floor;
use crate::ground::{Terrain, WORLD};
use crate::layers::{self, Draw, Frame, Kit, Layer, Stock, MOSSES, SCENE};
use crate::world::World;

/// the shared uniforms by name (layer.ts Shared), as numbers
pub type Common = HashMap<String, Vec<f64>>;

/// every picture the layers so far read, by the web's keys
pub const PICTURES: [&str; 10] = ["ground", "ground-c", "soil-0", "soil-1", "soil-2", "soil-3", MOSSES[0], MOSSES[1], MOSSES[2], MOSSES[3]];

/// a render pass into `view`, cleared first (a tiled GPU would load the last frame's otherwise)
pub fn pass<'a>(enc: &'a mut wgpu::CommandEncoder, view: &wgpu::TextureView, label: &str, clear: wgpu::Color) -> wgpu::RenderPass<'a> {
    enc.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(clear), store: wgpu::StoreOp::Store },
        })],
        ..Default::default()
    })
}

pub struct Renderer {
    /// back to front
    layers: Vec<Box<dyn Layer>>,
    post: Draw,
    stock: Stock,
    /// the scene's target and the output size it is for
    scene: Option<([u32; 2], wgpu::TextureView)>,
    pub terrain: Terrain,
    flecks: Flecks,
    /// the shared values that stay as they are: the ground's, the pictures', the shade map's
    pub common: Common,
    /// the camera: centre x, y; half width, half height, in view units
    pub cam: [f64; 4],
}

impl Renderer {
    /// `assets`: PICTURES loaded (what else the world stands is added); `format`: the output's
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        shaders: &Path,
        assets: &mut Assets,
        world: &World,
    ) -> Result<Renderer, String> {
        layers::trunks::load(assets, &world.trees)?;
        let assets = &*assets;
        let terrain = world.terrain.clone();
        let mut common = Common::new();
        layers::ground::common(assets, &terrain, &mut common);
        // the shade map is a single texel until the canopy is ported: every tile of it is that one
        common.insert("uShadeRect".into(), vec![WORLD.x0, WORLD.bottom, 0.0, 0.0]);
        common.insert("uShadeGrid".into(), vec![1.0, 1.0, 0.5, 0.5]);
        common.insert("uRays".into(), vec![0.0, 0.0, 0.0]);
        common.insert("uFloorShade".into(), vec![0.0, 0.0, 0.0]);
        for (k, v) in climate::uniforms(&climate::settled(&world.climate)) {
            common.entry(k.into()).or_insert(v);
        }
        let floor = floor::build(&terrain);
        let stock = Stock::new(device, queue, assets, &floor.at);
        let kit = Kit { device, queue, shaders, assets, stock: &stock };
        let layers: Vec<Box<dyn Layer>> = vec![
            Box::new(layers::sky::Sky::new(&kit)?),
            Box::new(layers::ridge::Ridge::new(&kit, &terrain)?),
            Box::new(layers::ground::Ground::new(&kit, &floor.verts, &common)?),
            Box::new(layers::trunks::Trunks::new(&kit, &terrain, &world.trees, &world.crown.pieces)?),
        ];
        let post = Draw::new(device, shaders, "post", Some(format), &[], None)?;
        let cam = [0.0, terrain.height_at(0.0) - 40.0, 320.0, 180.0];
        Ok(Renderer { layers, post, stock, scene: None, terrain, flecks: world.flecks, common, cam })
    }

    /// uniforms no one has set: printed once, so a missing shared value doesn't pass as black
    pub fn report_unset(&self) {
        let mut seen = std::collections::BTreeSet::new();
        for (p, b) in self.layers.iter().flat_map(|l| l.bindings()).chain([self.post.bindings()]) {
            let unset: Vec<_> = p.unset(b).collect();
            if !unset.is_empty() && seen.insert(p.name.clone()) {
                eprintln!("{}: unset uniforms {unset:?}", p.name);
            }
        }
    }

    /// the scene's target for an output of `size`, and the layers' own
    fn resize(&mut self, device: &wgpu::Device, size: [u32; 2]) {
        if self.scene.as_ref().is_some_and(|(s, _)| *s == size) {
            return;
        }
        let scene = device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("scene"),
                size: wgpu::Extent3d { width: size[0].max(1), height: size[1].max(1), depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: SCENE,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default());
        self.post.bind_textures(device, &HashMap::from([("uScene", (&scene, &self.stock.clamp))]));
        for l in &mut self.layers {
            l.resize(device, size);
        }
        self.scene = Some((size, scene));
    }

    /// one frame into `out` (`size` pixels), in the climate `now`, `time` seconds into the run (the grain's pattern)
    pub fn frame(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, out: &wgpu::TextureView, size: [u32; 2], now: &ClimateNow, time: f64) {
        self.resize(device, size);
        let mut shared: Vec<(&str, Vec<f64>)> = self.common.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
        shared.extend(climate::uniforms(now));
        shared.push(("uFlecks", vec![self.flecks[0], fleck_share(&self.flecks, now.c.season), fleck_light(now.c.rain)]));
        shared.push(("uCam", self.cam.to_vec()));
        shared.push(("uForward", vec![0.0]));
        shared.push(("uReach", vec![0.0]));
        let f = Frame { shared, size, weathered: climate::weathered(now) };
        for l in &mut self.layers {
            l.set(queue, &f);
        }
        self.post.set(queue, &f.shared, &[("uAspect", &f.aspect()), ("uSeed", &[(time * 97.13) % 1000.0])]);

        let mut enc = device.create_command_encoder(&Default::default());
        for l in &self.layers {
            l.prepare(&mut enc, &f);
        }
        {
            let mut p = pass(&mut enc, &self.scene.as_ref().unwrap().1, "scene", wgpu::Color::TRANSPARENT);
            for l in &self.layers {
                l.draw(&mut p, &f);
            }
        }
        self.post.screen(&mut pass(&mut enc, out, "post", wgpu::Color::BLACK));
        queue.submit([enc.finish()]);
    }
}
