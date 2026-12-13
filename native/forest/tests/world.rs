//! The port reads the world up to its climate as the TS does, and its climate moves as the TS one does:
//! fixtures/world.json (`bun native/forest/fixtures/world.ts`).
use forest::climate::{air_of, settled, step_climate, sun_dir, ClimateNow, CLIMATE_RATES};
use forest::crown::Crown;
use forest::lexicon::{read_words_units, Effect};
use forest::trees::Tree;
use forest::world::read_world_units;
use forest::ground::WORLD;
use serde_json::Value;

fn cases() -> Vec<Value> {
    serde_json::from_str(include_str!("../fixtures/world.json")).unwrap()
}

fn units(c: &Value) -> Vec<u16> {
    c["units"].as_array().unwrap().iter().map(|u| u.as_u64().unwrap() as u16).collect()
}

/// equal, or a few ulps apart (Math.sin, exp and log may round the last bit unlike the platform's libm)
fn close(a: f64, b: &Value, what: &str) {
    let b = b.as_f64().unwrap_or_else(|| panic!("{what}: {b} is no number"));
    let tol = 1e-9 * a.abs().max(b.abs()).max(1.0);
    assert!((a - b).abs() <= tol, "{what}: {a} vs {b}");
}

fn close_all(a: &[f64], b: &Value, what: &str) {
    let b = b.as_array().unwrap();
    assert_eq!(a.len(), b.len(), "{what}: length");
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        close(*x, y, &format!("{what}[{i}]"));
    }
}

#[test]
fn words_match_ts() {
    for c in cases() {
        let w = read_words_units(&units(&c));
        let mine: std::collections::BTreeMap<String, u64> = w.named.iter().map(|(e, n)| (e.name().to_string(), *n as u64)).collect();
        let theirs: std::collections::BTreeMap<String, u64> =
            c["words"].as_object().unwrap().iter().map(|(k, v)| (k.clone(), v.as_u64().unwrap())).collect();
        assert_eq!(mine, theirs, "{:?}", units(&c));
    }
    // every effect has a name the fixture can use
    assert_eq!(Effect::ALL.len(), 17);
}

#[test]
fn world_matches_ts() {
    for c in cases() {
        let u = units(&c);
        let w = read_world_units(&u);
        let trees: Vec<Tree> = serde_json::from_value(c["trees"].clone()).unwrap();
        assert_eq!(w.trees.len(), trees.len(), "{u:?} trees");
        for (i, (a, b)) in w.trees.iter().zip(&trees).enumerate() {
            let flat = |t: &Tree| {
                let mut v = vec![t.x, t.trunk as f64, t.flip as u8 as f64, t.tilt, t.scale, t.stretch, t.saturation, t.climb, t.leaves as f64, t.pace, t.depth];
                v.extend(t.tint);
                v.extend(t.seed);
                v.extend(t.foliage);
                v
            };
            let theirs: Vec<Value> = flat(b).into_iter().map(Value::from).collect();
            close_all(&flat(a), &Value::from(theirs), &format!("{u:?} tree {i}"));
        }
        let m = forest::manifest::Manifest::parse(include_str!("../../../src/modes/mycelium/assets/manifest.json")).unwrap();
        let mine = forest::layers::trunks::meshes(&m, &w.terrain, &w.trees);
        let theirs = c["trunkVerts"].as_array().unwrap();
        assert_eq!(mine.len(), theirs.len(), "{u:?} trunk verts");
        for (i, (a, b)) in mine.iter().zip(theirs).enumerate() {
            let b = b.as_f64().unwrap();
            assert!((*a as f64 - b).abs() <= 1e-4 * b.abs().max(1.0), "{u:?} trunk float {i}: {a} vs {b}");
        }
        // the far woods: each row's depth, terrain (as heights) and trees; a sample of their meshes
        let far = &c["far"];
        let rows = far["rows"].as_array().unwrap();
        assert_eq!(w.far.len(), rows.len(), "{u:?} far rows");
        let at: Vec<f64> = far["heightsAt"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
        for (r, (a, b)) in w.far.iter().zip(rows).enumerate() {
            close(a.depth, &b["depth"], &format!("{u:?} far row {r} depth"));
            let heights: Vec<f64> = at.iter().map(|&x| a.terrain.height_at(x)).collect();
            close_all(&heights, &b["heights"], &format!("{u:?} far row {r} terrain"));
            let trees: Vec<Tree> = serde_json::from_value(b["trees"].clone()).unwrap();
            assert_eq!(a.trees.len(), trees.len(), "{u:?} far row {r} trees");
            for (i, (x, y)) in a.trees.iter().zip(&trees).enumerate() {
                let v = |t: &Tree| vec![t.x, t.trunk as f64, t.flip as u8 as f64, t.tilt, t.scale, t.stretch];
                close_all(&v(x), &Value::from(v(y)), &format!("{u:?} far row {r} tree {i}"));
            }
        }
        let (verts, floor, _) = forest::layers::far::lay_out(&m, &w.far);
        let k = far["sample"].as_u64().unwrap() as usize;
        for (name, mine, theirs) in [("far verts", &verts, &far["verts"]), ("far floor", &floor, &far["floor"])] {
            let mine: Vec<f32> = mine.iter().step_by(k).copied().collect();
            let theirs = theirs.as_array().unwrap();
            assert_eq!(mine.len(), theirs.len(), "{u:?} {name}");
            for (i, (a, b)) in mine.iter().zip(theirs).enumerate() {
                let b = b.as_f64().unwrap();
                assert!((*a as f64 - b).abs() <= 1e-3 * b.abs().max(1.0), "{u:?} {name} sample {i}: {a} vs {b}");
            }
        }
        // what lies buried, and the roots grown around it (a sample of their points)
        let buried: Vec<forest::buried::Buried> = serde_json::from_value(c["buried"].clone()).unwrap();
        assert_eq!(w.buried.len(), buried.len(), "{u:?} buried");
        for (i, (a, b)) in w.buried.iter().zip(&buried).enumerate() {
            assert_eq!((&a.frame, a.flip), (&b.frame, b.flip), "{u:?} buried {i}");
            close_all(&[a.x, a.depth, a.scale, a.tilt], &Value::from(vec![b.x, b.depth, b.scale, b.tilt]), &format!("{u:?} buried {i}"));
        }
        let roots = c["roots"].as_array().unwrap();
        assert_eq!(w.roots.len(), roots.len(), "{u:?} roots");
        for (i, (a, b)) in w.roots.iter().zip(roots).enumerate() {
            assert_eq!(a.tree as u64, b["tree"].as_u64().unwrap(), "{u:?} root {i} tree");
            assert_eq!(a.pts.len() as u64, b["n"].as_u64().unwrap(), "{u:?} root {i} points");
            close(a.along0, &b["along0"], &format!("{u:?} root {i} along0"));
            let mine: Vec<f64> = a.pts.iter().step_by(k).map(|&v| v as f64).collect();
            close_all(&mine, &b["pts"], &format!("{u:?} root {i} pts"));
        }
        // the mycelium: its strands, a sample of its points and births, where it comes up
        let h = &c["hyphae"];
        let strands: Vec<(usize, usize)> = serde_json::from_value(h["strands"].clone()).unwrap();
        assert_eq!(w.hyphae.strands.len(), strands.len(), "{u:?} hyphae strands");
        assert_eq!(w.hyphae.strands, strands, "{u:?} hyphae strands");
        assert_eq!(w.hyphae.pts.len() as u64, h["n"].as_u64().unwrap(), "{u:?} hyphae points");
        let mine: Vec<f64> = w.hyphae.pts.iter().step_by(k).map(|&v| v as f64).collect();
        close_all(&mine, &h["pts"], &format!("{u:?} hyphae pts"));
        let mine: Vec<f64> = w.hyphae.births.iter().step_by(k).map(|&v| v as f64).collect();
        close_all(&mine, &h["births"], &format!("{u:?} hyphae births"));
        close(w.hyphae.grown, &h["grown"], &format!("{u:?} hyphae grown"));
        let rises = h["rises"].as_array().unwrap();
        assert_eq!(w.hyphae.rises.len(), rises.len(), "{u:?} rises");
        for (i, (a, b)) in w.hyphae.rises.iter().zip(rises).enumerate() {
            close_all(&[a.x, a.birth], &Value::from(vec![b["x"].clone(), b["birth"].clone()]), &format!("{u:?} rise {i}"));
        }
        // the roots' and the net's ribbons, as their layers build them
        let mut roots = forest::ribbon::Ribbons::new(forest::roots::ROOT_POINTS, forest::roots::ROOT_LINES, forest::roots::ROOT_STRIDE - 3, true);
        for root in &w.roots {
            let n = root.pts.len() / forest::roots::ROOT_STRIDE;
            if roots.add(&w.terrain, &root.pts, 0, n, forest::ribbon::Reach { widen: 3.0, pad: 4.0 }, root.along0).is_none() {
                break;
            }
        }
        let mut net = forest::ribbon::Ribbons::new(forest::hyphae::HYPHAE_POINTS, forest::hyphae::HYPHAE_STRANDS, forest::hyphae::HYPHA_STRIDE - 3, true);
        for &(first, count) in &w.hyphae.strands {
            if net.add(&w.terrain, &w.hyphae.pts, first, count, forest::ribbon::Reach { widen: 1.0, pad: 7.0 }, 0.0).is_none() {
                break;
            }
        }
        for (name, r) in [("roots", &roots), ("hyphae", &net)] {
            let want = &c["ribbons"][name];
            assert_eq!(r.vertex_count as u64, want["verts"].as_u64().unwrap(), "{u:?} {name} ribbon vertices");
            assert_eq!(r.tri_count as u64, want["tris"].as_u64().unwrap(), "{u:?} {name} ribbon indices");
            let v: Vec<f64> = r.verts[..r.vertex_count * r.stride].iter().step_by(k).map(|&v| v as f64).collect();
            close_all(&v, &want["v"], &format!("{u:?} {name} ribbon verts"));
            let t: Vec<u64> = r.tris[..r.tri_count].iter().step_by(7).map(|&i| i as u64).collect();
            let wt: Vec<u64> = serde_json::from_value(want["t"].clone()).unwrap();
            assert_eq!(t, wt, "{u:?} {name} ribbon tris");
        }
        // what grows out of the moss, and how the story ends
        let plants: Vec<forest::undergrowth::Plant> = serde_json::from_value(c["plants"].clone()).unwrap();
        assert_eq!(w.plants.len(), plants.len(), "{u:?} plants");
        for (i, (a, b)) in w.plants.iter().zip(&plants).enumerate() {
            assert_eq!((&a.frame, a.hill, a.flip, a.summer), (&b.frame, b.hill, b.flip, b.summer), "{u:?} plant {i}");
            let v = |p: &forest::undergrowth::Plant| vec![p.x, p.scale, p.tilt, p.sway, p.phase, p.turns];
            close_all(&v(a), &Value::from(v(b)), &format!("{u:?} plant {i}"));
        }
        let shrooms: Vec<forest::undergrowth::Shroom> = serde_json::from_value(c["shrooms"].clone()).unwrap();
        assert_eq!(w.shrooms.len(), shrooms.len(), "{u:?} shrooms");
        for (i, (a, b)) in w.shrooms.iter().zip(&shrooms).enumerate() {
            assert_eq!((a.kind, a.rise, a.flip), (b.kind, b.rise, b.flip), "{u:?} shroom {i}");
            let v = |m: &forest::undergrowth::Shroom| vec![m.x, m.scale, m.deep, m.delay, m.hold, m.seed];
            close_all(&v(a), &Value::from(v(b)), &format!("{u:?} shroom {i}"));
        }
        close(w.finale, &c["finale"], &format!("{u:?} finale"));
        // the next slice, standing on this one's front far row, in its climate a season on
        {
            let nx = &c["next"];
            let stand = forest::far::front_of(&w.far, WORLD.x0, WORLD.x1).expect("a front row");
            let xs = |v: Vec<f64>, what: &str| close_all(&v, &nx[what], &format!("{u:?} next {what}"));
            xs(stand.trees.iter().map(|t| t.x).collect(), "stand");
            let ongoing: forest::climate::Climate = serde_json::from_value(nx["ongoing"].clone()).unwrap();
            let n = forest::world::read_world_with(&u, &forest::world::WorldOptions { slice: 1, ongoing: Some(ongoing), stand: Some(stand) });
            assert!(n.carried);
            xs(n.trees.iter().map(|t| t.x).collect(), "trees");
            xs(n.crown.pieces.iter().map(|p| p.dx).collect(), "pieces");
            close(n.crown.season, &nx["season"], &format!("{u:?} next season"));
            xs(n.buried.iter().map(|b| b.x).collect(), "buried");
            xs(vec![n.hyphae.pts.len() as f64, n.hyphae.strands.len() as f64, n.hyphae.grown as f64], "hyphae");
            xs(n.plants.iter().map(|p| p.x).collect(), "plants");
            xs(n.shrooms.iter().map(|m| m.x).collect(), "shrooms");
            let far: Vec<Value> = nx["far"].as_array().unwrap().iter().flat_map(|r| r.as_array().unwrap().clone()).collect();
            let mine: Vec<f64> = n.far.iter().flat_map(|r| [r.depth, r.trees.len() as f64, r.trees.first().map_or(0.0, |t| t.x)]).collect();
            close_all(&mine, &Value::from(far), &format!("{u:?} next far"));
            close(n.finale, &nx["finale"], &format!("{u:?} next finale"));
        }
        // the story's shots, its own finale and each asked for
        use forest::story::Story;
        let story_world = std::sync::Arc::new(read_world_units(&u));
        for st in c["story"].as_array().unwrap() {
            let ask = st["ask"].as_str().map(|n| *forest::story::FINALES.iter().find(|f| f.name() == n).unwrap());
            let mut s = Story::new(story_world.clone(), ask);
            assert_eq!(s.finale.name(), st["finale"].as_str().unwrap(), "{u:?} finale for {ask:?}");
            for (k, shot) in st["shots"].as_array().unwrap().iter().enumerate() {
                let age = k as f64 * 0.5;
                let mine = s.at(age);
                let what = format!("{u:?} {ask:?} shot at {age}");
                assert_eq!(mine.name, shot[0].as_str().unwrap(), "{what}");
                close_all(&[mine.x, mine.y, mine.zoom, mine.lift], &Value::from(shot.as_array().unwrap()[1..5].to_vec()), &what);
                assert_eq!(s.done(age), shot[5].as_bool().unwrap(), "{what} done");
            }
        }
        let crown: Crown = serde_json::from_value(c["crown"].clone()).unwrap();
        assert_eq!(w.crown.pieces.len(), crown.pieces.len(), "{u:?} pieces");
        for (i, (a, b)) in w.crown.pieces.iter().zip(&crown.pieces).enumerate() {
            assert_eq!((a.tree, a.layer, a.behind), (b.tree, b.layer, b.behind), "{u:?} piece {i}");
            let v = |p: &forest::crown::Piece| vec![p.dx, p.bottom, p.left, p.right, p.ry, p.round, p.wobble];
            close_all(&v(a), &Value::from(v(b)), &format!("{u:?} piece {i}"));
        }
        close(w.crown.season, &Value::from(crown.season), &format!("{u:?} season"));
        close_all(&w.crown.seasons, &Value::from(crown.seasons.clone()), &format!("{u:?} seasons"));
        close_all(&w.flecks, &c["flecks"], &format!("{u:?} flecks"));
        let k = &c["climate"];
        assert_eq!(w.climate.seed as u64, k["seed"].as_u64().unwrap(), "{u:?} seed");
        for (name, v) in [("year", w.climate.year), ("day", w.climate.day), ("cold", w.climate.cold), ("season", w.climate.season), ("night", w.climate.night)] {
            close(v, &k[name], &format!("{u:?} climate.{name}"));
        }
        assert_eq!(w.climate.weather.snows, k["weather"]["snows"].as_bool().unwrap(), "{u:?} snows");
    }
}

fn check(now: &ClimateNow, s: &Value, what: &str) {
    let c = &now.c;
    for (name, v) in [
        ("year", c.year),
        ("day", c.day),
        ("season", c.season),
        ("night", c.night),
        ("rain", c.rain),
        ("snow", c.snow),
        ("fog", c.fog),
        ("cloud", c.cloud),
        ("wet", now.wet),
        ("soak", now.soak),
        ("pack", now.pack),
    ] {
        close(v, &s[name], &format!("{what} {name}"));
    }
    assert_eq!(now.easing, s["easing"].as_bool().unwrap(), "{what} easing");
    // the same 32 bits: JS holds the seed unsigned until its first `| 0`, signed after
    assert_eq!(now.rng as i64, s["rng"].as_i64().unwrap().rem_euclid(1 << 32), "{what} rng");
    let w = &c.weather;
    for (name, v) in [("cloud", w.cloud), ("fall", w.fall), ("storm", w.storm), ("fog", w.fog), ("mist", w.mist), ("dir", w.dir)] {
        close(v, &s["weather"][name], &format!("{what} weather.{name}"));
    }
    assert_eq!(w.snows, s["weather"]["snows"].as_bool().unwrap(), "{what} snows");
    let air = air_of(now);
    for (name, v) in [("skyHigh", air.sky_high), ("skyLow", air.sky_low), ("light", air.light), ("tint", air.tint), ("deep", air.deep)] {
        close_all(&v, &s["air"][name], &format!("{what} air.{name}"));
    }
    close(c.sun.strength, &s["lit"]["uSunStrength"], &format!("{what} uSunStrength"));
    close(c.sun.warmth, &s["lit"]["uSunWarmth"], &format!("{what} uSunWarmth"));
    close_all(&sun_dir(c.sun.slant), &s["lit"]["uSunDir"], &format!("{what} uSunDir"));
    for (name, v) in [("uWindTime", now.wind_time), ("uWindDrift", now.wind_drift), ("uWindBreeze", c.wind.breeze), ("uWindGust", c.wind.gust), ("uWindDir", c.wind.dir)] {
        close(v, &s["wind"][name], &format!("{what} {name}"));
    }
}

#[test]
fn climate_moves_as_ts() {
    let cases = cases();
    let worlds: Vec<_> = cases.iter().map(|c| read_world_units(&units(c))).collect();
    for (k, c) in cases.iter().enumerate() {
        let dt = c["dt"].as_f64().unwrap();
        let every = c["every"].as_u64().unwrap() as usize;
        let steps = c["steps"].as_array().unwrap();
        let total = (steps.len() - 1) * every;
        let mut now = settled(&worlds[k].climate);
        for i in 0..=total {
            if i % every == 0 {
                check(&now, &steps[i / every], &format!("{:?} step {i}", units(c)));
            }
            let goal = if i < total / 2 { &worlds[k].climate } else { &worlds[(k + 1) % worlds.len()].climate };
            step_climate(&mut now, goal, dt, false, &CLIMATE_RATES, None);
        }
    }
}
