// The MYCELIUM_ cheat sheet: the words the forest listens to (lexicon.ts), each with a picture of the forest it grows.
// `bun scripts/sheet.ts` grows every snippet and renders sheet/<id>.webp; README.md shows them too.
import type { Sheet, SheetCard } from '../types';
import { t } from './messages';
import type { MyceliumMsg } from './messages';

const IMG = import.meta.glob<string>('./sheet/*.webp', { eager: true, query: '?url', import: 'default' });

/** `at`: seconds of the forest's clock, the net grown and the first mushrooms up; `zoom`: the camera's (1: RUN's),
 * close enough that the mushroom the picture centres on (scripts/sheet/shoot.ts) reads at a card's size */
const card = (id: string, code: string, name: MyceliumMsg, zoom = 2.2): SheetCard => ({
  id,
  code,
  name: t(name),
  at: 300,
  zoom,
  img: IMG[`./sheet/${id}.webp`],
});

export const SHEET: Sheet = {
  intro: t('sheetIntro'),
  // CC-BY asks for the work, its author, the licence and what was changed (sound/piano/CREDITS.md)
  credits: [
    { text: t('creditPiano'), href: 'https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html' },
    { text: 'CC BY 3.0', href: 'https://creativecommons.org/licenses/by/3.0/' },
    { text: t('creditChanged') },
  ],
  cards: [
    card('night', 'moonlit night 🌙', 'cardNight'),
    card('dusk', 'dusk 🌇', 'cardDusk'),
    card('morning', 'morning 🌅', 'cardMorning'),
    card('sun', 'sunny glade ☀️', 'cardSun'),
    card('cloud', 'grey clouds ☁️', 'cardCloud'),
    card('fog', 'fog 🌫️', 'cardFog'),
    card('rain', 'rain 🌧️', 'cardRain'),
    card('storm', 'thunderstorm ⛈️', 'cardStorm'),
    card('snow', 'snow ❄️', 'cardSnow'),
    card('spring', 'spring 🌸', 'cardSpring'),
    card('autumn', 'autumn 🍂', 'cardAutumn'),
    card('christmas', 'snowy christmas 🎄', 'cardChristmas'),
  ],
};
