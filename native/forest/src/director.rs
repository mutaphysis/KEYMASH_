//! director.ts: the forest moves on. The director watches the slice shown grow, and once its mycelium has filled the
//! soil and stood a while, flies on to the next slice of the text's forest; an edited text goes the same way, to its
//! own forest. What it flies to stood there all along: the front far row is the next forest, and the next slice
//! stands on it. The journey: the camera rises out of the soil and turns to the widest gap between the trunks, flies
//! one row forward through it (the forest grows past and is left behind, every far row comes a row closer), the
//! front row arrives where the next forest stands, and that forest fades in over it; the camera comes down into its
//! soil and only then does its mycelium start to grow.
//!
//!   growing    the slice shown grows, the camera following its story on a spring until a hand moves it. At
//!              PREFETCH of its net the next slice is read (on a thread), standing on the front row; once the net is
//!              whole and its mushrooms have come up, FULL_DWELL more, and shown STAY at least, it moves on. An edit,
//!              once the typing has paused for EDIT_SETTLE: its forest is read, the front row sinks into the mist,
//!              comes back as that forest and clears, and it moves on
//!   rising     the camera rises by LIFT of the view, turns to the gap and zooms to JOURNEY_ZOOM
//!   flying     one row forward: the forest's view grows about the camera, fading out; the far woods come closer. At
//!              HANDOVER the next slice is the one shown, fading in over the row that has come to stand there; the
//!              year moves on by JOURNEY_SEASON (an edit's journey travels the climate to where its text starts)
//!   landing    the camera comes down to the next forest's floor; the row it came as sinks into the mist and goes
//!
//! With reduced motion nothing moves: the next forest fades in over the old one.
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use std::sync::Arc;

use crate::climate::{Climate, JOURNEY_SEASON};
use crate::ease::{ramp, smooth, smoothstep};
use crate::far::{FAR_BACK, FAR_FRONT, FAR_STEP};
use crate::ground::WORLD;
use crate::render::{Renderer, SliceId};
use crate::story::Shot;
use crate::world::{read_world_with, Stand, World, WorldOptions};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Growing,
    Rising,
    Flying,
    Landing,
}

pub const STAY: f64 = 30.0;
pub const FULL_DWELL: f64 = 8.0;
pub const PREFETCH: f64 = 0.6;
pub const EDIT_MIST: f64 = 0.8;

/// a journey's seconds (director.ts Tempo): rise (at the least), fly, land; the next forest's fade over the row it
/// was, the row going after; where in the flight the forest left behind fades out, in rows
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tempo {
    pub rise: f64,
    pub fly: f64,
    pub land: f64,
    pub hand_fade: f64,
    pub row_go: f64,
    pub pass: [f64; 2],
}

pub const JOURNEY: Tempo = Tempo { rise: 2.0, fly: 5.5, land: 2.2, hand_fade: 2.2, row_go: 0.4, pass: [0.5, 0.8] };
pub const EDIT_JOURNEY: Tempo = Tempo { rise: 1.2, fly: 4.0, land: 1.4, hand_fade: 1.4, row_go: 0.4, pass: [0.35, 0.65] };
pub const EDIT_SETTLE: f64 = 0.5;
pub const LIFT: f64 = 0.52;
pub const JOURNEY_ZOOM: f64 = 1.0;
pub const RISE_LIFT: [f64; 2] = [0.0, 1.0];
pub const RISE_TURN: [f64; 2] = [0.0, 1.0];
pub const RISE_ZOOM: [f64; 2] = [0.0, 1.0];
pub const HANDOVER: f64 = 0.85;
pub const RISE_MAX: f64 = 1.0;
pub const CAM_SPRING: f64 = 2.0;
pub const PAN_REACH: f64 = 1.25;
pub const PAN_OUT: f64 = 0.5;
const PAN_HOLD: f64 = 3.0;
const ZOOM_SPRING: f64 = 3.0;
pub const PAN_MAX: f64 = 0.6;
pub const ZOOM_MAX: f64 = 0.6;

/// a slice asked for: which, on what, and once read its world (or that it failed)
struct Next {
    src: String,
    slice: u32,
    stand: Option<Stand>,
    rx: Option<Receiver<World>>,
    ground: Option<Arc<World>>,
    failed: bool,
}

impl Next {
    /// the world, if the thread reading it is done (`wait`: once it is)
    fn poll(&mut self, wait: bool) {
        let Some(rx) = &self.rx else { return };
        let got = if wait { rx.recv().map_err(|_| TryRecvError::Disconnected) } else { rx.try_recv() };
        match got {
            Ok(w) => {
                self.ground = Some(Arc::new(w));
                self.rx = None;
            }
            Err(TryRecvError::Empty) => {}
            Err(TryRecvError::Disconnected) => {
                self.failed = true;
                self.rx = None;
            }
        }
    }
}

type NextRef = Rc<RefCell<Next>>;

/// what the director moves the forest with: the renderer and the GPU it draws on
pub struct Stage<'a> {
    pub r: &'a mut Renderer,
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
}

pub struct Director {
    pub phase: Phase,
    /// the text shown and which slice of its forest
    pub src: String,
    pub slice: u32,
    t: f64,
    full: f64,
    time: f64,
    wanted: Option<String>,
    edited: f64,
    asked: bool,
    next: Option<NextRef>,
    front: Option<NextRef>,
    mist: f64,
    tempo: Tempo,
    leaving: Option<SliceId>,
    coming: Option<SliceId>,
    from: [f64; 3],
    gap: f64,
    rise: f64,
    set: [f64; 3],
    handed: f64,
    seasons: f64,
    passed: f64,
    toward: Option<Climate>,
    held_in: Option<SliceId>,
    aim: Option<[f64; 3]>,
    aim_vel: [f64; 3],
    vel: [f64; 3],
    told: Option<&'static str>,
    gentle: bool,
}

impl Director {
    pub fn new(src: &str, gentle: bool) -> Director {
        Director {
            phase: Phase::Growing,
            src: src.into(),
            slice: 0,
            t: 0.0,
            full: 0.0,
            time: 0.0,
            wanted: None,
            edited: f64::NEG_INFINITY,
            asked: false,
            next: None,
            front: None,
            mist: 0.0,
            tempo: JOURNEY,
            leaving: None,
            coming: None,
            from: [0.0, 0.0, 1.0],
            gap: 0.0,
            rise: 0.0,
            set: [0.0; 3],
            handed: 0.0,
            seasons: 0.0,
            passed: 0.0,
            toward: None,
            held_in: None,
            aim: None,
            aim_vel: [0.0; 3],
            vel: [0.0; 3],
            told: None,
            gentle,
        }
    }

    /// the text was edited: its forest comes next (the newest text wins); back to the text shown, none
    pub fn edit(&mut self, src: &str) {
        if src == self.wanted.as_deref().unwrap_or(&self.src) {
            return;
        }
        self.wanted = if src == self.src { None } else { Some(src.into()) };
        self.edited = self.time;
    }

    /// on to the next slice now, as if the net had filled it; on a journey, nothing
    pub fn move_on(&mut self) {
        if self.phase == Phase::Growing {
            self.asked = true;
        }
    }

    /// seconds until the journey lands (the sound's next piece starts then); none on, 0
    pub fn lands_in(&self) -> f64 {
        let left = |sec: f64| (sec - self.t).max(0.0);
        match self.phase {
            Phase::Rising => left(self.rise) + self.tempo.fly,
            Phase::Flying => left(self.tempo.fly),
            _ => 0.0,
        }
    }

    pub fn travelling(&self) -> bool {
        self.phase != Phase::Growing
    }

    /// a hand moved the camera: it is the hand's until the next slice
    pub fn hand(&mut self, r: &Renderer) {
        if self.phase == Phase::Growing {
            self.held_in = r.current;
        }
    }

    /// what the camera does now: the story's shot, the hand's, or the journey's phase
    pub fn shot(&self, r: &Renderer) -> String {
        match self.phase {
            Phase::Growing if self.held_in.is_some() && self.held_in == r.current => "hand".into(),
            Phase::Growing => self.told.unwrap_or("still").into(),
            p => format!("{p:?}").to_lowercase(),
        }
    }

    /// how far the view's middle may go at zoom z, x then y, lo and hi (the world's middle where the view is wider)
    pub fn bounds(r: &Renderer, z: f64) -> [f64; 4] {
        let hh = r.view_h() * r.zoom / z / 2.0;
        let hw = hh * r.aspect();
        let span = |lo: f64, hi: f64, h: f64| if hi - lo <= 2.0 * h { [(lo + hi) / 2.0; 2] } else { [lo + h, hi - h] };
        let [x0, x1] = span(WORLD.x0, WORLD.x1, hw);
        let [y0, y1] = span(WORLD.bottom, WORLD.top, hh);
        [x0, x1, y0, y1]
    }

    /// the least zoom at which a view centred on x, y stays in the world
    fn fits(r: &Renderer, x: f64, y: f64) -> f64 {
        let vh = r.view_h() * r.zoom;
        let room = |lo: f64, hi: f64, v: f64| ((hi - lo) / 2.0 - (v - (lo + hi) / 2.0).abs()).max(1e-3);
        ((vh * r.aspect()) / 2.0 / room(WORLD.x0, WORLD.x1, x)).max(vh / 2.0 / room(WORLD.bottom, WORLD.top, y))
    }

    /// the camera follows the slice's story on two springs, until a hand moves it; with reduced motion it stays
    fn tell(&mut self, r: &mut Renderer, dt: f64) {
        self.told = None;
        let cur = r.current;
        if self.gentle || cur.is_none() || cur == self.held_in || dt <= 0.0 {
            self.aim = None;
            self.vel = [0.0; 3];
            return;
        }
        let s: Shot = {
            let sl = r.current_mut().unwrap();
            let age = sl.age;
            sl.story.at(age)
        };
        self.told = Some(s.name);
        let vh = r.view_h() * r.zoom;
        let y = s.y + s.lift * (vh / s.zoom);
        let mut now = [r.cam[0], r.cam[1], r.zoom.ln()];
        let short = vh * r.aspect().min(1.0);
        let short_now = short / r.zoom;
        let [x0, x1, y0, y1] = Self::bounds(r, r.zoom);
        let tx = s.x.clamp(x0, x1.max(x0));
        let ty = y.clamp(y0, y1.max(y0));
        let far = (tx - now[0]).hypot(ty - now[1]).max(1.0) / short;
        let zoom = s.zoom.min(PAN_OUT.max(PAN_REACH / far)).max(Self::fits(r, now[0], now[1]));
        let to = [tx, ty, zoom.ln()];
        let pan = CAM_SPRING / (1.0 + PAN_HOLD * (now[2] - to[2]).max(0.0));
        let aim = self.aim.get_or_insert_with(|| {
            self.aim_vel = [0.0; 3];
            self.vel = [0.0; 3];
            now
        });
        let av = &mut self.aim_vel;
        for i in 0..3 {
            let w = if i < 2 { pan } else { ZOOM_SPRING };
            av[i] += (w * w * (to[i] - aim[i]) - 2.0 * w * av[i]) * dt;
        }
        let speed = av[0].hypot(av[1]) / (PAN_MAX * short_now);
        if speed > 1.0 {
            av[0] /= speed;
            av[1] /= speed;
        }
        av[2] = av[2].clamp(-ZOOM_MAX, ZOOM_MAX);
        for i in 0..3 {
            let w = if i < 2 { pan } else { ZOOM_SPRING };
            aim[i] += av[i] * dt;
            self.vel[i] += (w * w * (aim[i] - now[i]) - 2.0 * w * self.vel[i]) * dt;
            now[i] += self.vel[i] * dt;
        }
        // inside the world at its new zoom: an axis held there stops (its springs too)
        let b = Self::bounds(r, now[2].exp());
        for i in 0..2 {
            let v = now[i].clamp(b[2 * i], b[2 * i + 1].max(b[2 * i]));
            if v == now[i] {
                continue;
            }
            now[i] = v;
            aim[i] = aim[i].clamp(b[2 * i], b[2 * i + 1].max(b[2 * i]));
            self.vel[i] = 0.0;
            av[i] = 0.0;
        }
        r.cam = [now[0], now[1]];
        r.zoom = now[2].exp();
    }

    pub fn frame(&mut self, st: &mut Stage, dt: f64) {
        self.time += dt;
        self.t += dt;
        match self.phase {
            Phase::Growing => {
                self.tell(st.r, dt);
                self.grow(st, dt);
            }
            Phase::Rising => {
                let r = &mut *st.r;
                let k = (self.t / self.rise).min(1.0);
                let [x0, y0, z0] = self.from;
                // each eased to where it goes, plus the velocity it set out with, fading by the end
                let carry = self.rise * k * (1.0 - k) * (1.0 - k);
                let [vx, vy, vz] = self.set;
                r.zoom = z0 + (JOURNEY_ZOOM - z0) * smoothstep(RISE_ZOOM[0], RISE_ZOOM[1], k) + vz * carry;
                r.cam[0] = x0 + (self.gap - x0) * smoothstep(RISE_TURN[0], RISE_TURN[1], k) + vx * carry;
                r.cam[1] = y0 + (r.home_y(self.gap) + LIFT * r.view_h() - y0) * smoothstep(RISE_LIFT[0], RISE_LIFT[1], k) + vy * carry;
                if k < 1.0 {
                    return;
                }
                let ground = self.front.take().and_then(|n| n.borrow().ground.clone());
                let leaving = self.leaving.unwrap();
                let Some(s) = ground.and_then(|g| st.r.add_slice(st.device, st.queue, g, leaving)) else { return self.land(st.r) };
                // in from the start, unseen and not growing: the old slice's background stays until HANDOVER
                let sl = st.r.slice_mut(s).unwrap();
                sl.grows = false;
                sl.view.opacity = 0.0;
                st.r.mist(s, FAR_BACK, 1.0);
                st.r.current = Some(leaving);
                self.coming = Some(s);
                self.enter(Phase::Flying);
            }
            Phase::Flying => {
                let k = (self.t / self.tempo.fly).min(1.0);
                let share = smooth(k);
                st.r.pass_year(self.seasons * (share - self.passed));
                self.passed = share;
                if let Some(c) = self.toward {
                    st.r.travel(&c, share);
                }
                let s = self.coming.unwrap();
                if self.gentle {
                    st.r.slice_mut(s).unwrap().view.opacity = smooth(k);
                    if k < 1.0 {
                        return;
                    }
                    // the far woods a row on, as the forest now shown has them
                    st.r.current = Some(s);
                    st.r.drop_slice(self.leaving.unwrap());
                    st.r.settle(st.device, st.queue, s);
                    st.r.slice_mut(s).unwrap().grows = true;
                    return self.land(st.r);
                }
                // rows flown, and how far that is
                let rows = smooth(k);
                let z = rows * FAR_STEP;
                let focus = st.r.cam;
                if let Some(old) = self.leaving {
                    let pass = self.tempo.pass;
                    let v = &mut st.r.slice_mut(old).unwrap().view;
                    v.scale = 1.0 / (1.0 - z).max(0.05);
                    v.focus = focus;
                    v.opacity = 1.0 - smoothstep(pass[0], pass[1], rows);
                }
                if rows < HANDOVER {
                    st.r.forward = z;
                    return;
                }
                // the next slice takes over: its far woods are the old ones a row on, so they stand where they stood
                if let Some(old) = self.leaving.take() {
                    st.r.current = Some(s);
                    st.r.drop_slice(old);
                    self.handed = 0.0;
                } else {
                    self.handed += dt;
                }
                st.r.forward = z - FAR_STEP;
                let opacity = self.handing();
                let v = &mut st.r.slice_mut(s).unwrap().view;
                v.scale = 1.0 / (1.0 + FAR_STEP - z);
                v.focus = focus;
                v.opacity = opacity;
                if k < 1.0 {
                    return;
                }
                st.r.forward = 0.0;
                st.r.slice_mut(s).unwrap().view.scale = 1.0;
                self.from = [st.r.cam[0], st.r.cam[1], st.r.zoom];
                self.enter(Phase::Landing);
            }
            Phase::Landing => {
                let k = (self.t / self.tempo.land).min(1.0);
                let s = self.coming.unwrap();
                let y0 = self.from[1];
                let home = st.r.home_y(st.r.cam[0]);
                st.r.cam[1] = y0 + (home - y0) * smooth(k);
                self.handed += dt;
                let opacity = self.handing();
                st.r.slice_mut(s).unwrap().view.opacity = opacity;
                // the row it was goes once the forest is wholly in
                let Tempo { hand_fade, row_go, .. } = self.tempo;
                st.r.mist(s, FAR_FRONT - FAR_STEP, ramp(self.handed, hand_fade, row_go));
                st.r.mist(s, FAR_BACK, 1.0 - smooth(k));
                if k < 1.0 || self.handed < hand_fade + row_go {
                    return;
                }
                st.r.settle(st.device, st.queue, s);
                st.r.slice_mut(s).unwrap().grows = true;
                self.land(st.r);
            }
        }
    }

    /// how far the next forest has faded in over the row it was
    fn handing(&self) -> f64 {
        ramp(self.handed, 0.0, self.tempo.hand_fade)
    }

    /// the slice shown grows; what comes next takes the front row; on once it stands there clear
    fn grow(&mut self, st: &mut Stage, dt: f64) {
        let Some(cur) = st.r.current else { return };
        let (cover, fruit, age, done) = {
            let s = st.r.slice(cur).unwrap();
            (s.coverage(self.gentle), s.fruit(self.gentle), s.age, s.story.done(s.age))
        };
        // ripe: the net whole and fruiting where it came up
        let ripe = cover >= 1.0 && fruit >= 1.0;
        self.full = if ripe { self.full + dt } else { 0.0 };
        // what comes next: an edit's text once its typing has paused, else the next slice once the net is past PREFETCH
        let mut n: Option<NextRef> = None;
        if let Some(w) = self.wanted.clone() {
            if self.time - self.edited >= EDIT_SETTLE {
                n = Some(self.want(st.r, &w, 0, None));
            }
        } else if cover >= PREFETCH || self.asked {
            let stand = st.r.stand(cur);
            let src = self.src.clone();
            n = Some(self.want(st.r, &src, self.slice + 1, stand));
        }
        if let Some(x) = &n {
            x.borrow_mut().poll(st.r.wait);
            if x.borrow().failed {
                // nothing to go to: the forest stays (an edit's text is tried again on the next edit)
                if self.wanted.as_deref() == Some(x.borrow().src.as_str()) {
                    self.wanted = None;
                }
                self.asked = false;
                n = None;
            }
        }
        let quick = self.wanted.is_some();
        let step = dt / EDIT_MIST;
        let is_front = |n: &NextRef, f: &Option<NextRef>| f.as_ref().is_some_and(|f| Rc::ptr_eq(f, n));
        match &n {
            Some(x) if x.borrow().ground.is_some() && !is_front(x, &self.front) => {
                let ground = x.borrow().ground.clone().unwrap();
                if x.borrow().stand.is_some() {
                    self.front = Some(x.clone());
                } else {
                    // an edit's forest: the front row sinks into the mist and comes back as it
                    self.mist = (self.mist + step).min(1.0);
                    if self.mist >= 1.0 {
                        st.r.preview(st.device, st.queue, cur, &ground);
                        self.front = Some(x.clone());
                    }
                }
                // it stands in the front row: the slice the journey will add is built now, while this one grows
                if is_front(x, &self.front) {
                    st.r.prepare(st.device, st.queue, ground, cur);
                }
            }
            _ => self.mist = (self.mist - step).max(0.0),
        }
        st.r.mist(cur, FAR_FRONT, self.mist);
        // the story's finale its time, while it has the camera
        let told = self.gentle || Some(cur) == self.held_in || done;
        let go = quick || self.asked || (self.full >= FULL_DWELL && age >= STAY && told);
        if let Some(x) = n {
            // and once the slice it flies to is built (on a thread: render.rs prepare)
            if go && is_front(&x, &self.front) && self.mist == 0.0 && st.r.ready(st.device, cur) {
                self.depart(st, cur, x, quick);
            }
        }
    }

    /// slice `slice` of `src` standing on `stand`, asked for once (another one asked for meanwhile is forgotten),
    /// read on a thread of its own
    fn want(&mut self, r: &mut Renderer, src: &str, slice: u32, stand: Option<Stand>) -> NextRef {
        if let Some(n) = &self.next {
            let b = n.borrow();
            if b.src == src && b.slice == slice && b.stand == stand {
                return n.clone();
            }
        }
        // a later slice in the season it arrives in, half a season on (the journey moves the year there)
        let ongoing = if slice > 0 { Some(r.ongoing(JOURNEY_SEASON)) } else { None };
        r.expect();
        let (tx, rx) = channel();
        let units: Vec<u16> = src.encode_utf16().collect();
        let o = WorldOptions { slice, ongoing, stand: stand.clone() };
        std::thread::spawn(move || {
            let _ = tx.send(read_world_with(&units, &o));
        });
        let n = Rc::new(RefCell::new(Next { src: src.into(), slice, stand, rx: Some(rx), ground: None, failed: false }));
        self.next = Some(n.clone());
        n
    }

    /// off to `n`, which stands in the front row
    fn depart(&mut self, st: &mut Stage, cur: SliceId, n: NextRef, quick: bool) {
        let (src, slice, ground) = {
            let b = n.borrow();
            (b.src.clone(), b.slice, b.ground.clone().unwrap())
        };
        let climate = ground.climate;
        if self.wanted.as_deref() == Some(src.as_str()) {
            self.wanted = None;
        }
        self.src = src;
        self.slice = slice;
        self.asked = false;
        self.next = None;
        self.full = 0.0;
        self.tempo = if quick { EDIT_JOURNEY } else { JOURNEY };
        self.seasons = if quick { 0.0 } else { JOURNEY_SEASON };
        self.toward = if quick { Some(climate) } else { None };
        self.passed = 0.0;
        self.leaving = Some(cur);
        if self.gentle {
            // nothing flies: the next forest fades in over the old, the old one's far woods staying until it has
            self.front = None;
            let Some(s) = st.r.add_slice(st.device, st.queue, ground, cur) else { return self.land(st.r) };
            st.r.current = Some(cur);
            let sl = st.r.slice_mut(s).unwrap();
            sl.view.opacity = 0.0;
            sl.grows = false;
            self.coming = Some(s);
            self.enter(Phase::Flying);
            return;
        }
        let r = &mut *st.r;
        self.front = Some(n);
        self.from = [r.cam[0], r.cam[1], r.zoom];
        // where the rise ends: over the gap, inside the world at the journey's zoom, the floor near the view's bottom
        let [x0, x1, _, _] = Self::bounds(r, JOURNEY_ZOOM);
        self.gap = r.gap_near(r.cam[0]).clamp(x0, x1.max(x0));
        // as long as its tempo's, or longer to keep the view's corners under RISE_MAX
        let vh = r.view_h() * r.zoom;
        let short = vh * r.aspect().min(1.0);
        let lift = r.home_y(self.gap) + (LIFT * vh) / JOURNEY_ZOOM - r.cam[1];
        let turn = (self.gap - r.cam[0]).hypot(lift) / short;
        let corner = r.aspect().hypot(1.0) / 2.0 / r.aspect().min(1.0);
        self.rise = self.tempo.rise.max((1.5 * (turn + corner * (r.zoom / JOURNEY_ZOOM).ln().abs())) / RISE_MAX);
        // the story's spring as it was (none when the camera was the hand's)
        self.set = if self.aim.is_some() { [self.vel[0], self.vel[1], r.zoom * self.vel[2]] } else { [0.0; 3] };
        self.enter(Phase::Rising);
    }

    /// the journey is over (or couldn't be): the slice shown grows
    fn land(&mut self, r: &mut Renderer) {
        self.aim = None;
        r.forward = 0.0;
        self.leaving = None;
        self.coming = None;
        self.front = None;
        self.mist = 0.0;
        self.enter(Phase::Growing);
    }

    fn enter(&mut self, p: Phase) {
        self.phase = p;
        self.t = 0.0;
    }
}
