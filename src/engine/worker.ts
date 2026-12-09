// Calls into a worker: the page asks (call), the worker answers (serve), one function each way, matched by id. Work
// that would cost the page frames goes there: reading a forest, decoding a picture. Where no worker can be had (it
// isn't made, it fails to load or breaks, an ask can't be cloned) `here` answers on the main thread instead, as it
// would without a worker: slower to come, never missing.

interface Asked<A, R> {
  ask: A;
  resolve: (r: R) => void;
  reject: (e: Error) => void;
}
type Answer<R> = { id: number; answer: R } | { id: number; error: string };

export class WorkerCalls<A, R> {
  /** made at the first call; null once it failed: calls stay here from then on */
  private worker: Worker | null | undefined;
  private asked = new Map<number, Asked<A, R>>();
  private id = 0;

  /** `make` must be `() => new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })` written out where it
   * is used: that is the form Vite bundles the worker from */
  constructor(
    private readonly name: string,
    private readonly make: () => Worker,
    private readonly here: (ask: A) => R | Promise<R>,
  ) {}

  /** the worker's answer to `ask`; `transfer`: what of the ask moves to the worker instead of being copied */
  call(ask: A, transfer: Transferable[] = []): Promise<R> {
    const w = this.made();
    if (!w) return this.answerHere(ask);
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.asked.set(id, { ask, resolve, reject });
      try {
        w.postMessage({ id, ask }, transfer);
      } catch {
        // an ask that can't be cloned: this one is answered here
        this.asked.delete(id);
        this.answerHere(ask).then(resolve, reject);
      }
    });
  }

  private made(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    try {
      const w = this.make();
      w.onmessage = ({ data }: MessageEvent<Answer<R>>) => {
        const a = this.asked.get(data.id);
        if (!a) return;
        this.asked.delete(data.id);
        if ('answer' in data) a.resolve(data.answer);
        else a.reject(new Error(data.error));
      };
      // the worker didn't load (or broke): what it was asked, and everything after, is answered here
      w.onerror = (e) => {
        e.preventDefault();
        console.warn(`${this.name}: no worker, answered on the main thread`);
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
    for (const a of asked) this.answerHere(a.ask).then(a.resolve, a.reject);
  }

  /** settled as a promise: a `here` that throws rejects it, as the worker's error would */
  private answerHere(ask: A): Promise<R> {
    return new Promise((resolve) => resolve(this.here(ask)));
  }
}

/** in the worker: answers every call with `answer`; `transfer` lists what of an answer moves to the page instead of
 * being copied. An answer that throws is the call's error (the page hears of it rather than waits for ever) */
export function serve<A, R>(answer: (ask: A) => R | Promise<R>, transfer?: (r: R) => Transferable[]): void {
  // a worker's global scope (the DOM lib types `self` as a window, whose postMessage wants a target origin)
  const scope = self as unknown as {
    onmessage: ((e: MessageEvent<{ id: number; ask: A }>) => void) | null;
    postMessage(message: Answer<R>, transfer?: Transferable[]): void;
  };
  scope.onmessage = async ({ data: { id, ask } }) => {
    let r: R;
    try {
      r = await answer(ask);
    } catch (e) {
      scope.postMessage({ id, error: e instanceof Error ? (e.stack ?? e.message) : String(e) });
      return;
    }
    scope.postMessage({ id, answer: r }, transfer?.(r) ?? []);
  };
}
