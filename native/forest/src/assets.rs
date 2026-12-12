//! The mode's pictures by the web's keys (assets.ts: 'ground' is tex-ground.webp), decoded once, kept straight for
//! measuring (picture.ts) and premultiplied on upload, as the web decodes them.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::gpu;
use crate::manifest::Manifest;

pub struct Assets {
    dir: PathBuf,
    pub manifest: Manifest,
    pictures: HashMap<String, image::RgbaImage>,
}

impl Assets {
    /// the assets folder and its manifest, with the pictures `keys` names; `tex-<key>.webp` unless the key names a
    /// file. More come as the layers ask (add)
    pub fn load(dir: &Path, keys: &[&str]) -> Result<Assets, String> {
        let manifest = Manifest::parse(&std::fs::read_to_string(dir.join("manifest.json")).map_err(|e| format!("manifest.json: {e}"))?)?;
        let mut a = Assets { dir: dir.into(), manifest, pictures: HashMap::new() };
        for k in keys {
            a.add(k)?;
        }
        Ok(a)
    }

    pub fn add(&mut self, key: &str) -> Result<(), String> {
        if self.pictures.contains_key(key) {
            return Ok(());
        }
        let file = if key.ends_with(".webp") { key.to_string() } else { format!("tex-{key}.webp") };
        let img = image::open(self.dir.join(&file)).map_err(|e| format!("{file}: {e}"))?.to_rgba8();
        self.pictures.insert(key.into(), img);
        Ok(())
    }

    /// a picture as decoded, straight colour
    pub fn get(&self, key: &str) -> &image::RgbaImage {
        self.pictures.get(key).unwrap_or_else(|| panic!("picture {key} not loaded"))
    }

    /// pictures of one size as a texture (several: an array), premultiplied and mipmapped as gl.ts uploads them
    pub fn texture(&self, device: &wgpu::Device, queue: &wgpu::Queue, keys: &[&str]) -> wgpu::Texture {
        let layers: Vec<_> = keys.iter().map(|k| premultiply(self.get(k).clone())).collect();
        gpu::picture(device, queue, keys[0], &layers)
    }
}

/// as the web decodes every picture (assets.ts: premultiplyAlpha 'premultiply'): the shaders take its colours
/// premultiplied, and the mip chain is made from them, so a clear texel's colour never bleeds into an edge
pub fn premultiply(mut img: image::RgbaImage) -> image::RgbaImage {
    for p in img.pixels_mut() {
        let a = p[3] as u32;
        for c in 0..3 {
            p[c] = ((p[c] as u32 * a + 127) / 255) as u8;
        }
    }
    img
}

/// the colour of a band of rows (0 … 1 from the top) between its bright bits, as layers/picture.ts measures it: the
/// band drawn into 64 × 64, a geometric mean per channel, so a few light pebbles don't pull it up. Straight colour.
/// How the band is shrunk matters, the mean being geometric: averaging all of it gives a third more for the strip than
/// one bilinear sample per texel, which is what headless Chromium's drawImage takes (within 2 %); other browsers and
/// GPU canvases land between
pub fn mean_color(img: &image::RgbaImage, y0: f64, y1: f64) -> [f64; 3] {
    const N: u32 = 64;
    let (w, h) = (img.width() as f64, img.height() as f64);
    // premultiplied, as the decoded picture is
    let texel = |x: i64, y: i64| {
        let p = img.get_pixel(x.clamp(0, w as i64 - 1) as u32, y.clamp(0, h as i64 - 1) as u32);
        let a = p[3] as f64 / 255.0;
        [p[0] as f64 * a, p[1] as f64 * a, p[2] as f64 * a, p[3] as f64]
    };
    let mut sum = [0.0; 3];
    for j in 0..N {
        for i in 0..N {
            let x = (i as f64 + 0.5) * w / N as f64 - 0.5;
            let y = h * y0 + (j as f64 + 0.5) * h * (y1 - y0) / N as f64 - 0.5;
            let (xf, yf) = (x.floor(), y.floor());
            let (fx, fy) = (x - xf, y - yf);
            let mut c = [0.0; 4];
            for (dx, dy, k) in [(0, 0, (1.0 - fx) * (1.0 - fy)), (1, 0, fx * (1.0 - fy)), (0, 1, (1.0 - fx) * fy), (1, 1, fx * fy)] {
                let t = texel(xf as i64 + dx, yf as i64 + dy);
                for n in 0..4 {
                    c[n] += t[n] * k;
                }
            }
            for k in 0..3 {
                // getImageData gives it back straight, in bytes
                let straight = if c[3] > 0.0 { (c[k] * 255.0 / c[3]).round().min(255.0) } else { 0.0 };
                sum[k] += ((straight + 1.0) / 256.0).ln();
            }
        }
    }
    sum.map(|v| (v / (N * N) as f64).exp())
}

/// `to` over the mean of `from` per channel, kept within lo … hi (picture.ts gain)
pub fn gain(to: [f64; 3], from: &[[f64; 3]], lo: f64, hi: f64) -> [f64; 3] {
    std::array::from_fn(|k| {
        let mean = from.iter().map(|c| c[k]).sum::<f64>() / from.len() as f64;
        (to[k] / mean.max(0.01)).clamp(lo, hi)
    })
}
