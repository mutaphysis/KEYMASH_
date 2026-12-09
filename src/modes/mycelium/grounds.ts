// Reads grounds in a worker (ground.worker.ts), so the stage keeps its frames while the next slice or an edited
// text is read. Where no worker can be had (it fails to load, the ground can't be cloned) a ground is read here, on
// the main thread, as before: slower to show, never missing.
import { readGround } from './ground';
import type { Ground } from './ground';
import type { GroundAnswer, GroundAsk } from './ground.worker';

type Options = GroundAsk['options'];

interface Asked {
  src: string;
  options: Options;
  resolve: (g: Ground) => void;
  reject: (e: Error) => void;
}

export class Grounds {
  /** made on the first read; null once it failed: reads stay here from then on */
  private worker: Worker | null | undefined;
  private asked = new Map<number, Asked>();
  private id = 0;

  /** the ground of `src` (readGround's), read off the main thread */
  read(src: string, options: Options = {}): Promise<Ground> {
    const w = this.made();
    if (!w) return here(src, options);
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.asked.set(id, { src, options, resolve, reject });
      try {
        w.postMessage({ id, src, options } satisfies GroundAsk);
      } catch {
        // options that can't be cloned: this one is read here
        this.asked.delete(id);
        here(src, options).then(resolve, reject);
      }
    });
  }

  private made(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    try {
      const w = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<GroundAnswer>) => {
        const a = this.asked.get(data.id);
        if (!a) return;
        this.asked.delete(data.id);
        if ('ground' in data) a.resolve(data.ground);
        else a.reject(new Error(data.error));
      };
      // the worker didn't load (or broke): what it was asked, and everything after, is read here
      w.onerror = (e) => {
        e.preventDefault();
        console.warn('mycelium: no ground worker, grounds are read on the main thread');
        this.fallBack();
      };
      w.onmessageerror = () => this.fallBack();
      this.worker = w;
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    const asked = [...this.asked.values()];
    this.asked.clear();
    for (const a of asked) here(a.src, a.options).then(a.resolve, a.reject);
  }
}

/** read on the main thread, settled as a promise (a reader that throws rejects it, as the worker's would) */
const here = (src: string, options: Options): Promise<Ground> => new Promise((resolve) => resolve(readGround(src, options)));
