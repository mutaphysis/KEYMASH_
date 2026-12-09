// Decodes pictures for decode.ts, off the page's thread; the bitmap moves back (transferred, not copied).
import { serve } from './worker';
import type { DecodeAsk } from './decode';

serve<DecodeAsk, ImageBitmap>(
  ({ blob, options }) => createImageBitmap(blob, options),
  (bitmap) => [bitmap],
);
