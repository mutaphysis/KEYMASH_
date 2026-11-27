// The forest moves on (integration.md §9): the director watches the slice shown grow, and once its mycelium has
// filled the soil and stood a while, travels through the fog to the next slice of the text's forest. An edited text
// goes the same way, to its own forest. Pure and DOM-free: what it moves is the renderer's (Forest), what it reads
// next comes from its loader (the player: the ground, its trunks downloaded), so the tests drive it with fakes.
//
//   growing    the slice shown grows; at PREFETCH of its net the next slice is read and its trunks fetched, so the
//              fog never waits on the network. Full for FULL_DWELL, and shown STAY at least: it moves on. An edit
//              moves on at once
//   leaving    the slice zooms past toward the camera's centre (PAST times larger, faster and faster: flown into)
//              while it thins into its own sky, in banks of fog (its veil); the climate's fog rises (a push)
//   fog        nothing but fog, HOLD at least, until the next slice is here (an edit's: once the typing has paused
//              for EDIT_SETTLE, the newest text). It takes the old one's place behind the same fog
//   arriving   the new slice comes out of the fog, growing from FROM of its size to whole, the push let go
//
// With reduced motion nothing zooms: the slices only fade through the fog, and stay at least STAY (their net is whole
// at once). A next slice that can't be loaded (a failed download) brings the old one back out of the fog.
import type { ClimatePush } from './climate';
import type { Ground } from './ground';
import type { SliceView } from './slice';

export type Phase = 'growing' | 'leaving' | 'fog' | 'arriving';

/** seconds: a slice is shown at least this long, and once its net is whole this long more before it moves on */
export const STAY = 20;
export const FULL_DWELL = 8;
/** how much of the net has grown when the next slice is read and its trunks fetched */
export const PREFETCH = 0.6;
/** seconds: the old slice leaving into the fog (an edit's a little quicker), the fog at its thickest at least, the
 * new one coming out of it */
export const LEAVE = 2.6;
export const EDIT_LEAVE = 1.4;
export const HOLD = 0.6;
export const ARRIVE = 3.2;
/** seconds an edited text has to stay unchanged before its forest is read: typing goes on in the fog */
export const EDIT_SETTLE = 0.5;
/** how large the old slice is when it is gone into the fog, and how large the new one comes out of it */
export const PAST = 2.4;
export const FROM = 0.7;
/** the fog the climate is pushed toward on the way, and how quickly the push comes and goes (seconds) */
const FOG: ClimatePush['weather'] = { fog: 1, cloud: 0.8 };
const FOG_EASE = 0.9;

/** what the director needs of a slice: its view (it moves it), its clock and what its layers report */
export interface Shown {
  readonly view: SliceView;
  readonly clock: { readonly age: number };
  readonly metrics: ReadonlyMap<string, number>;
}

/** what the director moves: the renderer. addSlice puts a new slice over the others and makes it current (null without
 * WebGL2); dropSlice disposes of one; the push is the climate's, held each frame; the camera's centre is what a
 * slice zooms toward */
export interface Forest<S extends Shown> {
  readonly current: S | null;
  addSlice(g: Ground): S | null;
  dropSlice(s: S): void;
  push: ClimatePush | null;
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
  /** an edited text not shown yet, and when it last changed */
  private wanted: string | null = null;
  private edited = -Infinity;
  /** this journey's: leaving for an edit (quicker), the slice leaving, the one arriving */
  private quick = false;
  private leaving: S | null = null;
  private arriving: S | null = null;
  private next: Next | null = null;
  private push: ClimatePush = { weather: FOG, weight: 0, ease: FOG_EASE };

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

  frame(dt: number): void {
    this.time += dt;
    this.t += dt;
    const f = this.forest;
    switch (this.phase) {
      case 'growing': {
        const cur = f.current;
        if (!cur) return;
        const cover = cur.metrics.get('hyphae.coverage') ?? 0;
        if (cover >= PREFETCH && !this.wanted) this.want(this.src, this.slice + 1);
        this.full = cover >= 1 ? this.full + dt : 0;
        if (this.wanted || (this.full >= FULL_DWELL && cur.clock.age >= STAY)) this.leave(cur);
        break;
      }
      case 'leaving': {
        const k = Math.min(1, this.t / (this.quick ? EDIT_LEAVE : LEAVE));
        const v = this.leaving!.view;
        // faster and faster, as if flown into; thinning into the fog the while
        if (!this.gentle) v.scale = 1 + (PAST - 1) * k * k;
        v.veil = smooth(k);
        if (k >= 1) this.enter('fog');
        break;
      }
      case 'fog': {
        // where the journey goes: an edit's text once its typing has paused, else on to the next slice
        if (this.wanted && this.time - this.edited < EDIT_SETTLE) return;
        const [src, slice] = this.wanted ? [this.wanted, 0] : [this.src, this.slice + 1];
        const n = this.want(src, slice);
        if (this.t < HOLD || !(n.ground || n.failed)) return;
        this.arrive(n);
        break;
      }
      case 'arriving': {
        const k = Math.min(1, this.t / ARRIVE);
        const v = this.arriving!.view;
        v.veil = 1 - smooth(k);
        if (!this.gentle) v.scale = FROM + (1 - FROM) * (1 - (1 - k) * (1 - k));
        if (k < 1) break;
        v.veil = 0;
        v.scale = 1;
        this.arriving = null;
        this.enter('growing');
        break;
      }
    }
    this.push.weight = this.phase === 'leaving' || this.phase === 'fog' ? 1 : 0;
    f.push = this.push;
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

  /** the slice shown sets out into the fog, zooming toward the camera's centre */
  private leave(cur: S): void {
    this.leaving = cur;
    this.quick = this.wanted !== null;
    cur.view.focus = [this.forest.cam.x, this.forest.cam.y];
    this.enter('leaving');
  }

  /** at the thickest fog: the next slice takes the old one's place behind it (a failed one: the old comes back) */
  private arrive(n: Next): void {
    const f = this.forest;
    const old = this.leaving!;
    const s = n.ground ? f.addSlice(n.ground) : null;
    if (s) {
      f.dropSlice(old);
      s.view.focus = [f.cam.x, f.cam.y];
      s.view.veil = 1;
      if (!this.gentle) s.view.scale = FROM;
      this.src = n.src;
      this.slice = n.slice;
      if (this.wanted === n.src) this.wanted = null;
    } else {
      // nothing to show: back to the old slice, as it was (an edit's text is tried again on the next edit)
      if (!this.gentle) old.view.scale = FROM;
      this.wanted = null;
    }
    this.arriving = s ?? old;
    this.leaving = null;
    this.next = null;
    this.full = 0;
    this.enter('arriving');
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.t = 0;
  }
}

/** 0 … 1 eased in and out */
function smooth(k: number): number {
  return k * k * (3 - 2 * k);
}
