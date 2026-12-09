// Decodes pictures in a worker (decode.worker.ts). createImageBitmap is asynchronous everywhere, but Safari still
// decodes on the page's thread: a 0.5 × 1.8 Mpx WebP took 16–25 ms there and cost a frame each time a forest's new
// pictures came in during play; in a worker, none. Without a worker it is decoded here, as before.
import { WorkerCalls } from './worker';

export interface DecodeAsk {
  blob: Blob;
  options: ImageBitmapOptions;
}

const calls = new WorkerCalls<DecodeAsk, ImageBitmap>(
  'decode',
  () => new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' }),
  ({ blob, options }) => createImageBitmap(blob, options),
);

/** `blob` (an encoded picture) decoded, as createImageBitmap(blob, options) would */
export function decode(blob: Blob, options: ImageBitmapOptions = {}): Promise<ImageBitmap> {
  return calls.call({ blob, options });
}
