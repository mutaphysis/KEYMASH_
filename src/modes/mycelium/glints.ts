// When buried treasure catches the light: a piece the camera comes to rest on, near the view's middle
// and big enough to look at, glints once it has been there a moment, then again with the piano's strong chords (music.ts
// accent), never two within GLINT_GAP: sparser than the mycelium, which swells with every note. Pure: the buried
// layer feeds it the view, the clock and the piano each frame, and hands what it says to its glint pass
// (shaders/buried.frag). The gems' own twinkle, now and then wherever they lie, is the shader's alone.
import type { View } from './layer';

/** in the middle: its centre within this share of the view's half height of the view's centre, either way */
export const GLINT_MIDDLE = 0.25;
/** big enough: its reach at least this share of the view's half height (a coin far off is no find, and a big
 * piece in a wide shot of the whole floor is no close look). The treasure finale's close-up
 * shows a piece at about 0.3 (story.ts TREASURE_FIT) */
export const GLINT_SIZE = 0.2;
/** and never in a view wider than this half height (view units): RUN's, render.ts VIEW_H at zoom 1 */
export const GLINT_WIDEST = 360;
/** seconds in the middle before it glints the first time: the camera has come to rest on it */
export const GLINT_SETTLE = 0.6;
/** seconds at least between two glints of a piece */
export const GLINT_GAP = 1.5;
/** a chord this much louder than the music's usual makes it glint again */
export const GLINT_ACCENT = 1.4;
/** seconds since its last glint for a piece that never glinted (the shader's envelope is long over) */
export const NEVER = 1e3;

/** a piece of treasure: its centre in the world, its reach (view units) */
export interface Piece {
  x: number;
  y: number;
  r: number;
}

/** the glints as capture/ saves them */
export interface GlintState {
  held: number[];
  at: number[];
  count: number[];
  last: number;
}

export class Glints {
  /** per piece: seconds it has been in the middle, when it last glinted (clock time), how many times it has */
  private held: number[];
  private at: number[];
  private count: number[];
  /** the clock time stepped last: a frame drawn twice steps once */
  private last = -Infinity;

  constructor(readonly pieces: readonly Piece[]) {
    this.held = pieces.map(() => 0);
    this.at = pieces.map(() => -Infinity);
    this.count = pieces.map(() => 0);
  }

  /** a frame at clock `time`, `dt` after the last, the camera's `view`, the piano's `accent` (0: no chord now) */
  step(time: number, dt: number, view: View, accent: number): void {
    if (time === this.last) return;
    this.last = time;
    this.pieces.forEach((p, i) => {
      const near = Math.max(Math.abs(p.x - view.x), Math.abs(p.y - view.y)) < GLINT_MIDDLE * view.hh;
      if (!near || p.r < GLINT_SIZE * view.hh || view.hh > GLINT_WIDEST) {
        this.held[i] = 0;
        return;
      }
      const was = this.held[i]!;
      const held = (this.held[i] = was + dt);
      if (time - this.at[i]! < GLINT_GAP) return;
      // the moment it has rested there long enough, then the strong chords
      const settled = was < GLINT_SETTLE && held >= GLINT_SETTLE;
      if (settled || (held >= GLINT_SETTLE && accent >= GLINT_ACCENT)) {
        this.at[i] = time;
        this.count[i]!++;
      }
    });
  }

  /** where it stands (capture/): plain data */
  save(): GlintState {
    return { held: [...this.held], at: [...this.at], count: [...this.count], last: this.last };
  }

  /** as saved, if saved for as many pieces */
  load(s: GlintState): void {
    if (s.held.length !== this.pieces.length) return;
    this.held = [...s.held];
    this.at = [...s.at];
    this.count = [...s.count];
    this.last = s.last;
  }

  /** per piece two floats into `out`: seconds since its last glint at clock `time` (NEVER if none), how many it has had
   * (the shader picks a new spot on it each time) */
  write(time: number, out: Float32Array): void {
    this.pieces.forEach((_, i) => {
      out[i * 2] = Math.min(NEVER, time - this.at[i]!);
      out[i * 2 + 1] = this.count[i]!;
    });
  }
}
