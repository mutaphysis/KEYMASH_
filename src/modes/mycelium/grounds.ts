// Reads grounds in a worker (ground.worker.ts), so the stage keeps its frames while the next slice or an edited
// text is read. Where no worker can be had a ground is read here, on the main thread, as before (engine/worker.ts).
import { WorkerCalls } from '../../engine/worker';
import { readGround } from './ground';
import type { Ground } from './ground';
import type { WorldOptions } from './world';

/** a text's ground, asked of the worker (the features are always the world's own: functions don't cross) */
export interface GroundAsk {
  src: string;
  options: Omit<WorldOptions, 'features'>;
}

export class Grounds {
  private calls = new WorkerCalls<GroundAsk, Ground>(
    'mycelium grounds',
    () => new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' }),
    ({ src, options }) => readGround(src, options),
  );

  /** what each ground was asked with (capture/ saves the asks, not the grounds), by its trees: a slice's copy of a
   * ground (render.ts onwardOf spreads it) has the same */
  private asks = new WeakMap<object, GroundAsk>();

  /** the ground of `src` (readGround's), read off the main thread */
  async read(src: string, options: GroundAsk['options'] = {}): Promise<Ground> {
    const ground = await this.calls.call({ src, options });
    this.asks.set(ground.trees, { src, options });
    return ground;
  }

  /** what ground `g` (or a slice's copy of it) was read with */
  askOf(g: Ground): GroundAsk | null {
    return this.asks.get(g.trees) ?? null;
  }
}
