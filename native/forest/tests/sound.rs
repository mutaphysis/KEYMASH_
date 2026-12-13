//! The port composes what the TS composer does, note for note: fixtures/sound.json (`bun native/forest/fixtures/sound.ts`).
use forest::composer::{bridge, Bar, Composer, Hand, Handover, Section, Style};
use serde_json::Value;

fn fixture() -> Value {
    serde_json::from_str(include_str!("../fixtures/sound.json")).unwrap()
}

/// equal, or a few ulps apart (Math.sin may round the last bit unlike the platform's libm)
fn close(a: f64, b: &Value, what: &str) {
    let b = b.as_f64().unwrap_or_else(|| panic!("{what}: {b} is no number"));
    assert!((a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0), "{what}: {a} vs {b}");
}

fn hand(h: Hand) -> &'static str {
    match h {
        Hand::Lh => "lh",
        Hand::Rh => "rh",
    }
}

fn same_bar(b: &Bar, t: &Value, what: &str) {
    assert_eq!(b.chord, t["chord"].as_str().unwrap(), "{what}: chord");
    let section = match b.section {
        Section::A => "A",
        Section::B => "B",
        Section::A2 => "A2",
    };
    assert_eq!(section, t["section"].as_str().unwrap(), "{what}: section");
    assert_eq!(b.family.name(), t["family"].as_str().unwrap(), "{what}: family");
    assert_eq!(b.carol, t["carol"].as_str(), "{what}: carol");
    assert_eq!(b.index as u64, t["index"].as_u64().unwrap(), "{what}: index");
    close(b.beats, &t["beats"], &format!("{what}: beats"));
    close(b.bpm, &t["bpm"], &format!("{what}: bpm"));
    close(b.stretch, &t["stretch"], &format!("{what}: stretch"));
    for (i, x) in b.tones.iter().enumerate() {
        close(*x, &t["tones"][i], &format!("{what}: tones[{i}]"));
    }
    for (i, p) in b.pedal.iter().enumerate() {
        close(p.beat, &t["pedal"][i]["beat"], &format!("{what}: pedal"));
        assert_eq!(p.down, t["pedal"][i]["down"].as_bool().unwrap());
    }
    let notes = t["notes"].as_array().unwrap();
    assert_eq!(b.notes.len(), notes.len(), "{what}: notes");
    for (i, (n, m)) in b.notes.iter().zip(notes).enumerate() {
        let w = format!("{what}: note {i}");
        assert_eq!(hand(n.hand), m["hand"].as_str().unwrap(), "{w}: hand");
        close(n.beat, &m["beat"], &format!("{w}: beat"));
        close(n.midi, &m["midi"], &format!("{w}: midi"));
        close(n.dur, &m["dur"], &format!("{w}: dur"));
        close(n.vel, &m["vel"], &format!("{w}: vel"));
    }
}

#[test]
fn composer_matches_ts() {
    let styles = [Style::Summer, Style::Autumn, Style::Winter, Style::Spring, Style::Christmas];
    for r in fixture()["runs"].as_array().unwrap() {
        let (seed, style, night) = (r["seed"].as_u64().unwrap() as u32, Style::of(r["style"].as_str().unwrap()), r["night"].as_f64().unwrap());
        let what = format!("seed {seed} {style:?} night {night}");
        let mut c = Composer::new(seed, style, night, None);
        for (i, t) in r["bars"].as_array().unwrap().iter().enumerate() {
            if i == 36 {
                c.season = styles[(styles.iter().position(|s| *s == style).unwrap() + 1) % 5];
                c.night = 1.0 - night;
            }
            if i % 11 == 3 {
                c.peek();
            }
            same_bar(&c.next(), t, &format!("{what}, bar {i}"));
        }
        assert_eq!(c.key as u64, r["key"].as_u64().unwrap(), "{what}: key");
        assert_eq!(c.key_name(), r["keyName"].as_str().unwrap(), "{what}: key name");
        close(c.tempo(), &r["tempo"], &format!("{what}: tempo"));
    }
}

#[test]
fn bridges_match_ts() {
    let styles = [Style::Summer, Style::Autumn, Style::Winter, Style::Spring, Style::Christmas];
    for (n, b) in fixture()["bridges"].as_array().unwrap().iter().enumerate() {
        let i = n / 8;
        let seed = b["seed"].as_u64().unwrap() as u32;
        let (sec, stopped) = (b["sec"].as_f64().unwrap(), b["stopped"].as_bool().unwrap());
        let what = format!("bridge seed {seed} sec {sec} stopped {stopped}");
        let mut old = Composer::new(seed, styles[i % 5], if i % 2 == 1 { 0.7 } else { 0.0 }, None);
        for _ in 0..5 + i {
            old.next();
        }
        let last = old.next();
        let mut next = Composer::new(seed ^ 0x5bd1e995, styles[(i + 2) % 5], if i % 3 != 0 { 0.0 } else { 1.0 }, None);
        let beat = 60.0 / last.bpm;
        close(beat, &b["beat"], &format!("{what}: beat"));
        let out = bridge(&old, &mut next, sec, &Handover { beat, tones: stopped.then_some(last.tones) });
        let chords = b["b"]["chords"].as_array().unwrap();
        assert_eq!(out.chords.len(), chords.len(), "{what}: chords");
        for ((t, name), c) in out.chords.iter().zip(chords) {
            close(*t, &c["t"], &format!("{what}: chord time"));
            assert_eq!(name, c["name"].as_str().unwrap(), "{what}: chord");
        }
        let notes = b["b"]["notes"].as_array().unwrap();
        assert_eq!(out.notes.len(), notes.len(), "{what}: notes");
        for (k, (x, m)) in out.notes.iter().zip(notes).enumerate() {
            let w = format!("{what}: note {k}");
            assert_eq!(hand(x.hand), m["hand"].as_str().unwrap(), "{w}");
            for (v, key) in [(x.t, "t"), (x.midi, "midi"), (x.dur, "dur"), (x.vel, "vel")] {
                close(v, &m[key], &format!("{w}: {key}"));
            }
        }
        same_bar(&next.next(), &b["after"], &format!("{what}: after"));
    }
}
