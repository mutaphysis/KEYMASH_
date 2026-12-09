// MYCELIUM_'s grounds, read off the main thread (grounds.ts asks): reading every feature of a forest takes 50–70 ms,
// several frames, and the next slice is read while the forest shown plays. The readers run here unchanged (they are
// pure); the ground goes back as a structured clone.
import { serve } from '../../engine/worker';
import { readGround } from './ground';
import type { Ground } from './ground';
import type { GroundAsk } from './grounds';

serve<GroundAsk, Ground>(({ src, options }) => readGround(src, options));
