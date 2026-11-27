// The forest moves on (integration.md §9): the director watches the slice shown grow, and once its mycelium has
// filled the soil and stood a while, travels on to the next slice of the text's forest; an edited text goes the same
// way, to its own forest. The far woods stay in sight all the way: the forest flies past, the view turns aside, and
// the next forest comes in from that side. Pure and DOM-free: what it moves is the renderer's (Forest), what it reads
// next comes from its loader (the player: the ground, its trunks downloaded), so the tests drive it with fakes.
//
//   growing    the slice shown grows; at PREFETCH of its net the next slice is read and its trunks fetched, so the
//              journey never waits on the network. Full for FULL_DWELL, and shown STAY at least: it moves on. An edit
//              (or moveOn: the dev builds' Space key) moves on at once
//   passing    the forest flies past: it grows toward the camera's centre, PAST times larger by the end, faster and
//              faster, fading out on the way; its far woods and sky come a little closer (CLOSER) and stay
//   waiting    only the far woods, until the next slice is here (an edit's: once the typing has paused for EDIT_SETTLE,
//              the newest text)
//   panning    the view turns aside by SIDESTEP (each journey to the other side): the far woods slide by their depth,
//              the next slice's far woods come in over them, its forest from that side, fading in, until it stands
//              where the view looks
//
// With reduced motion nothing moves: the forests only fade. A next slice that can't be loaded brings the old forest
// back where it was.
import type { Ground } from './ground';
import type { SliceView } from './slice';

export type Phase = 'growing' | 'passing' | 'waiting' | 'panning';

/** seconds: a slice is shown at least this long, and once its net is whole this long more before it moves on */
export const STAY = 20;
export const FULL_DWELL = 8;
/** how much of the net has grown when the next slice is read and its trunks fetched */
export const PREFETCH = 0.6;
/** seconds: the forest flying past (an edit's a little quicker), the view turning into the next one */
export const PASS = 2.4;
export const EDIT_PASS = 1.4;
export const PAN = 3;
export const EDIT_PAN = 2;
/** seconds an edited text has to stay unchanged before its forest is read: the typing goes on meanwhile */
export const EDIT_SETTLE = 0.5;
/** how large the forest flying past is when it has gone; how much closer the far woods come; how far aside the view
 * turns into the next forest (view units, about two thirds of the view's width) */
export const PAST = 2.2;
export const CLOSER = 1.06;
export const SIDESTEP = 850;
/** the share of the forest's flight over which it fades out (from here to the end), and of the turn over which the
 * next forest fades in (from the start to here) */
const FADE_FROM = 0.25;
const FADE_IN = 0.7;

/** what the director needs of a slice: its views (its forest's and its background's), its clock, what its layers
 * report */
export interface Shown {
  readonly view: SliceView;
  readonly back: SliceView;
  readonly clock: { readonly age: number };
  readonly metrics: ReadonlyMap<string, number>;
}

/** what the director moves: the renderer. addSlice puts a new slice over the others and makes it current (null without
 * WebGL2); dropSlice disposes of one; the camera's centre is what the forest flies toward */
export interface Forest<S extends Shown> {
  readonly current: S | null;
  addSlice(g: Ground): S | null;
  dropSlice(s: S): void;
  readonly cam: { readonly x: number; readonly y: number };
}

/** reads slice `slice` of text `src` and fetches what it stands on (its trunks): resolves once it can be shown */
export type Load = (src: string, slice: number) => Promise<Ground>;

/** a slice asked for: which, and once loaded its ground (or that it failed) */
interface Next {
  src: string;
  slice: number;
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
  /** this journey's: for an edit (quicker), the slice leaving, the one coming (the leaving one itself if the next
   * failed to load), which way the view turns (it turns the other way each journey) */
  private quick = false;
  private leaving: S | null = null;
  private coming: S | null = null;
  private side = -1;
  private next: Next | null = null;

  constructor(
    private forest: Forest<S>,
    private load: Load,
    src: string,
    private gentle: boolean,
  ) {
    this.src = src;
  }

  /** the text was edited: its forest comes next, at once (the newest text wins) */
  edit(src: string): void {
    if (src === (this.wanted ?? this.src)) return;
    this.wanted = src;
    this.edited = this.time;
  }

  /** on to the next slice now, as if the net had filled it (dev builds: the Space key); on a journey, nothing */
  moveOn(): void {
    if (this.phase === 'growing') this.asked = true;
  }

  frame(dt: number): void {
    this.time += dt;
    this.t += dt;
    switch (this.phase) {
      case 'growing': {
        const cur = this.forest.current;
        if (!cur) return;
        const cover = cur.metrics.get('hyphae.coverage') ?? 0;
        if ((cover >= PREFETCH || this.asked) && !this.wanted) this.want(this.src, this.slice + 1);
        this.full = cover >= 1 ? this.full + dt : 0;
        if (this.wanted || this.asked || (this.full >= FULL_DWELL && cur.clock.age >= STAY)) this.leave(cur);
        break;
      }
      case 'passing': {
        const k = Math.min(1, this.t / (this.quick ? EDIT_PASS : PASS));
        const { view, back } = this.leaving!;
        // faster and faster, as if flown through; fading on the way; the far woods only come a little closer
        if (!this.gentle) {
          view.scale = 1 + (PAST - 1) * k * k;
          back.scale = 1 + (CLOSER - 1) * smooth(k);
        }
        view.opacity = 1 - smoothstep(FADE_FROM, 1, k);
        if (k >= 1) this.enter('waiting');
        break;
      }
      case 'waiting': {
        // where the journey goes: an edit's text once its typing has paused, else on to the next slice
        if (this.wanted && this.time - this.edited < EDIT_SETTLE) return;
        const [src, slice] = this.wanted ? [this.wanted, 0] : [this.src, this.slice + 1];
        const n = this.want(src, slice);
        if (n.ground || n.failed) this.turn(n);
        break;
      }
      case 'panning': {
        const k = Math.min(1, this.t / (this.quick ? EDIT_PAN : PAN));
        const e = smooth(k);
        const old = this.leaving!;
        const s = this.coming!;
        s.view.opacity = smooth(Math.min(1, k / FADE_IN));
        if (s === old) {
          // the next one failed: the old forest comes back where it was
          if (!this.gentle) s.back.scale = 1 + (CLOSER - 1) * (1 - e);
        } else {
          // the view turns aside: the old far woods slide away by their depth, the new ones come in over them, the
          // new forest from that side (with reduced motion they only fade)
          s.back.opacity = e;
          if (!this.gentle) {
            const d = SIDESTEP * this.side;
            old.back.offset = [-d * e, 0];
            s.back.offset = [d * (1 - e), 0];
            s.view.offset = [d * (1 - e), 0];
            s.back.scale = 1 + (CLOSER - 1) * (1 - e);
          }
        }
        if (k < 1) break;
        if (s !== old) this.forest.dropSlice(old);
        reset(s.view);
        reset(s.back);
        this.leaving = this.coming = null;
        this.enter('growing');
        break;
      }
    }
  }

  /** slice `slice` of `src`, asked for once (another one asked for meanwhile is forgotten) */
  private want(src: string, slice: number): Next {
    const n = this.next;
    if (n && n.src === src && n.slice === slice) return n;
    const next: Next = { src, slice, ground: null, failed: false };
    this.next = next;
    this.load(src, slice).then(
      (g) => void (next.ground = g),
      () => void (next.failed = true),
    );
    return next;
  }

  /** the slice shown sets out: its forest flies toward the camera's centre */
  private leave(cur: S): void {
    this.leaving = cur;
    this.quick = this.wanted !== null;
    this.asked = false;
    const c = this.forest.cam;
    cur.view.focus = [c.x, c.y];
    cur.back.focus = [c.x, c.y];
    this.enter('passing');
  }

  /** the next slice is here: it comes in from the side the view turns to, its background unseen yet, its forest
   * faded out (a failed one: the old forest comes back) */
  private turn(n: Next): void {
    const f = this.forest;
    const old = this.leaving!;
    const s = n.ground ? f.addSlice(n.ground) : null;
    this.side = -this.side;
    if (s) {
      const c = f.cam;
      s.view.focus = s.back.focus = [c.x, c.y];
      s.view.opacity = s.back.opacity = 0;
      if (!this.gentle) s.back.scale = CLOSER;
      this.src = n.src;
      this.slice = n.slice;
      if (this.wanted === n.src) this.wanted = null;
    } else {
      // nothing to show: back to the old forest, as it was (an edit's text is tried again on the next edit)
      old.view.scale = 1;
      this.wanted = null;
    }
    this.coming = s ?? old;
    this.next = null;
    this.full = 0;
    this.enter('panning');
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.t = 0;
  }
}

/** a view back to the identity: the camera as it is */
function reset(v: SliceView): void {
  v.scale = 1;
  v.offset = [0, 0];
  v.opacity = 1;
}

/** 0 … 1 eased in and out */
function smooth(k: number): number {
  return k * k * (3 - 2 * k);
}

/** 0 below a, 1 above b, eased between */
function smoothstep(a: number, b: number, k: number): number {
  return smooth(Math.min(1, Math.max(0, (k - a) / (b - a))));
}
