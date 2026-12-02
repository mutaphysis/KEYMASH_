// MYCELIUM_ text: status line, demos, cheat sheet, boot.
import { defineMessages } from '../../i18n';
import type { Translation } from '../../i18n';

const en = {
  tagline: 'the forest floor you type',
  emptyToast: 'BARE SOIL? A PAW SCRATCHED SOMETHING IN',
  runHint: 'look at the forest floor',
  ready: 'SOIL READY',
  lines: { one: 'LINE', other: 'LINES' },
  noGl: 'this browser has no WebGL2: the forest stays dark',
  bootLoad: 'soil: {pct}%',
  bootFailed: 'the soil did not arrive ({err}); RUN tries again',
  bootGround: 'forest floor: {m} m wide, humus {cm} cm deep',
  // ---- debug menu (dev builds) ----
  debugMenu: 'debug menu (dev)',
  debugClimate: 'climate',
  debugReset: 'back to the text',
  debugWeather: 'weather',
  debugWeatherText: 'the text’s',
  debugWeatherOwn: 'own',
  debugSnows: 'falls as snow',
  debugSnap: 'at once',
  debugClock: 'clock',
  debugRun: 'the day runs ({day} min)',
  debugSeasons: 'seasons run too ({season} min each; else half a season a journey)',
  debugSpells: 'weather spells',
  debugBuild: 'wet, soak, snow pack build up',
  debugWind: 'wind',
  debugBreeze: 'breeze, gusts',
  debugLayers: 'layers',
  debugView: 'view',
  debugWire: 'wireframe',
  debugJourney: 'journey now',
  // ---- demo names ----
  demoHollow: '🌲 spruce hollow',
  demoHill: '⛰️ mossy hill',
  demoDog: '🐾 dog on the keyboard',
  // ---- cheat sheet ----
  sheetIntro: 'The text shapes the forest floor: the same text always gives the same ground. Drag to look around.',
};

// casual "du", short
const de: Translation<typeof en> = {
  tagline: 'der Waldboden, den du tippst',
  emptyToast: 'NACKTER BODEN? EINE PFOTE HAT GESCHARRT',
  runHint: 'Waldboden anschauen',
  ready: 'BODEN BEREIT',
  lines: { one: 'ZEILE', other: 'ZEILEN' },
  noGl: 'dieser Browser kann kein WebGL2: der Wald bleibt dunkel',
  bootLoad: 'Boden: {pct}%',
  bootFailed: 'der Boden kam nicht an ({err}); RUN versucht es nochmal',
  bootGround: 'Waldboden: {m} m breit, Humus {cm} cm tief',
  debugMenu: 'Debug-Menü (dev)',
  debugClimate: 'Klima',
  debugReset: 'zurück zum Text',
  debugWeather: 'Wetter',
  debugWeatherText: 'vom Text',
  debugWeatherOwn: 'eigenes',
  debugSnows: 'fällt als Schnee',
  debugSnap: 'sofort',
  debugClock: 'Uhr',
  debugRun: 'der Tag läuft ({day} min)',
  debugSeasons: 'Jahreszeiten laufen mit ({season} min je; sonst eine halbe pro Reise)',
  debugSpells: 'Wetterwechsel',
  debugBuild: 'Nässe, Bodenfeuchte, Schnee bauen sich auf',
  debugWind: 'Wind',
  debugBreeze: 'Brise, Böen',
  debugLayers: 'Ebenen',
  debugView: 'Ansicht',
  debugWire: 'Drahtgitter',
  debugJourney: 'Reise jetzt',
  demoHollow: '🌲 Fichtensenke',
  demoHill: '⛰️ Mooshügel',
  demoDog: '🐾 Hund auf der Tastatur',
  sheetIntro: 'Der Text formt den Waldboden: derselbe Text, derselbe Boden. Zieh, um dich umzusehen.',
};

export const { t, tn } = defineMessages(en, de);
