// MYCELIUM_'s grounds, read off the main thread (grounds.ts asks): reading every feature of a forest takes 50–70 ms,
// several frames, and the next slice is read while the forest shown plays. The readers run here unchanged (they are
// pure); the ground goes back as a structured clone.
import { readGround } from './ground';
import type { Ground } from './ground';
import type { WorldOptions } from './world';

/** what grounds.ts asks: a text's ground (the features are always the world's own: functions don't cross) */
export interface GroundAsk {
  id: number;
  src: string;
  options: Omit<WorldOptions, 'features'>;
}
export type GroundAnswer = { id: number; ground: Ground } | { id: number; error: string };

// a worker's global scope (the DOM lib types `self` as a window, whose postMessage wants a target origin)
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<GroundAsk>) => void) | null;
  postMessage(answer: GroundAnswer): void;
};

scope.onmessage = ({ data: { id, src, options } }) => {
  let answer: GroundAnswer;
  try {
    answer = { id, ground: readGround(src, options) };
  } catch (e) {
    // the readers are total: this is a bug, but the forest asking must hear of it rather than wait for ever
    answer = { id, error: e instanceof Error ? (e.stack ?? e.message) : String(e) };
  }
  scope.postMessage(answer);
};
