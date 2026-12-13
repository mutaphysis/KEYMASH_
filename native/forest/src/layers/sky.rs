//! layers/sky.ts: the sky worked out once a frame at a fraction of the output's size (sky.frag), before the scene's
//! pass, and shown full screen behind everything from there (skyshow.frag).
use std::collections::HashMap;

use super::{Anchor, Depth, Draw, Frame, Kit, Layer, SCENE};

/// the sky is worked out at 1 / SKY_DOWN of the output across and down
pub const SKY_DOWN: u32 = 6;

/// the sky's target for an output of `size` (the renderer holds it: the far woods read it too)
pub fn target(device: &wgpu::Device, size: [u32; 2]) -> wgpu::TextureView {
    device
        .create_texture(&wgpu::TextureDescriptor {
            label: Some("sky"),
            size: wgpu::Extent3d { width: size[0].div_ceil(SKY_DOWN).max(1), height: size[1].div_ceil(SKY_DOWN).max(1), depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: SCENE,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
        .create_view(&Default::default())
}

pub struct Sky {
    sky: Draw,
    show: Draw,
    target: Option<wgpu::TextureView>,
    linear: wgpu::Sampler,
}

impl Sky {
    pub fn new(kit: &Kit) -> Result<Sky, String> {
        let mut sky = Draw::new(kit.device, kit.shaders, "sky", None, &[], None, Depth::None)?;
        sky.bind_textures(kit.device, &HashMap::new());
        let show = Draw::new(kit.device, kit.shaders, "skyShow", None, &[], None, Depth::Test)?;
        Ok(Sky { sky, show, target: None, linear: crate::gpu::sampler(kit.device, "clamp", "clamp") })
    }
}

impl Layer for Sky {
    fn set(&mut self, queue: &wgpu::Queue, f: &Frame) {
        // the background: through the camera as it is
        self.sky.set(queue, &f.still, &[("uAspect", &f.aspect())]);
        self.show.set(queue, &f.still, &[]);
    }

    fn resize(&mut self, device: &wgpu::Device, _size: [u32; 2], sky: &wgpu::TextureView) {
        self.show.bind_textures(device, &HashMap::from([("uSky", (sky, &self.linear))]));
        self.target = Some(sky.clone());
    }

    fn prepare(&self, enc: &mut wgpu::CommandEncoder, _f: &Frame) {
        let target = self.target.as_ref().expect("sky: no target before resize");
        self.sky.screen(&mut crate::render::pass(enc, target, "sky", wgpu::Color::BLACK));
    }

    fn id(&self) -> &'static str {
        "sky"
    }

    fn anchors(&self) -> &'static [Anchor] {
        &[Anchor::Sky]
    }

    fn draw(&self, pass: &mut wgpu::RenderPass, _at: Anchor, _tree: usize, _f: &Frame) {
        self.show.screen(pass);
    }

    fn bindings(&self) -> Vec<(&crate::gpu::Program, &crate::gpu::Bindings)> {
        vec![self.sky.bindings(), self.show.bindings()]
    }
}
