// MYCELIUM_'s code, loaded on first use (index.ts has what the shell needs up front).
import type { ModeCode } from '../types';
import { fetchAssets } from './assets';
import { PIANO_BYTES, loadPiano } from './sound/music';
import { cricketTextures } from './sound/crickets';
import { rainTextures } from './sound/rain';
import { windTextures } from './sound/wind';
import { ForestPlayer } from './player';
import { Spores } from './backdrop';
import { DEMOS } from './demos';
import { SHEET } from './sheet';
import { t, tn } from './messages';

/** the key bar: emoji the forest listens to (lexicon.ts), the cheat sheet's words */
const KEYS = ['🌙', '🌅', '🌇', '☀️', '☁️', '🌫️', '🌧️', '⛈️', '❄️', '🌸', '🍂', '🎄'];

// the mode was picked: the pictures download while the user types, then the piano (it doesn't hold up RUN: the music
// comes in when it is here); a failure is retried at RUN. One count of bytes for the bar under the header
const parts = { pictures: [0, 0], piano: [0, PIANO_BYTES] };
const listeners = new Set<(loaded: number, total: number) => void>();
const tell = () => {
  const p = Object.values(parts);
  for (const l of listeners)
    l(
      p.reduce((s, [n]) => s + n!, 0),
      p.reduce((s, [, t]) => s + t!, 0),
    );
};
const count = (part: keyof typeof parts) => (n: number, total: number) => {
  parts[part] = [n, total];
  tell();
};
/** a part that is here counts as all there, whatever its bytes added up to (a size in a manifest gone stale would
 * keep the bar up for good); one that failed too: the bar goes, RUN tries again */
const settle = (part: keyof typeof parts) => () => count(part)(parts[part][1]!, parts[part][1]!);
void fetchAssets(count('pictures'))
  .then(settle('pictures'), settle('pictures'))
  .then(() => loadPiano(count('piano')))
  .then(settle('piano'), settle('piano'));
// the wind's, the rain's and the crickets' textures are made, not fetched: in a quiet moment while the user types,
// not as the forest starts
const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
idle(() => {
  windTextures();
  rainTextures();
  cricketTextures();
});

export const mode: ModeCode = {
  emptyToast: t('emptyToast'),
  runHint: t('runHint'),
  typing: 'lounge',
  demos: DEMOS,
  keys: KEYS,
  codeview: false,
  sheet: SHEET,
  backdrop: () => new Spores(),
  status(src) {
    const n = src.split('\n').filter((l) => l.trim()).length;
    return { ok: t('ready'), count: n, unit: tn('lines', n) };
  },
  player: (audio, host) => new ForestPlayer(audio, host),
  loading(listen) {
    listeners.add(listen);
    tell();
    return () => listeners.delete(listen);
  },
};
