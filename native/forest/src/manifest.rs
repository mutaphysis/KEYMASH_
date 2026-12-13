//! assets/manifest.json, as scripts/forest/matte/pack.py writes it: the atlases' pages and the frames on them.
use std::collections::HashMap;

#[derive(serde::Deserialize, Clone, Debug)]
pub struct Relief {
    pub file: String,
}

/// a page of an atlas; a tree page holds one tree, with its relief (normal, depth) beside it in the same layout
#[derive(serde::Deserialize, Clone, Debug)]
pub struct Page {
    pub file: String,
    pub w: f64,
    pub h: f64,
    pub relief: Option<Relief>,
}

/// a picture on a page: where, its anchor (the foot), view units per texel
#[derive(serde::Deserialize, Clone, Debug)]
pub struct Frame {
    pub atlas: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub ax: f64,
    pub ay: f64,
    pub s: f64,
}

/// a texture of its own (a strip, a fill): its size, view units per texel where they matter
#[derive(serde::Deserialize, Clone, Debug)]
pub struct Texture {
    pub file: String,
    pub w: f64,
    pub h: f64,
    pub s: Option<f64>,
}

#[derive(serde::Deserialize, Clone, Debug)]
pub struct Manifest {
    pub atlases: HashMap<String, Page>,
    pub frames: HashMap<String, Frame>,
    /// the frames of a life, in order (a mushroom's grow and decay)
    #[serde(default)]
    pub sequences: HashMap<String, Vec<String>>,
    pub textures: HashMap<String, Texture>,
}

impl Manifest {
    pub fn parse(json: &str) -> Result<Manifest, String> {
        serde_json::from_str(json).map_err(|e| format!("manifest.json: {e}"))
    }

    pub fn frame(&self, name: &str) -> &Frame {
        self.frames.get(name).unwrap_or_else(|| panic!("manifest: no frame {name}"))
    }

    pub fn texture(&self, key: &str) -> &Texture {
        self.textures.get(key).unwrap_or_else(|| panic!("manifest: no texture {key}"))
    }

    /// the page a frame is on
    pub fn page(&self, f: &Frame) -> &Page {
        self.atlases.get(&f.atlas).unwrap_or_else(|| panic!("manifest: no atlas {}", f.atlas))
    }
}
