//! lexicon.ts: what a text says about its forest, read once. The rules for what wins are readClimate's (climate.rs).
//! A word is found in the text folded (NFC, lower case, umlauts and ß spelled out, no variation selectors), every
//! entry looked up at every position in a trie over UTF-16 units; a longer entry hides a shorter one inside it, and
//! HIDDEN words hide what they hold. Total for any text, lone surrogates too (`read_words_units`).
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

use unicode_normalization::UnicodeNormalization;
use unicode_properties::{GeneralCategoryGroup, UnicodeGeneralCategory};

#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug)]
pub enum Effect {
    Night,
    Dusk,
    Morning,
    Noon,
    Sun,
    Cloud,
    Fog,
    Clear,
    Rain,
    Storm,
    Snow,
    Cold,
    Spring,
    Summer,
    Autumn,
    Winter,
    Christmas,
}

impl Effect {
    pub const ALL: [Effect; 17] = [
        Effect::Night,
        Effect::Dusk,
        Effect::Morning,
        Effect::Noon,
        Effect::Sun,
        Effect::Cloud,
        Effect::Fog,
        Effect::Clear,
        Effect::Rain,
        Effect::Storm,
        Effect::Snow,
        Effect::Cold,
        Effect::Spring,
        Effect::Summer,
        Effect::Autumn,
        Effect::Winter,
        Effect::Christmas,
    ];

    /// its name in lexicon.ts
    pub fn name(self) -> &'static str {
        ["night", "dusk", "morning", "noon", "sun", "cloud", "fog", "clear", "rain", "storm", "snow", "cold", "spring", "summer", "autumn", "winter", "christmas"]
            [self as usize]
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Match {
    Any,
    Start,
    Whole,
}

/// per effect: its words matching anywhere, at a word's start, only whole, and its emoji (lexicon.ts TABLE, the same
/// order: the trie keeps its entries in it)
#[rustfmt::skip]
const TABLE: [(Effect, &[&str], &[&str], &[&str], &[&str]); 17] = [
    (Effect::Night,
        &["nacht", "moon", "dunkel", "vollmond", "halbmond", "neumond"],
        &["night", "tonight", "midnight", "goodnight", "dark", "mond", "starlight", "starlit", "starry", "sternen", "sternschnuppe"],
        &["star", "stars", "stern", "sterne", "owl", "owls", "eule", "eulen"],
        &["🌙", "🌛", "🌜", "🌕", "🌑", "⭐", "🦉", "🌃", "🌌"]),
    (Effect::Dusk, &["twilight", "abend", "dämmer", "sunset", "sundown", "sonnenuntergang"], &["dusk", "evening"], &[], &["🌆", "🌇"]),
    (Effect::Morning, &["morgen", "morgendämmer", "sunrise", "sonnenaufgang"], &["morning", "dawn"], &["früh"], &["🌅", "🌄"]),
    (Effect::Noon, &["noon", "midday", "mittag"], &[], &[], &[]),
    (Effect::Sun,
        &["sunlight", "sunlit", "sonne", "sonnig", "lichtung"],
        &["sunny", "sunshine", "sunbeam", "glade", "bright", "helligkeit"],
        &["sun", "suns", "clearing", "hell", "helle", "heller", "hellen"],
        &["☀", "🌞", "🌤"]),
    (Effect::Cloud, &["cloud", "wolk", "wölk", "overcast"], &["trüb", "gloom"], &["grey", "gray", "grau", "graue", "grauer"], &["☁", "🌥"]),
    (Effect::Fog, &["nebel", "neblig", "dunst", "diesig"], &["fog"], &["mist", "mists", "misty", "haze", "hazy"], &["🌫", "🌁"]),
    (Effect::Clear, &["cloudless", "wolkenlos"], &["klar"], &["clear", "clears", "cleared", "clearer", "heiter"], &[]),
    (Effect::Rain,
        &["regen", "niesel", "nass", "nässe", "tropf", "pfütze", "monsoon", "downpour", "wolkenbruch"],
        &["rain", "regn", "shower", "schauer", "drizzl", "pour", "drip", "puddle"],
        &["wet", "wetness", "guss", "güsse"],
        &["🌧", "☔", "🌦", "💧"]),
    (Effect::Storm, &["sturm", "stürm", "gewitter", "blizzard"], &["storm", "thunder", "donner"], &[], &["⛈"]),
    (Effect::Snow, &["snow", "schnee", "flocke", "blizzard"], &["flake"], &[], &["❄", "☃", "⛄", "🌨"]),
    (Effect::Cold,
        &["frost", "kalt", "kälte"],
        &["cold", "icy", "iceberg", "icicle", "eisig", "freez", "frozen", "frier", "gefror"],
        &["ice", "eis"],
        &[]),
    (Effect::Spring, &["frühling", "frühjahr", "springtime"], &[], &["spring"], &["🌷", "🌸"]),
    (Effect::Summer, &["summer", "sommer"], &[], &[], &[]),
    (Effect::Autumn, &["autumn", "herbst"], &[], &[], &["🍂", "🍁"]),
    (Effect::Winter, &["winter", "schlitten"], &["wintry", "sleigh"], &[], &["⛷", "🏂"]),
    (Effect::Christmas,
        &["christmas", "weihnacht", "christkind", "tannenbaum"],
        &["xmas", "yule", "nikolaus", "advents"],
        &["advent", "santa"],
        &["🎄", "🎅", "🤶", "🎁"]),
];

/// words that only hide the entries inside them
const HIDDEN: [&str; 11] = [
    "monday", "nachtisch", "besonnen", "klarinette", "anregen", "aufregen", "erregen", "abregen", "donnerstag", "haferflocke", "grabend",
];

/// a valid stretch of text folded as lexicon.ts's fold() folds it
fn fold_str(s: &str) -> String {
    let lower: String = s.nfc().collect::<String>().to_lowercase();
    let mut out = String::with_capacity(lower.len());
    for c in lower.chars() {
        match c {
            'ä' => out.push_str("ae"),
            'ö' => out.push_str("oe"),
            'ü' => out.push_str("ue"),
            'ß' => out.push_str("ss"),
            '\u{fe0e}' | '\u{fe0f}' => {}
            c => out.push(c),
        }
    }
    out
}

/// the folded text's UTF-16 units; lone surrogates pass through as they are (JS's normalize and toLowerCase leave
/// them), the valid stretches between them folded
fn fold_units(units: &[u16]) -> Vec<u16> {
    let mut out = Vec::with_capacity(units.len());
    let mut run = Vec::new();
    let flush = |run: &mut Vec<u16>, out: &mut Vec<u16>| {
        if !run.is_empty() {
            out.extend(fold_str(&String::from_utf16(run).unwrap()).encode_utf16());
            run.clear();
        }
    };
    let mut i = 0;
    while i < units.len() {
        let u = units[i];
        let pair = (0xd800..0xdc00).contains(&u) && i + 1 < units.len() && (0xdc00..0xe000).contains(&units[i + 1]);
        if pair {
            run.extend_from_slice(&units[i..i + 2]);
            i += 2;
        } else if (0xd800..0xe000).contains(&u) {
            flush(&mut run, &mut out);
            out.push(u);
            i += 1;
        } else {
            run.push(u);
            i += 1;
        }
    }
    flush(&mut run, &mut out);
    out
}

struct End {
    /// None: a HIDDEN word
    effect: Option<Effect>,
    how: Match,
}

#[derive(Default)]
struct Node {
    next: HashMap<u16, usize>,
    ends: Vec<End>,
}

fn trie() -> &'static Vec<Node> {
    static TRIE: OnceLock<Vec<Node>> = OnceLock::new();
    TRIE.get_or_init(|| {
        let mut nodes = vec![Node::default()];
        let mut add = |word: &str, effect: Option<Effect>, how: Match| {
            let mut n = 0;
            for c in fold_str(word).encode_utf16() {
                n = match nodes[n].next.get(&c) {
                    Some(&m) => m,
                    None => {
                        nodes.push(Node::default());
                        let m = nodes.len() - 1;
                        nodes[n].next.insert(c, m);
                        m
                    }
                };
            }
            nodes[n].ends.push(End { effect, how });
        };
        for (effect, any, start, whole, emoji) in TABLE {
            for w in any {
                add(w, Some(effect), Match::Any);
            }
            for w in start {
                add(w, Some(effect), Match::Start);
            }
            for w in whole {
                add(w, Some(effect), Match::Whole);
            }
            for w in emoji {
                add(w, Some(effect), Match::Any);
            }
        }
        for w in HIDDEN {
            add(w, None, Match::Any);
        }
        nodes
    })
}

/// the code point at i (a pair read as one; a lone surrogate as itself)
fn code_point(s: &[u16], i: usize) -> u32 {
    let u = s[i] as u32;
    if (0xd800..0xdc00).contains(&u) && i + 1 < s.len() && (0xdc00..0xe000).contains(&(s[i + 1] as u32)) {
        return 0x10000 + ((u - 0xd800) << 10) + (s[i + 1] as u32 - 0xdc00);
    }
    u
}

/// a letter or a mark of one at i (JS's /[\p{L}\p{M}]/uy at lastIndex i)
fn letter_at(s: &[u16], i: usize) -> bool {
    if i >= s.len() {
        return false;
    }
    char::from_u32(code_point(s, i))
        .map(|c| matches!(c.general_category_group(), GeneralCategoryGroup::Letter | GeneralCategoryGroup::Mark))
        .unwrap_or(false)
}

fn letter_before(s: &[u16], i: usize) -> bool {
    if i == 0 {
        return false;
    }
    let mut a = i - 1;
    let lo = s[a];
    if (0xdc00..=0xdfff).contains(&lo) && a > 0 {
        let hi = s[a - 1];
        if (0xd800..=0xdbff).contains(&hi) {
            a -= 1;
        }
    }
    letter_at(s, a)
}

fn letters(s: &[u16], a: usize, b: usize) -> bool {
    let mut j = a;
    while j < b {
        if !letter_at(s, j) {
            return false;
        }
        // JS's codePointAt: a pair read whole only from its first unit
        j += if code_point(s, j) > 0xffff { 2 } else { 1 };
    }
    true
}

fn fits(s: &[u16], j: usize, end: &End, starts: bool) -> bool {
    end.how == Match::Any || (starts && (end.how == Match::Start || !letter_at(s, j)))
}

/// the effects a text names, and how often
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Words {
    pub named: BTreeMap<Effect, u32>,
}

impl Words {
    pub fn has(&self, e: Effect) -> bool {
        self.named.contains_key(&e)
    }

    /// 0 not named … 1 named often: half once, three quarters twice, and so on
    pub fn strength(&self, e: Effect) -> f64 {
        1.0 - 0.5f64.powi(self.named.get(&e).copied().unwrap_or(0) as i32)
    }

    pub fn count(&self, e: Effect) -> u32 {
        self.named.get(&e).copied().unwrap_or(0)
    }
}

pub fn read_words(src: &str) -> Words {
    read_words_units(&src.encode_utf16().collect::<Vec<_>>())
}

/// the words of a text given as UTF-16 units, as JS holds it
pub fn read_words_units(src: &[u16]) -> Words {
    let nodes = trie();
    let s = fold_units(src);
    let mut named = BTreeMap::new();
    let mut reach = 0usize;
    let mut word = 0u32;
    let mut counted: HashMap<Effect, u32> = HashMap::new();
    for i in 0..s.len() {
        let Some(&first) = nodes[0].next.get(&s[i]) else { continue };
        let mut n = Some(first);
        let mut starts: Option<bool> = None;
        let mut len = 0;
        let mut found: Option<usize> = None;
        let mut j = i + 1;
        while let Some(k) = n {
            if !nodes[k].ends.is_empty() {
                let st = *starts.get_or_insert_with(|| !letter_before(&s, i));
                if nodes[k].ends.iter().any(|e| fits(&s, j, e, st)) {
                    len = j - i;
                    found = Some(k);
                }
            }
            n = if j < s.len() { nodes[k].next.get(&s[j]).copied() } else { None };
            j += 1;
        }
        let Some(f) = found else { continue };
        if i + len <= reach {
            continue;
        }
        if reach == 0 || !letters(&s, (reach - 1).min(i), i + 1) {
            word += 1;
        }
        reach = i + len;
        for end in &nodes[f].ends {
            let Some(e) = end.effect else { continue };
            if !fits(&s, reach, end, starts.unwrap()) || counted.get(&e) == Some(&word) {
                continue;
            }
            counted.insert(e, word);
            *named.entry(e).or_insert(0) += 1;
        }
    }
    Words { named }
}
