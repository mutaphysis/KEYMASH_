//! src/lang/rng.ts: the same text always gives the same numbers, here as in the browser.

/** FNV-1a over the text's UTF-16 code units (JS's charCodeAt) → 32-bit seed */
pub fn hash(s: &str) -> u32 {
    hash_units(s.encode_utf16())
}

/// the same over UTF-16 code units as they come: a JS string may hold a lone surrogate, which a Rust `str` can't
pub fn hash_units(units: impl IntoIterator<Item = u16>) -> u32 {
    let mut h: u32 = 0x811c9dc5;
    for c in units {
        h ^= c as u32;
        h = h.wrapping_mul(0x01000193);
    }
    h
}

/// mulberry32: seed → numbers in [0, 1), JS's arithmetic wrapped to 32 bits as Math.imul and `| 0` do
pub struct Mulberry32(u32);

impl Mulberry32 {
    pub fn new(seed: u32) -> Self {
        Self(seed)
    }

    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        (t ^ (t >> 14)) as f64 / 4294967296.0
    }
}

/// a + (b - a) × the next number, as the readers' `span` writes it (so it rounds as theirs does)
pub fn span(r: &mut Mulberry32, a: f64, b: f64) -> f64 {
    a + (b - a) * r.next()
}
