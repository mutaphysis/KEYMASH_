//! hyphae.ts: the mycelium under the forest floor, a mycorrhizal net living on the trees' fine roots. It sheathes
//! each fine root's last stretch, sends strands from the tips into the soil (wandering, forking, fusing into each
//! other), links neighbouring trees with cords growing to meet, rises to just under the moss where it will fruit, and
//! starts from a few spores digging down to the roots. Its shape is grown first, its time after: every point carries
//! the second the spread from the spores reaches it (spreading, Dijkstra in a bucket queue), and how much has grown is
//! a function of its slice's age (coverage).
//!
//! A line-for-line port: the random numbers come in the order hyphae.ts draws them (a sprout's arguments before the
//! sprout's own), Math.round is half up, and what the TS holds in Float32Arrays is rounded to f32 where it is.
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

use crate::rng::{span, Mulberry32};
use crate::roots::{Root, ROOT_STRIDE};
use crate::space::{kinds, Shape, Soil, SoilKind};
use crate::trees::Tree;

/// where the net comes up under the moss, and when
#[derive(Clone, Debug)]
pub struct Rise {
    pub x: f64,
    pub birth: f64,
}

#[derive(Clone, Debug)]
pub struct Hyphae {
    /// per point HYPHA_STRIDE floats: x, depth, radius, birth, arc, strand's number, link, moss depth, lead, rise
    pub pts: Vec<f32>,
    /// each strand's first point and how many
    pub strands: Vec<(usize, usize)>,
    /// when the last point has grown
    pub grown: f64,
    /// every point's birth, sorted
    pub births: Vec<f32>,
    pub rises: Vec<Rise>,
}

pub const HYPHA_STRIDE: usize = 10;
pub const HYPHAE_POINTS: usize = 28000;
pub const HYPHAE_STRANDS: usize = 2300;
pub const RISES: usize = 12;
const RISE_APART: f64 = 150.0;
pub const RISE_EDGE: f64 = 300.0;
const SIDE: f64 = 260.0;
const SIDE_BEND: f64 = 0.45;
const STEP: f64 = 6.0;
const UNDER_MOSS: f64 = 15.0;
const DEEP: f64 = 820.0;
pub const HYPHAE_DEEPEST: f64 = 1500.0;
const DIVERS: [f64; 2] = [3.0, 6.0];
const DIVE_FROM: f64 = 420.0;
const DIVE: f64 = 0.3;
const DIVE_STEPS: [f64; 2] = [110.0, 200.0];
const LEAD_SHEATH: f64 = 12.0;
const LEAD_SPORE: f64 = 10.0;
const LEAD_JOINED: f64 = 0.0;
const SPEED: f64 = 100.0;
const LINK_SPEED: f64 = 1.4;
const FORK: f64 = 0.13;
const WANDER: f64 = 0.09;
const TURN: f64 = 0.1;
const FUSE: f64 = 5.0;
const CELL: f64 = 8.0;
const THICK: f64 = 1.2;
const THIN: f64 = 0.7;
const CORD: f64 = 2.3;
const SHEATH: f64 = 170.0;
const ALONG: f64 = 170.0;
const WRAP: f64 = 64.0;
const SPORES: [f64; 2] = [2.0, 4.0];
const SPORE_FIRST: f64 = 0.5;
const SPORE_GAP: [f64; 2] = [1.0, 2.5];
const SPORE_TRUNK: f64 = 90.0;
const SPORE_SPOTS: usize = 8;
const SPORE_DIG: f64 = 220.0;
const SPORE_SPEED: f64 = 40.0;
const SPORE_LOOSE: [f64; 2] = [1.0, 2.0];
const CREEP: f64 = 25.0;
const PACE: f64 = 1.35;
const SLOT: f64 = 1.0 / 120.0;
const SHEATHED: usize = 14;
const BARE: f64 = 50.0;
const STEER: f64 = 0.16;
const GUIDED: i64 = 260;
const JOIN_REACH: f64 = 600.0;
const JOIN_ROUNDS: usize = 3;
const JOIN_CELL: f64 = 32.0;
const RISE_DEEP: f64 = 330.0;
const RISE_TRUNK: f64 = 130.0;
const RISE_SWELL: f64 = 160.0;
const RISE_CORD: f64 = 2.8;
const KNOT: [f64; 2] = [6.0, 9.0];
const KNOT_STEPS: [f64; 2] = [4.0, 10.0];
const KNOT_FROM: f64 = 60.0;
const KEEP: f64 = 4.0;
const SHARP: f64 = 0.82;
const SOFTEN: usize = 3;
const ROW: usize = 8;

/// JS's Math.round: half up
fn js_round(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// a sheathed root tip
struct Tip0 {
    x: f64,
    d: f64,
    heading: f64,
    arc: f64,
    tree: usize,
    at: Vec<usize>,
}

#[derive(Clone, Default)]
struct Tip {
    x: f64,
    d: f64,
    heading: f64,
    arc: f64,
    w: f64,
    gen: i32,
    left: i64,
    strand: usize,
    turn: f64,
    since: i64,
    partner: Option<usize>,
    goal: Option<(f64, f64)>,
    link: f64,
    done: bool,
    rise: bool,
    toward: f64,
    deep: bool,
    up: bool,
    spore: bool,
    onto: Option<usize>,
}

/// what a sprout is given over its defaults (hyphae.ts `extra`)
#[derive(Clone, Default)]
struct Extra {
    lead: Option<f64>,
    spore: bool,
    link: f64,
    left: Option<i64>,
    goal: Option<(f64, f64)>,
    rise: bool,
    toward: f64,
    up: bool,
    deep: bool,
    onto: Option<usize>,
}

/// the net's points while it grows: each a column
#[derive(Default)]
struct Net {
    x: Vec<f64>,
    d: Vec<f64>,
    a: Vec<f64>,
    w: Vec<f64>,
    l: Vec<f64>,
    r: Vec<f64>,
    owner: Vec<usize>,
    lists: Vec<Vec<usize>>,
    grid: HashMap<i64, Vec<usize>>,
    leads: Vec<f64>,
    paces: Vec<f64>,
    edges: Vec<f64>,
    /// the arena of tips, and which of them are live (in the TS's order)
    arena: Vec<Tip>,
    tips: Vec<usize>,
}

fn key(x: f64, d: f64) -> i64 {
    (x / CELL).floor() as i64 * 4096 + (d / CELL).floor() as i64
}

impl Net {
    fn len(&self) -> usize {
        self.x.len()
    }

    #[allow(clippy::too_many_arguments)]
    fn push(&mut self, strand: usize, x: f64, d: f64, arc: f64, w: f64, link: f64, toward: f64) {
        self.x.push(x);
        self.d.push(d);
        self.a.push(arc);
        self.w.push(w);
        self.l.push(link);
        self.r.push(toward);
        self.owner.push(strand);
        let j = self.x.len() - 1;
        self.lists[strand].push(j);
        self.grid.entry(key(x, d)).or_default().push(j);
    }

    fn strand(&mut self, lead: f64, pace: f64) -> usize {
        self.lists.push(vec![]);
        self.leads.push(lead);
        self.paces.push(pace);
        self.lists.len() - 1
    }

    fn join(&mut self, a: usize, b: usize, wait: f64) {
        self.edges.extend([a as f64, b as f64, wait * PACE]);
    }

    fn full(&self) -> bool {
        self.x.len() >= HYPHAE_POINTS - 2 || self.lists.len() >= HYPHAE_STRANDS
    }

    /// a new strand from x, d, joined at its start to `from`, `wait` seconds after them; its tip
    #[allow(clippy::too_many_arguments)]
    fn sprout(&mut self, r: &mut Mulberry32, from: &[usize], x: f64, d: f64, heading: f64, arc: f64, w: f64, gen: i32, extra: Extra, wait: f64) -> Option<usize> {
        if self.full() {
            return None;
        }
        let pace = 1.0 / if extra.spore { SPORE_SPEED } else { SPEED * 0.88f64.powf(gen as f64) * if extra.link != 0.0 { LINK_SPEED } else { 1.0 } };
        let s = self.strand(extra.lead.unwrap_or(LEAD_JOINED), pace);
        self.push(s, x, d, arc, w, extra.link, extra.toward);
        let at = self.len() - 1;
        for &j in from {
            self.join(j, at, wait);
        }
        let base = if gen == 0 { span(r, 90.0, 170.0) } else { span(r, 25.0, 90.0) * 0.8f64.powf((gen - 1) as f64) };
        let left = js_round(base * (1.0 + 0.15 * (5 - gen) as f64) * 0.7) as i64;
        let tip = Tip {
            x,
            d,
            heading,
            arc,
            w,
            gen,
            left: extra.left.unwrap_or(left),
            strand: s,
            link: extra.link,
            goal: extra.goal,
            rise: extra.rise,
            toward: extra.toward,
            up: extra.up,
            deep: extra.deep,
            spore: extra.spore,
            onto: extra.onto,
            ..Default::default()
        };
        self.arena.push(tip);
        let id = self.arena.len() - 1;
        self.tips.push(id);
        Some(id)
    }
}

/// the net for a forest (hyphae.ts readHyphae)
pub fn read_hyphae(r: &mut Mulberry32, trees: &[Tree], roots: &[Root], soil: &mut Soil, x0: f64, x1: f64) -> Hyphae {
    let around = kinds(&[SoilKind::Stone, SoilKind::Treasure]);
    let mut net = Net::default();
    let top = |soil: &Soil, x: f64| soil.moss_depth(x) + UNDER_MOSS;
    // each root's path length per point, as a Float32Array keeps it
    let lens: Vec<Vec<f32>> = roots
        .iter()
        .map(|root| {
            let p = &root.pts;
            let n = p.len() / ROOT_STRIDE;
            let mut l = vec![0f32; n];
            l[0] = root.along0 as f32;
            for k in 1..n {
                let o = k * ROOT_STRIDE;
                l[k] = (l[k - 1] as f64 + (p[o] as f64 - p[o - ROOT_STRIDE] as f64).hypot(p[o + 1] as f64 - p[o + 1 - ROOT_STRIDE] as f64)) as f32;
            }
            l
        })
        .collect();
    let mut ends: Vec<Tip0> = vec![];
    let mut trunks: Vec<f64> = vec![];
    let mut sheathed: Vec<usize> = vec![];
    for n in 0..trees.len() {
        let mut own: Vec<usize> = (0..roots.len())
            .filter(|&i| {
                let root = &roots[i];
                if root.tree != n {
                    return false;
                }
                let p = &root.pts;
                let k = p.len() - ROOT_STRIDE;
                let l = &lens[i];
                let side = (p[k] as f64) < x0 + SIDE || (p[k] as f64) > x1 - SIDE;
                !side && (l[l.len() - 1] - l[0]) as f64 > BARE && (p[k + 1] as f64) < DEEP - 80.0 && (p[k + 1] as f64) > top(soil, p[k] as f64)
            })
            .collect();
        own.sort_by(|&a, &b| lens[b][lens[b].len() - 1].partial_cmp(&lens[a][lens[a].len() - 1]).unwrap());
        for &i in own.iter().take(SHEATHED) {
            let p = &roots[i].pts;
            let l = &lens[i];
            let count = p.len() / ROOT_STRIDE;
            let tip_len = l[count - 1] as f64;
            let mut first = count - 1;
            while first > 0 && (l[first - 1] as f64) > tip_len - SHEATH {
                first -= 1;
            }
            if count - first < 3 {
                continue;
            }
            let mut threads: Vec<Vec<usize>> = vec![];
            for _ in 0..2 {
                if net.full() {
                    break;
                }
                let s = net.strand(LEAD_SHEATH, 1.0 / ALONG);
                let phase = span(r, 0.0, PI * 2.0);
                let wrap = span(r, 0.6, 1.4) * WRAP;
                let mut wound = 0.0;
                for k in first..count {
                    let o = k * ROOT_STRIDE;
                    let a = first.max(k.saturating_sub(1)) * ROOT_STRIDE;
                    let b = (count - 1).min(k + 1) * ROOT_STRIDE;
                    let f = |i: usize| p[i] as f64;
                    let tx = f(b) - f(a);
                    let td = f(b + 1) - f(a + 1);
                    let tl = { let h = tx.hypot(td); if h == 0.0 { 1.0 } else { h } };
                    if k > first {
                        wound += (l[k] as f64 - l[k - 1] as f64) / (wrap * (1.0 + 0.45 * (l[k] as f64 / 23.0 + phase).sin()));
                    }
                    let across = (f(o + 2) * 0.8 + 0.5) * (wound * PI * 2.0 + phase).sin();
                    let x = (f(o) - td / tl * across).clamp(x0, x1);
                    let d = (top(soil, x) - 10.0).max(DEEP.min(f(o + 1) + tx / tl * across));
                    net.push(s, x, d, l[k] as f64, 0.6 + 0.3 * (f(o + 2) / 3.0).min(1.0), 0.0, 0.0);
                }
                let own = net.lists[s].clone();
                sheathed.extend(&own);
                trunks.extend([n as f64, own[0] as f64, l[first] as f64 / ALONG]);
                threads.push(own);
            }
            if threads.len() == 2 {
                for k in 0..threads[0].len() {
                    net.join(threads[0][k], threads[1][k], 0.0);
                }
            }
            let k = (count - 1) * ROOT_STRIDE;
            let j = (count - 2) * ROOT_STRIDE;
            let f = |i: usize| p[i] as f64;
            ends.push(Tip0 {
                x: f(k),
                d: f(k + 1),
                heading: (-(f(k + 1) - f(j + 1))).atan2(f(k) - f(j)),
                arc: tip_len,
                tree: n,
                at: threads.iter().map(|t| *t.last().unwrap()).collect(),
            });
        }
    }
    for e in &ends {
        let heading = e.heading + span(r, -0.6, 0.6);
        let w = THICK * span(r, 0.8, 1.1);
        net.sprout(r, &e.at, e.x, e.d, heading, e.arc, w, 2, Extra::default(), 0.0);
    }
    // the links between neighbouring trees
    let mut by_x: Vec<usize> = (0..trees.len()).collect();
    by_x.sort_by(|&a, &b| trees[a].x.partial_cmp(&trees[b].x).unwrap());
    let mut links: Vec<(usize, usize)> = vec![];
    for i in 0..by_x.len().saturating_sub(1) {
        let (a, b) = (by_x[i], by_x[i + 1]);
        let mid = (trees[a].x + trees[b].x) / 2.0;
        let from = |tree: usize, side: f64| -> Option<usize> {
            let own: Vec<usize> = (0..ends.len()).filter(|&k| ends[k].tree == tree && ends[k].d < 520.0).collect();
            let near: Vec<usize> = own.iter().copied().filter(|&k| (ends[k].x - mid) * side > 60.0).collect();
            let pool = if near.is_empty() { own } else { near };
            let score = |k: usize| (ends[k].x - mid).abs() + ends[k].d * 0.3;
            pool.into_iter().min_by(|&p, &q| score(p).partial_cmp(&score(q)).unwrap())
        };
        let (Some(ea), Some(eb)) = (from(a, -1.0), from(b, 1.0)) else { continue };
        let feeds = trees[a].scale >= trees[b].scale;
        let link = Extra { link: 1.0, left: Some(GUIDED), ..Default::default() };
        let (ea, eb) = (&ends[ea], &ends[eb]);
        let ta = net.sprout(r, &ea.at, ea.x, ea.d, ea.heading, ea.arc, CORD, 0, link.clone(), 0.3);
        let tb = net.sprout(r, &eb.at, eb.x, eb.d, eb.heading, eb.arc, CORD, 0, link, 0.3);
        let (Some(ta), Some(tb)) = (ta, tb) else { continue };
        net.arena[ta].partner = Some(tb);
        net.arena[tb].partner = Some(ta);
        links.push(if feeds { (ta, tb) } else { (tb, ta) });
    }
    // strands rising to just under the moss
    let near_trunk = |x: f64| trees.iter().any(|t| (t.x - x).abs() <= RISE_TRUNK);
    let near_edge = |x: f64| x < x0 + RISE_EDGE || x > x1 - RISE_EDGE;
    let mut spots: Vec<usize> = (0..ends.len()).filter(|&k| ends[k].d < RISE_DEEP && !near_trunk(ends[k].x)).collect();
    let mut risen = 0;
    let mut k = 0;
    while k < 60 && !spots.is_empty() && risen < RISES {
        k += 1;
        let e = &ends[spots.remove((r.next() * spots.len() as f64).floor() as usize)];
        let gx = e.x + span(r, -50.0, 50.0);
        if near_edge(gx) || near_trunk(gx) || net.tips.iter().any(|&t| net.arena[t].goal.is_some_and(|g| (g.0 - gx).abs() < RISE_APART)) {
            continue;
        }
        risen += 1;
        let goal = Some((gx, top(soil, gx) - 3.0));
        net.sprout(r, &e.at, e.x, e.d, PI / 2.0, e.arc, THICK, 1, Extra { goal, left: Some(GUIDED), rise: true, ..Default::default() }, 0.0);
    }
    // the spores
    let mut landed: Vec<(usize, f64)> = vec![];
    let mut landings: Vec<f64> = vec![];
    let spores = (SPORES[0] + (r.next() * (SPORES[1] - SPORES[0] + 1.0)).floor()) as usize;
    let stretch = (x1 - x0 - 2.0 * SIDE) / spores as f64;
    let mut lands = SPORE_FIRST;
    for i in 0..spores {
        let (mut x, mut d, mut onto, mut miss) = (0.0, 0.0, -1i64, f64::INFINITY);
        for k in 0..SPORE_SPOTS {
            let sx = x0 + SIDE + stretch * (i as f64 + r.next());
            let sd = top(soil, sx);
            if k > 0 && (trees.iter().any(|t| (t.x - sx).abs() < SPORE_TRUNK) || !soil.free(sx, sd, KEEP, around)) {
                continue;
            }
            let (mut to, mut near) = (-1i64, f64::INFINITY);
            for &j in &sheathed {
                let dx = net.x[j] - sx;
                let dd = net.d[j] - sd;
                if dx * dx + dd * dd < near {
                    to = j as i64;
                    near = dx * dx + dd * dd;
                }
            }
            let off = (near.sqrt() - SPORE_DIG).abs();
            if k == 0 || off < miss {
                (x, d, onto, miss) = (sx, sd, to, off);
            }
        }
        let heading = -PI / 2.0 + span(r, -0.3, 0.3);
        let w = THICK * span(r, 0.8, 1.0);
        let extra = if onto < 0 {
            Extra { lead: Some(LEAD_SPORE), spore: true, ..Default::default() }
        } else {
            let o = onto as usize;
            Extra { goal: Some((net.x[o], net.d[o])), left: Some(GUIDED), lead: Some(LEAD_SPORE), spore: true, onto: Some(o), ..Default::default() }
        };
        if net.sprout(r, &[], x, d, heading, 0.0, w, 1, extra, 0.0).is_none() {
            break;
        }
        let spore = net.len() - 1;
        landed.push((spore, miss));
        landings.push(lands * PACE);
        let loose = js_round(span(r, SPORE_LOOSE[0], SPORE_LOOSE[1])) as usize;
        for k in 0..loose {
            let heading = -PI / 2.0 + if k % 2 == 1 { 1.0 } else { -1.0 } * span(r, 0.6, 1.2);
            let w = THICK * span(r, 0.6, 0.8);
            net.sprout(r, &[spore], x, d, heading, 0.0, w, 2, Extra { lead: Some(LEAD_SPORE), spore: true, ..Default::default() }, 0.0);
        }
        lands += span(r, SPORE_GAP[0], SPORE_GAP[1]);
    }
    landed.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap());
    let seeds: Vec<f64> = landed.iter().enumerate().flat_map(|(i, l)| [l.0 as f64, landings[i]]).collect();
    let divers = (DIVERS[0] + (r.next() * (DIVERS[1] - DIVERS[0] + 1.0)).floor()) as usize;
    let mut dived = 0;
    let mut rises: Vec<Rise> = vec![];
    let mut rises_at: Vec<usize> = vec![];
    let mut pinned: HashSet<usize> = HashSet::new();

    let mut grow = |net: &mut Net, soil: &mut Soil, r: &mut Mulberry32, rises: &mut Vec<Rise>, rises_at: &mut Vec<usize>, pinned: &mut HashSet<usize>| {
        while !net.tips.is_empty() && net.len() < HYPHAE_POINTS - 2 {
            let mut i = net.tips.len();
            while i > 0 {
                i -= 1;
                let id = net.tips[i];
                let mut p = net.arena[id].clone();
                if p.done {
                    net.tips.remove(i);
                    continue;
                }
                p.turn = (p.turn * 0.9 + (r.next() - 0.5) * 2.0 * WANDER).clamp(-TURN, TURN);
                let mut h = p.heading + p.turn;
                let goal = match p.partner {
                    Some(q) => Some((net.arena[q].x, net.arena[q].d)),
                    None => p.goal,
                };
                let shallow = top(soil, p.x);
                if let Some(g) = goal {
                    let want = (-(g.1 - p.d)).atan2(g.0 - p.x);
                    let near = if (g.0 - p.x).hypot(g.1 - p.d) < 80.0 { 0.6 } else { STEER };
                    h += (want - h).sin().atan2((want - h).cos()) * near;
                } else {
                    let mut dy = h.sin() * 0.96;
                    if p.d < shallow + 25.0 && !p.up {
                        dy -= 0.3 * (1.0 - (p.d - shallow) / 25.0);
                    }
                    if p.deep {
                        dy -= 0.15;
                    } else if p.d > DEEP - 200.0 {
                        dy += 0.25 * ((p.d - DEEP + 200.0) / 200.0);
                    }
                    let mut dx = h.cos();
                    if p.x < x0 + SIDE {
                        dx += SIDE_BEND * (1.0 - (p.x - x0) / SIDE);
                    } else if p.x > x1 - SIDE {
                        dx -= SIDE_BEND * (1.0 - (x1 - p.x) / SIDE);
                    }
                    h = dy.atan2(dx);
                }
                h = -soil.steer(p.x, p.d, -h, p.w / 2.0 + KEEP, around);
                let nx = p.x + h.cos() * STEP;
                let mut nd = p.d - h.sin() * STEP;
                if goal.is_some() {
                    nd = (top(soil, nx) - 10.0).max(DEEP.min(nd));
                }
                let stuck = nx < x0 || nx > x1 || !soil.free(nx, nd, p.w / 2.0, around);
                let ceiling = if p.up { shallow - UNDER_MOSS + 1.0 } else { shallow - 15.0 };
                let dead = p.left <= 0 || (goal.is_none() && (stuck || nd < ceiling || nd > if p.deep { HYPHAE_DEEPEST } else { DEEP }));
                if dead {
                    net.arena[id] = p;
                    net.tips.remove(i);
                    continue;
                }
                if goal.is_some() && stuck {
                    p.left -= 1;
                    p.heading += if r.next() < 0.5 { -1.0 } else { 1.0 } * 0.5;
                    net.arena[id] = p;
                    continue;
                }
                p.arc += STEP;
                p.x = nx;
                p.d = nd;
                p.heading = h;
                p.left -= 1;
                p.since += 1;
                if let Some(q) = p.partner {
                    let (qx, qd, qs) = (net.arena[q].x, net.arena[q].d, net.arena[q].strand);
                    if (qx - nx).hypot(qd - nd) < STEP * 2.5 {
                        let met = *net.lists[qs].last().unwrap();
                        pinned.insert(met);
                        net.push(p.strand, qx, qd, p.arc, p.w, 1.0, 0.0);
                        let at = net.len() - 1;
                        net.join(at, met, 0.0);
                        p.done = true;
                        net.arena[q].done = true;
                        net.arena[id] = p;
                        continue;
                    }
                }
                if let Some((gx, gd)) = p.goal {
                    if (gx - nx).hypot(gd - nd) < STEP * 2.0 {
                        net.push(p.strand, gx, gd, p.arc, if p.rise { RISE_CORD } else { p.w }, 0.0, 0.0);
                        p.done = true;
                        let at = net.len() - 1;
                        if let Some(o) = p.onto {
                            net.join(at, o, 0.0);
                            pinned.insert(o);
                        }
                        let (strand, rise) = (p.strand, p.rise);
                        net.arena[id] = p;
                        if !rise {
                            continue;
                        }
                        rises.push(Rise { x: gx, birth: 0.0 });
                        rises_at.push(at);
                        let toward = rises.len() as f64;
                        let cord = net.lists[strand].clone();
                        for &j in &cord {
                            net.r[j] = toward;
                        }
                        pinned.insert(at);
                        let from: Vec<usize> = cord.iter().copied().filter(|&j| net.d[j] < gd + KNOT_FROM).collect();
                        let n = js_round(span(r, KNOT[0], KNOT[1])) as usize;
                        for k in 0..n {
                            let j = from[from.len() - 1 - (r.next().powf(2.0) * from.len() as f64).floor() as usize];
                            pinned.insert(j);
                            let side = if k % 2 == 1 { 1.0 } else { -1.0 };
                            let heading = PI / 2.0 + side * span(r, 0.1, 0.6);
                            let w = THICK * span(r, 0.35, 0.6);
                            let left = js_round(span(r, KNOT_STEPS[0], KNOT_STEPS[1])) as i64;
                            let wait = span(r, 0.1, 0.9);
                            let (xj, dj, aj) = (net.x[j], net.d[j], net.a[j]);
                            net.sprout(r, &[j], xj, dj, heading, aj, w, 6, Extra { left: Some(left), toward, up: true, ..Default::default() }, wait);
                        }
                        continue;
                    }
                }
                let mut w = p.w * if goal.is_none() && p.left < 12 { 0.55 + 0.45 * (p.left as f64 / 12.0) } else { 1.0 };
                if p.rise {
                    if let Some((gx, gd)) = p.goal {
                        w += (RISE_CORD - w) * (1.0 - (gx - nx).hypot(gd - nd) / RISE_SWELL).max(0.0);
                    }
                }
                let mut fuse: Option<usize> = None;
                if goal.is_none() && !p.deep && !p.up && p.since > 4 {
                    let cx = (nx / CELL).floor() as i64;
                    let cd = (nd / CELL).floor() as i64;
                    'cells: for a in -1..=1 {
                        for b in -1..=1 {
                            let Some(cell) = net.grid.get(&((cx + a) * 4096 + cd + b)) else { continue };
                            for &j in cell {
                                let dx = net.x[j] - nx;
                                let dd = net.d[j] - nd;
                                if dx * dx + dd * dd > FUSE * FUSE * (1.0 + 1e-9) || net.owner[j] == p.strand || dx.hypot(dd) >= FUSE {
                                    continue;
                                }
                                fuse = Some(j);
                                break 'cells;
                            }
                        }
                    }
                }
                if let Some(f) = fuse {
                    pinned.insert(f);
                    let (fx, fd) = (net.x[f], net.d[f]);
                    net.push(p.strand, fx, fd, p.arc, w, 0.0, p.toward);
                    let at = net.len() - 1;
                    net.join(at, f, 0.0);
                    net.arena[id] = p;
                    net.tips.remove(i);
                    continue;
                }
                net.push(p.strand, nx, nd, p.arc, w, p.link, p.toward);
                let at = net.len() - 1;
                let fork = FORK * if goal.is_some() { 0.4 } else if p.deep { 0.06 } else { 1.0 };
                if p.gen < 7 && p.since > 4 && r.next() < fork {
                    p.since = 0;
                    pinned.insert(at);
                    let side = if r.next() < 0.5 { -1.0 } else { 1.0 };
                    if goal.is_none() && !p.deep && p.link == 0.0 && dived < divers && p.d > DIVE_FROM && r.next() < DIVE {
                        dived += 1;
                        let steps = js_round(span(r, DIVE_STEPS[0], DIVE_STEPS[1])) as i64;
                        let heading = -PI / 2.0 + span(r, -0.4, 0.4);
                        let (arc, w, gen) = (p.arc, p.w.max(0.9), (p.gen + 1).min(5));
                        net.arena[id] = p;
                        net.sprout(r, &[at], nx, nd, heading, arc, w, gen, Extra { deep: true, left: Some(steps), ..Default::default() }, 0.0);
                    } else {
                        let heading = h + side * span(r, 0.4, 1.1);
                        let w = (if p.link != 0.0 { THICK } else { p.w } * THIN).max(0.55);
                        let extra = Extra { deep: p.deep, spore: p.spore, toward: p.toward, up: p.up, ..Default::default() };
                        let (arc, gen) = (p.arc, p.gen + 1);
                        net.arena[id] = p;
                        net.sprout(r, &[at], nx, nd, heading, arc, w, gen, extra, 0.0);
                    }
                    continue;
                }
                net.arena[id] = p;
            }
        }
    };
    grow(&mut net, soil, r, &mut rises, &mut rises_at, &mut pinned);

    // every piece of the net in sight hangs together with what the spores started
    let spore_at: Vec<usize> = landed.iter().map(|l| l.0).collect();
    for _ in 0..JOIN_ROUNDS {
        if net.full() {
            break;
        }
        let joinable = |net: &Net, j: usize| net.r[j] == 0.0 && net.d[j] <= DEEP && net.d[j] >= top(soil, net.x[j]) - 10.0;
        let piece = pieces_of(net.len(), &net.lists, &net.edges);
        let started: HashSet<usize> = spore_at.iter().map(|&j| piece[j]).collect();
        let cell_of = |net: &Net, j: usize| (net.x[j] / JOIN_CELL).floor() as i64 * 4096 + (net.d[j] / JOIN_CELL).floor() as i64;
        // insertion-ordered maps, as JS's Map: a Vec of keys beside each
        let mut loose: Vec<(usize, Vec<(i64, Vec<usize>)>)> = vec![];
        for j in 0..net.len() {
            if started.contains(&piece[j]) || !joinable(&net, j) {
                continue;
            }
            let pc = piece[j];
            let own = match loose.iter().position(|(p, _)| *p == pc) {
                Some(k) => &mut loose[k].1,
                None => {
                    loose.push((pc, vec![]));
                    &mut loose.last_mut().unwrap().1
                }
            };
            let c = cell_of(&net, j);
            match own.iter().position(|(k, _)| *k == c) {
                Some(k) => own[k].1.push(j),
                None => own.push((c, vec![j])),
            }
        }
        if loose.is_empty() {
            break;
        }
        let mut cells: HashMap<i64, Vec<usize>> = HashMap::new();
        for j in 0..net.len() {
            if joinable(&net, j) {
                cells.entry(cell_of(&net, j)).or_default().push(j);
            }
        }
        let mut planned: HashSet<usize> = HashSet::new();
        for (at, own) in &loose {
            if planned.contains(at) {
                continue;
            }
            let (mut from, mut to, mut best) = (-1i64, -1i64, JOIN_REACH * JOIN_REACH);
            for (_, mine) in own {
                let (ci, cd) = ((net.x[mine[0]] / JOIN_CELL).floor() as i64, (net.d[mine[0]] / JOIN_CELL).floor() as i64);
                let mut ring: i64 = 0;
                while ((ring - 1) as f64) * JOIN_CELL < best.sqrt() {
                    for i in -ring..=ring {
                        let mut k = -ring;
                        while k <= ring {
                            if let Some(cell) = cells.get(&((ci + i) * 4096 + cd + k)) {
                                for &b in cell {
                                    if piece[b] == *at {
                                        continue;
                                    }
                                    for &j in mine {
                                        let dx = net.x[b] - net.x[j];
                                        let dd = net.d[b] - net.d[j];
                                        if dx * dx + dd * dd < best {
                                            (from, to, best) = (j as i64, b as i64, dx * dx + dd * dd);
                                        }
                                    }
                                }
                            }
                            k += if i.abs() == ring { 1 } else { 2 * ring };
                        }
                    }
                    ring += 1;
                }
            }
            if from < 0 {
                continue;
            }
            let (from, to) = (from as usize, to as usize);
            let heading = (-(net.d[to] - net.d[from])).atan2(net.x[to] - net.x[from]);
            let (xf, df, af, gx, gd) = (net.x[from], net.d[from], net.a[from], net.x[to], net.d[to]);
            let tip = net.sprout(r, &[from], xf, df, heading, af, THICK * THIN, 3, Extra { goal: Some((gx, gd)), left: Some(GUIDED), onto: Some(to), ..Default::default() }, 0.0);
            if tip.is_none() {
                break;
            }
            pinned.insert(from);
            planned.insert(*at);
            planned.insert(piece[to]);
        }
        grow(&mut net, soil, r, &mut rises, &mut rises_at, &mut pinned);
    }
    // a link's arc runs from the feeding tree to the fed one
    for &(feed, fed) in &links {
        let a = net.lists[net.arena[feed].strand].clone();
        let b = net.lists[net.arena[fed].strand].clone();
        let meet = net.a[*a.last().unwrap()];
        let back = net.a[*b.last().unwrap()];
        for &j in &b {
            net.a[j] = meet + back - net.a[j];
        }
        if !net.arena[feed].done {
            for &j in a.iter().chain(&b) {
                net.l[j] = 0.0;
            }
        }
    }
    // when each point grows
    let n = net.len();
    for s in 0..net.lists.len() {
        let l = net.lists[s].clone();
        for k in 1..l.len() {
            let c = (net.x[l[k]] - net.x[l[k - 1]]).hypot(net.d[l[k]] - net.d[l[k - 1]]) * net.paces[s];
            net.join(l[k - 1], l[k], c);
        }
    }
    for t in trunks.chunks(3) {
        net.join(n + t[0] as usize, t[1] as usize, t[2]);
    }
    for i in 0..by_x.len().saturating_sub(1) {
        net.join(n + by_x[i], n + by_x[i + 1], (trees[by_x[i + 1]].x - trees[by_x[i]].x) / CREEP);
    }
    let spread = Spreading::new(n + trees.len(), &net.edges);
    let born = spread.run(&seeds);
    let rooted = spread.run(&sheathed.iter().flat_map(|&j| [j as f64, born[j]]).collect::<Vec<_>>());
    for (i, &j) in rises_at.iter().enumerate() {
        rises[i].birth = rooted[j];
    }
    if rises.len() < 8 {
        let up: Vec<usize> = (0..net.len()).filter(|&j| net.d[j] < top(soil, net.x[j]) + 4.0 && !near_trunk(net.x[j]) && !near_edge(net.x[j])).collect();
        let mut k = 0;
        while k < 100 && !up.is_empty() && rises.len() < RISES {
            k += 1;
            let j = up[(r.next() * up.len() as f64).floor() as usize];
            if rises.iter().any(|f| (f.x - net.x[j]).abs() < RISE_APART) {
                continue;
            }
            rises.push(Rise { x: net.x[j], birth: rooted[j] });
            let toward = rises.len() as f64;
            for &i in &net.lists[net.owner[j]].clone() {
                if net.a[i] <= net.a[j] && net.a[i] > net.a[j] - RISE_SWELL {
                    net.r[i] = toward;
                }
            }
        }
    }
    // strand after strand, sharp corners cut while the buffer has room; each claims its room in the soil
    let keep: Vec<(usize, f64)> = (0..net.lists.len()).filter(|&s| net.lists[s].len() > 1).map(|s| (s, net.leads[s])).collect();
    let mut rest: usize = keep.iter().map(|&(s, _)| net.lists[s].len()).sum();
    let mut count = 0;
    let rows: Vec<Vec<f64>> = keep
        .iter()
        .map(|&(s, _)| {
            let l = &net.lists[s];
            let mut raw = vec![0.0; l.len() * ROW];
            for (k, &j) in l.iter().enumerate() {
                let q = k * ROW;
                raw[q..q + ROW].copy_from_slice(&[net.x[j], net.d[j], born[j], net.a[j], net.w[j], net.l[j], net.r[j], if pinned.contains(&j) { 1.0 } else { 0.0 }]);
            }
            rest -= l.len();
            let soft = soften(raw.clone());
            let take = if count + soft.len() / ROW + rest <= HYPHAE_POINTS { soft } else { raw };
            count += take.len() / ROW;
            take
        })
        .collect();
    let mut pts = vec![0f32; count * HYPHA_STRIDE];
    let mut births = vec![0f32; count];
    let mut strands = vec![];
    let mut o = 0;
    for (s, &(_, lead)) in keep.iter().enumerate() {
        let seed = (s as f64 * 0.618034) % 1.0;
        let strand = &rows[s];
        let n = strand.len() / ROW;
        let mut chain = vec![0f32; n * 3];
        strands.push((o, n));
        for k in 0..n {
            let q = k * ROW;
            let x = strand[q];
            let v = (o + k) * HYPHA_STRIDE;
            let vals = [x, strand[q + 1], strand[q + 4] / 2.0, strand[q + 2], strand[q + 3], seed, strand[q + 5], soil.moss_depth(x), lead, js_round(strand[q + 6])];
            for (i, val) in vals.into_iter().enumerate() {
                pts[v + i] = val as f32;
            }
            chain[k * 3] = x as f32;
            chain[k * 3 + 1] = strand[q + 1] as f32;
            chain[k * 3 + 2] = (strand[q + 4] / 2.0) as f32;
            births[o + k] = strand[q + 2] as f32;
        }
        soil.claim(SoilKind::Hypha, "hyphae", Shape::Capsules { pts: chain });
        o += n;
    }
    births.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let grown = births.last().map_or(0.0, |&b| b as f64);
    Hyphae { pts, strands, grown, births, rises }
}

/// which piece each of `count` points belongs to: joined along each strand and by the edges (union-find, its path
/// halving as the TS writes it, so the pieces' names are the TS's)
fn pieces_of(count: usize, lists: &[Vec<usize>], edges: &[f64]) -> Vec<usize> {
    let mut up: Vec<usize> = (0..count).collect();
    fn find(up: &mut [usize], mut i: usize) -> usize {
        while up[i] != i {
            up[i] = up[up[i]];
            i = up[i];
        }
        i
    }
    let unite = |up: &mut Vec<usize>, a: usize, b: usize| {
        let fa = find(up, a);
        let fb = find(up, b);
        up[fa] = fb;
    };
    for l in lists {
        for k in 1..l.len() {
            unite(&mut up, l[k - 1], l[k]);
        }
    }
    for e in edges.chunks(3) {
        unite(&mut up, e[0] as usize, e[1] as usize);
    }
    for i in 0..count {
        up[i] = find(&mut up, i);
    }
    up
}

/// the fungus spreading over the nodes along the edges (hyphae.ts spreading): laid out once, run per set of seeds
struct Spreading {
    count: usize,
    start: Vec<usize>,
    to: Vec<usize>,
    cost: Vec<f64>,
    longest: f64,
}

impl Spreading {
    fn new(count: usize, edges: &[f64]) -> Spreading {
        let mut start = vec![0usize; count + 1];
        for e in edges.chunks(3) {
            start[e[0] as usize + 1] += 1;
            start[e[1] as usize + 1] += 1;
        }
        for i in 0..count {
            start[i + 1] += start[i];
        }
        let mut to = vec![0usize; start[count]];
        let mut cost = vec![0.0; start[count]];
        let mut fill: Vec<usize> = start[..count].to_vec();
        for e in edges.chunks(3) {
            let (a, b) = (e[0] as usize, e[1] as usize);
            to[fill[a]] = b;
            cost[fill[a]] = e[2];
            fill[a] += 1;
            to[fill[b]] = a;
            cost[fill[b]] = e[2];
            fill[b] += 1;
        }
        let longest = cost.iter().fold(0.0f64, |m, &c| m.max(c));
        Spreading { count, start, to, cost, longest }
    }

    /// the second the spread from `seeds` (node, second, …) reaches each node; one nothing reaches gets the last
    fn run(&self, seeds: &[f64]) -> Vec<f64> {
        let mut t = vec![f64::INFINITY; self.count];
        let (mut first, mut latest) = (f64::INFINITY, 0.0f64);
        for s in seeds.chunks(2) {
            first = first.min(s[1]);
            latest = latest.max(s[1]);
        }
        let ring = ((self.longest + latest - first.min(latest)) / SLOT).ceil() as usize + 2;
        let mut head = vec![-1i64; ring];
        let (mut node, mut when, mut next): (Vec<usize>, Vec<f64>, Vec<i64>) = (vec![], vec![], vec![]);
        let mut pending = 0usize;
        let mut put = |head: &mut Vec<i64>, s: f64, v: usize, pending: &mut usize| {
            let b = (s / SLOT).floor() as usize % ring;
            node.push(v);
            when.push(s);
            next.push(head[b]);
            head[b] = node.len() as i64 - 1;
            *pending += 1;
        };
        for s in seeds.chunks(2) {
            let v = s[0] as usize;
            if s[1] < t[v] {
                t[v] = s[1];
                put(&mut head, s[1], v, &mut pending);
            }
        }
        // (the closure holds the queue: read it back through a second borrow below)
        drop(put);
        let mut at = if first.is_finite() { (first / SLOT).floor() as usize } else { 0 };
        while pending > 0 {
            let b = at % ring;
            while head[b] >= 0 {
                let e = head[b] as usize;
                head[b] = next[e];
                pending -= 1;
                let v = node[e];
                let s = when[e];
                if s > t[v] {
                    continue;
                }
                for k in self.start[v]..self.start[v + 1] {
                    let u = self.to[k];
                    let su = s + self.cost[k];
                    if su < t[u] {
                        t[u] = su;
                        let bb = (su / SLOT).floor() as usize % ring;
                        node.push(u);
                        when.push(su);
                        next.push(head[bb]);
                        head[bb] = node.len() as i64 - 1;
                        pending += 1;
                    }
                }
            }
            at += 1;
        }
        let last = t.iter().copied().filter(|s| s.is_finite()).fold(0.0f64, f64::max);
        for v in &mut t {
            if v.is_infinite() {
                *v = last;
            }
        }
        t
    }
}

/// a strand's rows with its sharp corners cut (Chaikin's, only where sharp, pinned points kept), up to SOFTEN times
fn soften(mut rows: Vec<f64>) -> Vec<f64> {
    for _ in 0..SOFTEN {
        let n = rows.len() / ROW;
        let mut out: Vec<f64> = Vec::with_capacity((2 * n).max(2) * ROW);
        out.extend_from_slice(&rows[..ROW]);
        let mut cut = false;
        for k in 1..n.saturating_sub(1) {
            let (a, p, b) = ((k - 1) * ROW, k * ROW, (k + 1) * ROW);
            let (ux, ud) = (rows[p] - rows[a], rows[p + 1] - rows[a + 1]);
            let (vx, vd) = (rows[b] - rows[p], rows[b + 1] - rows[p + 1]);
            let (lu, lv) = (ux.hypot(ud), vx.hypot(vd));
            if rows[p + ROW - 1] != 0.0 || lu < 1e-6 || lv < 1e-6 || (ux * vx + ud * vd) / (lu * lv) > SHARP {
                out.extend_from_slice(&rows[p..p + ROW]);
                continue;
            }
            for q in [a, b] {
                for i in 0..ROW - 1 {
                    out.push(rows[p + i] + (rows[q + i] - rows[p + i]) * 0.25);
                }
                out.push(0.0);
            }
            cut = true;
        }
        out.extend_from_slice(&rows[(n - 1) * ROW..n * ROW]);
        if !cut {
            break;
        }
        rows = out;
    }
    rows
}

/// how much of the net has grown by `age` seconds of its slice, 0 … 1
pub fn coverage(h: &Hyphae, age: f64) -> f64 {
    let b = &h.births;
    if b.is_empty() {
        return 1.0;
    }
    let lo = b.partition_point(|&v| v as f64 <= age);
    lo as f64 / b.len() as f64
}
