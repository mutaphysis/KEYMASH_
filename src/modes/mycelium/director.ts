// The forest moves on (integration.md §9): the director watches the slice shown grow, and once its mycelium has
// filled the soil and stood a while, flies on to the next slice of the text's forest; an edited text goes the same
// way, to its own forest. What it flies to stood there all along: every far row is a forest still to come (far.ts),
// the front one the next, and the next slice stands on it (world.ts Stand: its trees on its terrain; the text gives
// the rest). The journey: the camera rises out of the soil and turns to the widest gap between the trunks, flies one
// row forward through it (the forest grows past and is left behind, every far row comes a row closer and clears), the
// front row arrives where the next forest stands, and that forest fades in over it, its own trees where they stood;
// the camera comes down into its soil and only then does its mycelium start to grow. While it travels the camera and
// its zoom are the director's. Only an edit changes a row that shows: its forest takes the front row in the mist. At
// most one forest is drawn whole at a time. Pure and DOM-free: what it moves is the renderer's (Forest), what it
// reads next comes from its loader (the player: the ground, its trunks downloaded), so the tests drive it with fakes.
//
//   growing    the slice shown grows, the camera following its story (story.ts: from a spore along the hyphae, out
//              over the net, up to a mushroom coming up, a tour above ground) on a spring (CAM_SPRING) until a hand
//              moves it (hand(): the hand's then until the next slice; none with reduced motion). At PREFETCH of its net the next slice is read, standing on the front row. Once
//              the net is whole and its mushrooms have come up ('growth.fruit'), FULL_DWELL more, and shown STAY at
//              least, it moves on; moveOn (dev builds: the Space key) at once. An
//              edit, once the typing has paused for EDIT_SETTLE: its forest is read, the front row sinks into the mist
//              (EDIT_MIST), comes back as that forest and clears, and it moves on
//   rising     the camera rises by LIFT of the view, so the floor is near the view's bottom, turns to the gap and
//              zooms to JOURNEY_ZOOM
//   flying     one row forward (far.ts FAR_STEP): the forest's view grows 1 / (1 - z) about the camera, fading out
//              over PASS; the far woods come z closer (forward). At HANDOVER the next slice is the one shown: its far
//              woods (the old ones a row on) take over, its forest fades in over the row that has come to stand there
//              (Tempo.handFade, on into the landing, so its trunks come in with the ground). Meanwhile the year moves
//              on by JOURNEY_SEASON (climate.ts; an edit's journey none), eased with the rows flown, so the air and the
//              leaves turn on the way and the next forest arrives in the season it was read in
//   landing    the camera comes down to the next forest's floor; once its forest is wholly in, the row it came as
//              sinks into the mist and goes (Tempo.rowGo), the new back row comes out of it; then its mycelium grows
//
// With reduced motion nothing moves: the next forest fades in over the old one, then the far woods are a row on. A
// next slice that can't be loaded leaves the forest shown where it is.
import { JOURNEY_SEASON } from './climate';
import { ramp, smooth, smoothstep } from './ease';
import { FAR_BACK, FAR_FRONT, FAR_STEP } from './far';
import type { Ground } from './ground';
import type { SliceView } from './slice';
import type { Shot } from './story';
import type { Stand } from './world';

export type Phase = 'growing' | 'rising' | 'flying' | 'landing';

/** seconds: a slice is shown at least this long, and once its net is whole this long more before it moves on */
export const STAY = 30;
export const FULL_DWELL = 8;
/** how much of the net has grown when the next slice is read and its trunks fetched */
export const PREFETCH = 0.6;
/** seconds an edit's forest takes to sink into the mist in the front row, and again to come out of it */
export const EDIT_MIST = 0.8;
/** a journey's seconds: the camera rises, flies, comes down; the next forest fades in over the row it was, from
 * HANDOVER on into the landing, so its trunks come in with the ground the camera comes down to; then the row it was
 * sinks into the mist over rowGo before it goes. Picked once per journey, so each part can be retimed on its own; but
 * handFade + rowGo must fit in what is left of the flight after HANDOVER plus land, or the camera waits on the floor
 * (test/director.test.ts holds every tempo to it) */
export interface Tempo {
  readonly rise: number;
  readonly fly: number;
  readonly land: number;
  readonly handFade: number;
  readonly rowGo: number;
}
export const JOURNEY: Tempo = { rise: 2, fly: 5.5, land: 2.2, handFade: 2.2, rowGo: 0.4 };
/** an edit's journey: quicker, the text's forest is what the user is waiting for */
export const EDIT_JOURNEY: Tempo = { rise: 1.2, fly: 3, land: 1.4, handFade: 1.4, rowGo: 0.4 };
/** seconds an edited text has to stay unchanged before its forest is read: the typing goes on meanwhile */
export const EDIT_SETTLE = 0.5;
/** how far the camera rises, a share of the view's height: the floor from FLOOR_AT (render.ts) to near the bottom;
 * the zoom it travels at (render.ts: 1 is VIEW_H tall) */
export const LIFT = 0.52;
export const JOURNEY_ZOOM = 1;
/** when in the rise each part of the camera's move runs, start and end as shares of it: lifting by LIFT, turning to
 * the gap, zooming to JOURNEY_ZOOM. Each is eased over its own window, so one can lead or trail the others */
export const RISE_LIFT: readonly [number, number] = [0, 1];
export const RISE_TURN: readonly [number, number] = [0, 1];
export const RISE_ZOOM: readonly [number, number] = [0, 1];
/** how far through the flight the next slice takes over, and where the forest left behind fades out: in rows
 * (FAR_STEP each), PASS ending before HANDOVER, as the forest left behind is dropped there */
export const HANDOVER = 0.85;
export const PASS: readonly [number, number] = [0.5, 0.8];

/** a slice's camera story (story.ts): the shot at an age of the slice */
export interface CameraStory {
  at(age: number): Shot;
}

/** what the director needs of a slice: its forest's view, its clock and whether it runs, what its layers report, its
 * camera story */
export interface Shown {
  readonly view: SliceView;
  readonly clock: { readonly age: number };
  readonly metrics: ReadonlyMap<string, number>;
  readonly story: CameraStory | null;
  grows: boolean;
}

/** how quickly the camera follows the story's shots: two critically damped springs one after the other (the shot's
 * place eased, the camera following that), in place, height and the zoom's logarithm, each at this rate (per second).
 * A new shot is never a cut, and a turn never a kink: one spring alone takes a target that jumps to the other side
 * with its acceleration at once (user, 2 Dec: from moving left to moving right was not smooth at all); two keep it
 * smooth too. There, give or take, in about 7 / CAM_SPRING seconds */
export const CAM_SPRING = 2;
/** a long pan is taken further out (user, 4 Dec: across the world to the first spore at the follow shot's zoom, the
 * picture rushed past): the zoom aims no further in than to keep the shot's point within PAN_REACH view heights of the
 * camera, PAN_OUT at the furthest, and comes in as the camera gets close. While the zoom is still further in than that
 * the pan is held back, PAN_HOLD more slowly per unit of the zoom's logarithm too far in, so the camera goes out
 * first; and the zoom follows at ZOOM_SPRING, so going out and in doesn't drag the pan on. A short pan is as before.
 * Across the world (2400 units) to the follow shot: 0.7 view heights a second at most, 2.4 before; 7.6 s, 6.2 before */
export const PAN_REACH = 1.25;
export const PAN_OUT = 0.5;
const PAN_HOLD = 3;
const ZOOM_SPRING = 3;

/** what the director moves: the renderer. addSlice puts a new slice over the others and makes it current, taking
 * over the far woods of `from` a row on (null without WebGL2); dropSlice disposes of one; stand is what the next
 * slice stands on (a slice's front far row: the same object while that row stands), preview puts an edit's forest in
 * the front row, mist sinks a far row into the mist, settle drops the row that came to stand where the forest stands;
 * forward is how far the far woods have come closer; the camera, its zoom, the view's height, where it rests over x,
 * the gap to fly through near x; passYear moves the climate's year on by a share of a season */
export interface Forest<S extends Shown> {
  current: S | null;
  passYear(seasons: number): void;
  addSlice(g: Ground, from: S): S | null;
  dropSlice(s: S): void;
  stand(s: S): Stand | null;
  preview(s: S, g: Ground): void;
  mist(s: S, depth: number, m: number): void;
  settle(s: S): void;
  forward: number;
  readonly cam: { x: number; y: number };
  zoom: number;
  readonly viewH: number;
  homeY(x: number): number;
  gapNear(x: number): number;
}

/** reads slice `slice` of text `src`, standing on `stand` (null: on its own terrain and trees), and fetches what it
 * stands on (its trunks): resolves once it can be shown */
export type Load = (src: string, slice: number, stand: Stand | null) => Promise<Ground>;

/** a slice asked for: which, on what, and once loaded its ground (or that it failed) */
interface Next {
  src: string;
  slice: number;
  stand: Stand | null;
  ground: Ground | null;
  failed: boolean;
}

export class Director<S extends Shown> {
  phase: Phase = 'growing';
  /** the text shown and which slice of its forest */
  src: string;
  slice = 0;
  /** seconds in this phase; the net has been whole; since the start */
  private t = 0;
  private full = 0;
  private time = 0;
  /** an edited text not shown yet, and when it last changed; a journey asked for (moveOn) */
  private wanted: string | null = null;
  private edited = -Infinity;
  private asked = false;
  /** the slice asked for; the one standing in the front far row; how far that row has sunk into the mist */
  private next: Next | null = null;
  private front: Next | null = null;
  private mist = 0;
  /** this journey's: its tempo (an edit's quicker), the slice leaving, the one coming, where the camera started (x, y,
   * zoom) and the gap it turns to */
  private tempo: Tempo = JOURNEY;
  private leaving: S | null = null;
  private coming: S | null = null;
  private from: [number, number, number] = [0, 0, 1];
  private gap = 0;
  /** seconds since the next forest took over */
  private handed = 0;
  /** how far this journey moves the year (seasons), and the share of it passed so far */
  private seasons = 0;
  private passed = 0;
  /** the slice in which a hand moved the camera: while it is shown the camera is the hand's; the story's springs (the
   * eased shot and its velocity, the camera's velocity: x, y and the zoom's logarithm; null until it starts following);
   * the shot it last followed */
  private heldIn: S | null = null;
  private aim: number[] | null = null;
  private aimVel = [0, 0, 0];
  private vel = [0, 0, 0];
  private told: Shot['name'] | null = null;

  constructor(
    private forest: Forest<S>,
    private load: Load,
    src: string,
    private gentle: boolean,
  ) {
    this.src = src;
  }

  /** the text was edited: its forest comes next (the newest text wins); back to the text shown, none */
  edit(src: string): void {
    if (src === (this.wanted ?? this.src)) return;
    this.wanted = src === this.src ? null : src;
    this.edited = this.time;
  }

  /** on to the next slice now, as if the net had filled it (dev builds: the Space key); on a journey, nothing */
  moveOn(): void {
    if (this.phase === 'growing') this.asked = true;
  }

  /** seconds until the journey lands (the next forest is shown, the sound's next piece starts); none on, 0 */
  get landsIn(): number {
    const left = (sec: number) => Math.max(0, sec - this.t);
    if (this.phase === 'rising') return left(this.tempo.rise) + this.tempo.fly;
    return this.phase === 'flying' ? left(this.tempo.fly) : 0;
  }

  /** whether a journey is on: the camera and its zoom are the director's then */
  get travelling(): boolean {
    return this.phase !== 'growing';
  }

  /** a hand moved the camera (the player: a drag, a scroll, a pinch while the forest grows): the camera is the hand's
   * until the next slice, the story stops following */
  hand(): void {
    if (this.phase === 'growing') this.heldIn = this.forest.current;
  }

  /** what the camera does now, for the debug menu: the story's shot, the hand's, or the journey's phase */
  get shot(): string {
    if (this.phase !== 'growing') return this.phase;
    return this.heldIn && this.heldIn === this.forest.current ? 'hand' : (this.told ?? 'still');
  }

  /** the camera follows the slice's story (story.ts) on a spring, until a hand moves it; with reduced motion it stays */
  private tell(dt: number): void {
    const f = this.forest;
    const cur = f.current;
    this.told = null;
    if (this.gentle || !cur?.story || cur === this.heldIn || dt <= 0) {
      this.aim = null;
      this.vel.fill(0);
      return;
    }
    const s = cur.story.at(cur.clock.age);
    this.told = s.name;
    // where the view's middle stands at the shot's zoom: `lift` of the view's height then over its point
    const y = s.y + s.lift * ((f.viewH * f.zoom) / s.zoom);
    const now = [f.cam.x, f.cam.y, Math.log(f.zoom)];
    // the zoom held out while the shot's point is far (in view units at zoom 1), the pan held back until it is out
    const far = Math.max(1, Math.hypot(s.x - now[0]!, y - now[1]!)) / (f.viewH * f.zoom);
    const out = Math.log(Math.max(PAN_OUT, PAN_REACH / far));
    const to = [s.x, y, Math.min(Math.log(s.zoom), out)];
    const pan = CAM_SPRING / (1 + PAN_HOLD * Math.max(0, now[2]! - out));
    // the eased shot starts where the camera is, at rest
    if (!this.aim) {
      this.aim = [...now];
      this.aimVel.fill(0);
      this.vel.fill(0);
    }
    const aim = this.aim;
    for (let i = 0; i < 3; i++) {
      const w = i < 2 ? pan : ZOOM_SPRING;
      this.aimVel[i]! += (w * w * (to[i]! - aim[i]!) - 2 * w * this.aimVel[i]!) * dt;
      aim[i]! += this.aimVel[i]! * dt;
      this.vel[i]! += (w * w * (aim[i]! - now[i]!) - 2 * w * this.vel[i]!) * dt;
      now[i]! += this.vel[i]! * dt;
    }
    f.cam.x = now[0]!;
    f.cam.y = now[1]!;
    f.zoom = Math.exp(now[2]!);
  }

  frame(dt: number): void {
    this.time += dt;
    this.t += dt;
    const f = this.forest;
    switch (this.phase) {
      case 'growing':
        this.tell(dt);
        this.grow(dt);
        break;
      case 'rising': {
        const k = Math.min(1, this.t / this.tempo.rise);
        const [x0, y0, z0] = this.from;
        f.zoom = z0 + (JOURNEY_ZOOM - z0) * smoothstep(...RISE_ZOOM, k);
        f.cam.x = x0 + (this.gap - x0) * smoothstep(...RISE_TURN, k);
        f.cam.y = y0 + (f.homeY(this.gap) + LIFT * f.viewH - y0) * smoothstep(...RISE_LIFT, k);
        if (k < 1) break;
        const s = f.addSlice(this.front!.ground!, this.leaving!);
        this.front = null;
        if (!s) return this.land();
        // in from the start, unseen and not growing: the old slice's background stays until HANDOVER
        s.grows = false;
        s.view.opacity = 0;
        f.mist(s, FAR_BACK, 1);
        f.current = this.leaving;
        this.coming = s;
        this.enter('flying');
        break;
      }
      case 'flying': {
        const k = Math.min(1, this.t / this.tempo.fly);
        // the year on with the rows flown (in step with the fade, with reduced motion)
        const share = smooth(k);
        f.passYear(this.seasons * (share - this.passed));
        this.passed = share;
        if (this.gentle) {
          this.coming!.view.opacity = smooth(k);
          if (k < 1) break;
          // the far woods a row on, as the forest now shown has them
          f.current = this.coming;
          f.dropSlice(this.leaving!);
          f.settle(this.coming!);
          this.coming!.grows = true;
          return this.land();
        }
        // rows flown (HANDOVER and PASS are in rows), and how far that is (far.ts depths)
        const rows = smooth(k);
        const z = rows * FAR_STEP;
        const focus: [number, number] = [f.cam.x, f.cam.y];
        const s = this.coming!;
        const old = this.leaving;
        if (old) {
          old.view.scale = 1 / Math.max(0.05, 1 - z);
          old.view.focus = focus;
          old.view.opacity = 1 - smoothstep(PASS[0], PASS[1], rows);
        }
        if (rows < HANDOVER) {
          f.forward = z;
          break;
        }
        // the next slice takes over: its far woods are the old ones a row on, so they stand where they stood
        if (old) {
          f.current = s;
          f.dropSlice(old);
          this.leaving = null;
          this.handed = 0;
        } else this.handed += dt;
        f.forward = z - FAR_STEP;
        s.view.scale = 1 / (1 + FAR_STEP - z);
        s.view.focus = focus;
        s.view.opacity = this.handing();
        if (k < 1) break;
        f.forward = 0;
        s.view.scale = 1;
        this.from = [f.cam.x, f.cam.y, f.zoom];
        this.enter('landing');
        break;
      }
      case 'landing': {
        const k = Math.min(1, this.t / this.tempo.land);
        const s = this.coming!;
        const [, y0] = this.from;
        f.cam.y = y0 + (f.homeY(f.cam.x) - y0) * smooth(k);
        this.handed += dt;
        s.view.opacity = this.handing();
        // the row it was goes once the forest is wholly in
        const { handFade, rowGo } = this.tempo;
        f.mist(s, FAR_FRONT - FAR_STEP, ramp(this.handed, handFade, rowGo));
        f.mist(s, FAR_BACK, 1 - smooth(k));
        if (k < 1 || this.handed < handFade + rowGo) break;
        f.settle(s);
        s.grows = true;
        this.land();
        break;
      }
    }
  }

  /** how far the next forest has faded in over the row it was */
  private handing(): number {
    return ramp(this.handed, 0, this.tempo.handFade);
  }

  /** the slice shown grows; what comes next takes the front row; on once it stands there clear */
  private grow(dt: number): void {
    const f = this.forest;
    const cur = f.current;
    if (!cur) return;
    const cover = cur.metrics.get('hyphae.coverage') ?? 0;
    // ripe: the net whole and fruiting where it came up (a forest without mushrooms reports none: ripe with its net)
    const ripe = cover >= 1 && (cur.metrics.get('growth.fruit') ?? 1) >= 1;
    this.full = ripe ? this.full + dt : 0;
    // what comes next: an edit's text once its typing has paused, else the next slice once the net is past PREFETCH
    let n: Next | null = null;
    if (this.wanted !== null) {
      if (this.time - this.edited >= EDIT_SETTLE) n = this.want(this.wanted, 0, null);
    } else if (cover >= PREFETCH || this.asked) n = this.want(this.src, this.slice + 1, f.stand(cur));
    if (n?.failed) {
      // nothing to go to: the forest stays (an edit's text is tried again on the next edit)
      if (this.wanted === n.src) this.wanted = null;
      this.asked = false;
      n = null;
    }
    const quick = this.wanted !== null;
    const step = dt / EDIT_MIST;
    if (n?.ground && this.front !== n) {
      if (n.stand) this.front = n;
      else {
        // an edit's forest: the front row sinks into the mist and comes back as it
        this.mist = Math.min(1, this.mist + step);
        if (this.mist >= 1) {
          f.preview(cur, n.ground);
          this.front = n;
        }
      }
    } else this.mist = Math.max(0, this.mist - step);
    f.mist(cur, FAR_FRONT, this.mist);
    const go = quick || this.asked || (this.full >= FULL_DWELL && cur.clock.age >= STAY);
    if (go && n && this.front === n && this.mist === 0) this.depart(cur, n, quick);
  }

  /** slice `slice` of `src` standing on `stand` (null: on its own), asked for once (another one asked for meanwhile
   * is forgotten) */
  private want(src: string, slice: number, stand: Stand | null): Next {
    const n = this.next;
    if (n && n.src === src && n.slice === slice && n.stand === stand) return n;
    const next: Next = { src, slice, stand, ground: null, failed: false };
    this.next = next;
    this.load(src, slice, stand).then(
      (g) => void (next.ground = g),
      () => void (next.failed = true),
    );
    return next;
  }

  /** off to `n`, which stands in the front row */
  private depart(cur: S, n: Next, quick: boolean): void {
    const f = this.forest;
    this.src = n.src;
    this.slice = n.slice;
    if (this.wanted === n.src) this.wanted = null;
    this.asked = false;
    this.next = null;
    this.full = 0;
    this.tempo = quick ? EDIT_JOURNEY : JOURNEY;
    this.seasons = quick ? 0 : JOURNEY_SEASON;
    this.passed = 0;
    this.leaving = cur;
    if (this.gentle) {
      // nothing flies: the next forest fades in over the old, the old one's far woods staying until it has
      const s = f.addSlice(n.ground!, cur);
      this.front = null;
      if (!s) return this.land();
      f.current = cur;
      s.view.opacity = 0;
      s.grows = false;
      this.coming = s;
      this.enter('flying');
      return;
    }
    this.from = [f.cam.x, f.cam.y, f.zoom];
    this.gap = f.gapNear(f.cam.x);
    this.enter('rising');
  }

  /** the journey is over (or couldn't be): the slice shown grows */
  private land(): void {
    // the story's springs start again from where the journey left the camera
    this.aim = null;
    this.forest.forward = 0;
    this.leaving = this.coming = null;
    this.front = null;
    this.mist = 0;
    this.enter('growing');
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.t = 0;
  }
}
