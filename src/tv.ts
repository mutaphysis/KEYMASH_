// tv.html: MYCELIUM_ on the whole screen, playing by itself, with none of the app around it. Made for the Apple TV
// wrapper (tvos/), whose web view lets sound start without a tap; in a browser the first key or touch unlocks it.
// The text is the clock's: the time of day and the season outside, so the forest on the wall is the hour's. It is
// swapped in while it plays when the hour crosses into another part of the day. ?code=<text> plays that instead.
import './fonts.css';
import './styles/global.css';
import './tv.css';
// dev builds put the mode's debug menu on the stage behind a km-button: defined here as in the app (tv.css hides it)
import './ui/components/button';
import { AudioEngine } from './engine/audio';
import { modeById } from './modes';

/** MYCELIUM_'s words for now: no time word is an afternoon; seasons as the northern year has them (by month);
 * Christmas from the 24th to the 26th of December (carols on the piano) */
export function nowText(d = new Date()): string {
  const h = d.getHours();
  const time = h >= 21 || h < 5 ? 'night' : h < 10 ? 'morning' : h < 14 ? 'noon' : h < 18 ? '' : 'dusk';
  const season = ['winter', 'spring', 'summer', 'autumn'][Math.floor(((d.getMonth() + 1) % 12) / 3)];
  const christmas = d.getMonth() === 11 && d.getDate() >= 24 && d.getDate() <= 26 ? 'christmas' : '';
  return [time, season, christmas].filter(Boolean).join(' ');
}

const mode = modeById('mycelium');
document.documentElement.classList.add(mode.theme);

const audio = new AudioEngine();
audio.init();
// where sound waits for a gesture (a browser), the first one starts it
const unlock = () => audio.init();
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

const code = await mode.load();
// nothing to go back to and nothing to share from here
const player = code.player(audio, { edit() {}, share() {} });
const given = new URLSearchParams(location.search).get('code');
let src = given ?? nowText();
requestAnimationFrame(() => void player.start(src));
addEventListener('resize', () => player.fit());

if (given === null)
  setInterval(() => {
    const now = nowText();
    if (now === src) return;
    src = now;
    player.hotSwap(src);
  }, 60_000);
