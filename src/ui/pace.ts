/**
 * A frame's dt on the display's rhythm. A frame reaches the screen on a vsync, every 16.67 ms at 60 Hz, but the
 * timestamps a browser hands requestAnimationFrame don't all say so: Chromium's are the vsync's, Firefox's are when
 * its frame tick ran (16 … 18 ms apart), Safari's are rounded to whole ms (16, 17, 17, …). Moving things by that dt
 * moves them a few per cent too far one frame and too short the next: a camera pan shimmers. So a dt close to a
 * whole number of display frames becomes that many display frames; anything else (a long stall, a page that was
 * away, a display whose refresh varies) stays as it came. What the snapping gains or loses against real time is fed
 * back a little a frame, so the clock never drifts.
 */

/** intervals the display's frame is worked out from (about two seconds at 60 Hz) */
const WINDOW = 120;
/** how far (a share of a frame) a dt may lie from a whole number of frames and still be snapped to it */
const SNAP = 0.25;
/** the most frames a dt is snapped to: a longer gap is no rhythm */
const MOST = 4;
/** the share of the gap between real and paced time given back each frame */
const FEEDBACK = 0.05;
/** a gap this long (ms) between two frames: the page was away, the rhythm starts again */
const GAP = 500;
/** this many frames in a row off the display's frame: it changed (60 to 120 Hz, another screen), learnt again */
const OFF = 30;

export class FramePace {
  /** the display's frame as last worked out (ms), 0 until there is one */
  interval = 0;
  /** the last dt handed out (ms) */
  dt = 0;
  private last = -1;
  private recent: number[] = [];
  /** real time minus paced time, since the rhythm started (ms) */
  private behind = 0;
  /** frames in a row whose interval wasn't near the display's frame */
  private off = 0;

  /** a new run: its first frame starts the rhythm again (the time since the last run is no frame) */
  reset(): void {
    this.last = -1;
    this.recent = [];
    this.interval = 0;
    this.behind = 0;
    this.off = 0;
  }

  /** the dt (ms) of a frame stamped `now` (requestAnimationFrame's timestamp): 0 for the first */
  step(now: number): number {
    const raw = this.last < 0 ? 0 : now - this.last;
    this.last = now;
    if (raw <= 0 || raw >= GAP) {
      this.recent = [];
      this.interval = 0;
      this.behind = 0;
      this.off = 0;
      return (this.dt = Math.max(0, Math.min(raw, GAP)));
    }
    this.learn(raw);
    const f = this.interval;
    let dt = raw;
    if (f > 0) {
      const k = Math.round(raw / f);
      if (k >= 1 && k <= MOST && Math.abs(raw - k * f) <= SNAP * f) dt = k * f;
    }
    this.behind += raw - dt;
    const back = this.behind * FEEDBACK;
    this.behind -= back;
    return (this.dt = Math.max(0, dt + back));
  }

  /** the display's frame: the mean of the recent intervals near one frame (a dropped frame's isn't one) */
  private learn(raw: number): void {
    const r = this.recent;
    let f = this.interval;
    if (f > 0 && Math.abs(raw - f) > SNAP * f) {
      if (++this.off < OFF) return;
      // a new rhythm: learnt from here
      r.length = 0;
      f = this.interval = 0;
    }
    this.off = 0;
    r.push(raw);
    if (r.length > WINDOW) r.shift();
    if (!f && r.length < 8) return;
    // the first estimate: the median of the first few, then the mean of those close to it
    const mid = f || [...r].sort((a, b) => a - b)[r.length >> 1]!;
    const near = r.filter((x) => Math.abs(x - mid) <= SNAP * mid);
    this.interval = near.reduce((s, x) => s + x, 0) / near.length;
  }
}
