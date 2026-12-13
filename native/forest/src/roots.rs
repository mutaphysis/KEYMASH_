//! roots.ts: the trees' roots, grown from each trunk's foot down into the soil: a few thick main roots, wandering,
//! tapering and forking, sliding along the stones and treasure in their way (Soil::steer), keeping under the moss.
//! Points are floor-relative (x, depth below the floor); each root claims its room in the soil.
use std::collections::VecDeque;
use std::f64::consts::PI;

use crate::ground::{TREE_SINK, WORLD};
use crate::rng::{span, Mulberry32};
use crate::space::{kinds, Shape, Soil, SoilKind};
use crate::trees::{Tree, TREE_SCALE};

/// one root: its tree; per point x, depth below the floor, radius, the moss's depth there; its path length at its
/// first point
#[derive(Clone, Debug)]
pub struct Root {
    pub tree: usize,
    pub pts: Vec<f32>,
    pub along0: f64,
}

pub const ROOT_STRIDE: usize = 4;
pub const ROOT_POINTS: usize = 12000;
pub const ROOT_LINES: usize = 2400;
const TREE_POINTS: i64 = (ROOT_POINTS / 8) as i64;
const START: f64 = 3.0;
const CLEAR: f64 = 25.0;
const DEEPEST: f64 = 1150.0;
const TIP: f64 = 0.9;

/// the turn from angle `from` to `to`, the short way round
pub fn turn(from: f64, to: f64) -> f64 {
    (to - from).sin().atan2((to - from).cos())
}

/// the roots of every tree, in the trees' order (roots.ts readRoots)
pub fn read_roots(r: &mut Mulberry32, trees: &[Tree], soil: &mut Soil) -> Vec<Root> {
    let around = kinds(&[SoilKind::Stone, SoilKind::Treasure]);
    let mut out: Vec<Root> = vec![];
    let mut pts: Vec<f64> = vec![];
    let mut total = 0;
    for (n, t) in trees.iter().enumerate() {
        let s = TREE_SCALE * t.scale;
        let mut budget = TREE_POINTS;
        // x, depth, angle, radius, path length, how fast it tapers, its course
        let mut queue: VecDeque<[f64; 7]> = VecDeque::new();
        let mains = 6 + (r.next() * 4.0).floor() as usize;
        for i in 0..mains {
            let o = (i as f64 / (mains - 1) as f64 * 2.0 - 1.0 + span(r, -0.12, 0.12)).clamp(-1.0, 1.0);
            let side = if o.abs() < 0.15 {
                if r.next() < 0.5 {
                    -1.0
                } else {
                    1.0
                }
            } else {
                o.signum()
            };
            let dip = 0.1 + (1.0 - o.abs()).powf(1.5) * span(r, 0.8, 1.25);
            let aim = if side > 0.0 { dip } else { PI - dip };
            let rad = (10.0 + 9.0 * (1.0 - o.abs()) + span(r, 0.0, 6.0)) * s;
            let d = TREE_SINK + START + span(r, 0.0, 12.0);
            let decay = span(r, 420.0, 600.0) * s;
            queue.push_back([t.x + o * 85.0 * s, d, aim + side * 0.7, rad, 0.0, decay, aim]);
        }
        while budget > 0 && total < ROOT_POINTS && out.len() < ROOT_LINES {
            let Some(next) = queue.pop_front() else { break };
            let decay = next[5];
            let [mut x, mut d, mut a, mut rad, mut len, _, mut aim] = next;
            let along0 = len;
            pts.clear();
            let mut moss = soil.moss_depth(x);
            pts.extend([x, d, rad, moss]);
            let mut bend = 0.0;
            while rad > TIP && {
                let go = budget > 0;
                budget -= 1;
                go
            } {
                let step = (rad * 0.7).clamp(3.0, 9.0);
                bend = bend * 0.8 + (r.next() - 0.5) * 0.11;
                aim += bend * 0.5;
                aim += turn(aim, PI / 2.0) * 0.002 * (1.0 + 12.0 / rad);
                if d - rad < moss + CLEAR && aim.sin() < 0.15 {
                    aim += turn(aim, PI / 2.0) * 0.06;
                }
                a += turn(a, aim) * 0.07 + bend * 0.5;
                a = soil.steer(x, d, a, rad, around);
                x += a.cos() * step;
                d += a.sin() * step;
                len += step;
                rad = rad * (-step / decay).exp() - step * 0.006;
                if d > DEEPEST || x < WORLD.x0 || x > WORLD.x1 {
                    break;
                }
                moss = soil.moss_depth(x);
                pts.extend([x, d, rad.max(0.0) * (1.0 + 0.8 * (-len / 45.0).exp()), moss]);
                if rad > 2.2 && r.next() < step / 75.0 {
                    let share = span(r, 0.4, 0.72);
                    let off = a + span(r, 0.35, 0.95) * if r.next() < 0.5 { -1.0 } else { 1.0 };
                    let dk = decay * span(r, 0.45, 0.8);
                    queue.push_back([x, d, off, rad * share, len, dk, off]);
                    rad *= 0.88;
                } else if rad < 5.0 && r.next() < step / 45.0 {
                    let off = a + span(r, 0.6, 1.3) * if r.next() < 0.5 { -1.0 } else { 1.0 };
                    let dk = span(r, 20.0, 45.0);
                    queue.push_back([x, d, off, rad.min(1.6), len, dk, off]);
                }
            }
            let count = (pts.len() / ROOT_STRIDE).min(ROOT_POINTS - total);
            if count < 2 {
                continue;
            }
            let own: Vec<f32> = pts[..count * ROOT_STRIDE].iter().map(|&v| v as f32).collect();
            let caps: Vec<f32> = own.chunks(ROOT_STRIDE).flat_map(|p| [p[0], p[1], p[2]]).collect();
            total += count;
            out.push(Root { tree: n, pts: own, along0 });
            soil.claim(SoilKind::Root, "roots", Shape::Capsules { pts: caps });
        }
    }
    out
}
