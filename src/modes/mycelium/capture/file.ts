// What a capture writes (capture.ts in the page, the dev server's /__capture in scripts/capture/plugin.ts, read back
// by scripts/capture.ts): plain types only, so the scripts import them without the page's code.

/** the PNG text chunk (iTXt) frame.png carries the capture in */
export const CAPTURE_KEY = 'mycelium-capture';
/** where the dev server writes captures, from the repo's root; LATEST in it names the newest */
export const CAPTURE_DIR = 'debug/captures';

/** what was going on as the frame froze: for reading, not restoring (the state is the snapshot) */
export interface CaptureNotes {
  /** what the user wrote about it */
  note: string;
  /** the region marked, in the canvas's pixels: x, y from the top left, width, height; null: the whole frame */
  region: [number, number, number, number] | null;
  when: string;
  /** seconds since the page loaded */
  uptime: number;
  version: string;
  url: string;
  agent: string;
  gpu: string;
  stage: { css: [number, number]; dpr: number; canvas: [number, number]; scene: [number, number]; budget: number };
  reducedMotion: boolean;
  pointer: 'fine' | 'coarse';
  /** the page had focus, was visible */
  focus: boolean;
  visible: boolean;
  director: { phase: string; shot: string; landsIn: number; src: string; slice: number } | null;
  camera: { x: number; y: number; zoom: number; forward: number; viewW: number; viewH: number };
  slices: { current: boolean; age: number; grows: boolean; opacity: number; scale: number; metrics: Record<string, number> }[];
  climate: Record<string, number | boolean> | null;
  debug: { hidden: string[]; wire: boolean; wind: number; pinned: boolean; rates: boolean };
  /** frames per second (smoothed), and the last frames, oldest first: interval ms, dt ms, the frame's own cost ms */
  fps: number;
  frames: [number, number, number][];
  /** the page's last errors and warnings */
  errors: string[];
  /** the layers in drawing order, and those that draw in the region (or the frame): left out, it changes.
   * without-<id>.jpg is region.png with one of those left out (region.png: the region at full size, or with none the
   * whole frame at most 1280 wide, as marked.jpg) */
  layers: string[];
  drawn: string[];
  /** the dev server's: the commit, what was changed and not committed (its diff, if not too large) */
  git?: { commit: string; branch: string; dirty: string[]; diff: string | null };
}

/** frame.png's text chunk: the notes, and the snapshot (snapshot.ts) through codec.ts's encode */
export interface CaptureFile {
  v: 1;
  notes: CaptureNotes;
  state: unknown;
}
