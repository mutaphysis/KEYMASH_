import { expect, test } from 'bun:test';
import { HIDDEN, LEXICON, readWords } from '../src/modes/mycelium/lexicon';

const effects = (src: string) => [...readWords(src).named.keys()].sort();

test('every entry names its effect in a sentence, whatever its case', () => {
  for (const { word, effect } of LEXICON) {
    const forms = [word, word[0]!.toUpperCase() + word.slice(1), word.toUpperCase()];
    for (const w of forms) {
      const words = readWords(`under the ${w}, among the roots`);
      if (!words.has(effect)) throw new Error(`${w} should name ${effect}, named ${[...words.named.keys()]}`);
    }
  }
});

test('the table is lower case, without repeats, and hides nothing it lists', () => {
  const seen = new Set<string>();
  for (const { word, effect } of LEXICON) {
    expect(word).toBe(word.toLowerCase());
    expect(seen.has(`${word} ${effect}`)).toBe(false);
    seen.add(`${word} ${effect}`);
  }
  for (const w of HIDDEN) expect(effects(w)).toEqual([]);
});

test('words that only look like an entry name nothing', () => {
  const misreads = [
    'hello',
    'an adventure',
    'Santana',
    'a shell',
    'on sunday',
    'sung, sunk',
    'am Sonntag',
    'besonnen',
    'a white birch',
    'weiß',
    'between',
    'a sweater',
    'das Wetter',
    'start',
    'stark',
    'western',
    'a bowl',
    'howl',
    'Beule',
    'almond',
    'Edmond',
    'on Monday',
    'knight',
    'fortnight',
    'Nachtisch',
    'police',
    'nice',
    'rice',
    'slice',
    'eine Reise',
    'heiß',
    'HEISS',
    'Eisen',
    'scold',
    'brainstorm',
    'a train',
    'terrain',
    'drain',
    'Donnerstag',
    'Zuschauer',
    'aufregend',
    'anregen',
    'Zuckerguss',
    'mistake',
    'mister',
    'hazel',
    'greyhound',
    'grausam',
    'clearly',
    'Klarinette',
    'cornflakes',
    'a flock of birds',
    'Haferflocken',
    'springboard',
    'springen',
    'grabend',
  ];
  for (const src of misreads) if (effects(src).length) throw new Error(`${src} should name nothing, named ${effects(src)}`);
});

test('word starts are found in any script, not just ASCII', () => {
  expect(effects('Mondlicht')).toEqual(['night']);
  expect(effects('Vollmondnacht')).toEqual(['night']);
  expect(effects('🌲mond')).toEqual(['night']);
  expect(effects('-ice-')).toEqual(['cold']);
  // a letter \b doesn't know still joins a word
  expect(effects('Ämond')).toEqual([]);
  expect(effects('жice')).toEqual([]);
  expect(effects('iceж')).toEqual([]);
  expect(effects('éstar')).toEqual([]);
});

test('German spellings: capitalised nouns, umlauts and ß spelled out or decomposed', () => {
  for (const src of ['Nässe', 'NAESSE', 'Pfütze', 'Pfuetze', 'Pfu\u0308tze', 'PFÜTZE', 'es regnet']) expect(effects(src)).toEqual(['rain']);
  for (const src of ['Dämmerung', 'Daemmerung', 'Abendrot', 'Abenddämmerung']) expect(effects(src)).toEqual(['dusk']);
  expect(effects('Morgendämmerung')).toEqual(['morning']);
  for (const src of ['Frühling', 'FRÜHLING', 'Fruehjahr']) expect(effects(src)).toEqual(['spring']);
  expect(effects('bewölkt')).toEqual(['cloud']);
  expect(effects('Schneesturm')).toEqual(['snow', 'storm']);
  expect(effects('eiskalt')).toEqual(['cold']);
});

test('emoji count with and without their variation selector, and inside ZWJ sequences', () => {
  expect(effects('☀')).toEqual(['sun']);
  expect(effects('☀️')).toEqual(['sun']);
  expect(effects('☀︎')).toEqual(['sun']);
  expect(effects('❄️')).toEqual(['snow']);
  expect(effects('🌧️')).toEqual(['rain']);
  expect(effects('🌫️')).toEqual(['fog']);
  expect(effects('🐻‍❄️')).toEqual(['snow']);
  expect(effects('🌙🦉')).toEqual(['night']);
  expect(readWords('🌙🌙🌙').named.get('night')).toBe(3);
  expect(effects('trees🎄')).toEqual(['christmas']);
});

test('Christmas: its words and emoji, English and German', () => {
  for (const s of [
    'Christmas Eve',
    'xmas',
    'Weihnachtsbaum',
    'der Nikolaus',
    'Adventskranz',
    'im Advent',
    'Santa',
    'O Tannenbaum',
    '🎅',
    '🎁',
  ])
    expect(effects(s)).toEqual(['christmas']);
});

test('a longer entry hides the shorter ones inside it', () => {
  expect(effects('Weihnachten')).toEqual(['christmas']);
  expect(effects('sunrise')).toEqual(['morning']);
  expect(effects('sunset')).toEqual(['dusk']);
  expect(effects('Sonnenuntergang')).toEqual(['dusk']);
  expect(effects('wolkenlos')).toEqual(['clear']);
  expect(effects('cloudless')).toEqual(['clear']);
  expect(effects('Wolkenbruch')).toEqual(['rain']);
  expect(effects('Sonnenschein')).toEqual(['sun']);
});

test('each word names an effect once; strength grows with repeats and saturates', () => {
  expect(readWords('snow snow snow').named.get('snow')).toBe(3);
  expect(readWords('Schneeflocke').named.get('snow')).toBe(1);
  expect(readWords('Vollmondnacht').named.get('night')).toBe(1);
  expect(effects('blizzard')).toEqual(['snow', 'storm']);
  expect(effects('a winter storm')).toEqual(['storm', 'winter']);
  const w = readWords('');
  expect(w.named.size).toBe(0);
  expect(w.has('night')).toBe(false);
  expect(w.strength('night')).toBe(0);
  let last = 0;
  for (let n = 1; n <= 60; n++) {
    const s = readWords('night '.repeat(n)).strength('night');
    // past about 50 repeats it is 1 to the last bit
    if (n <= 20) expect(s).toBeGreaterThan(last);
    else expect(s).toBeGreaterThanOrEqual(last);
    expect(s).toBeLessThanOrEqual(1);
    last = s;
  }
  expect(readWords('night').strength('night')).toBe(0.5);
  expect(last).toBeGreaterThan(0.999);
});

test('any text is read without throwing, under 1 ms per 1000 characters', () => {
  const words = LEXICON.map((e) => e.word);
  const unit = () => String.fromCharCode(Math.floor(Math.random() * 0x10000));
  const piece = () => (Math.random() < 0.3 ? words[Math.floor(Math.random() * words.length)]! : unit());
  const random = (n: number, f: () => string) => {
    let s = '';
    while (s.length < n) s += f();
    return s.slice(0, n);
  };
  const texts = [
    '',
    '\0',
    '\0'.repeat(5000),
    '\ud800 lone \udfff',
    '\ud800'.repeat(5000),
    '\udfff\ud800'.repeat(2500),
    'ä'.repeat(5000),
    'ß'.repeat(5000),
    'nacht'.repeat(1000),
    'night '.repeat(833),
    'x'.repeat(5000),
    '☀️'.repeat(2500),
    ...Array.from({ length: 200 }, (_, i) => random(i * 25, unit)),
    ...Array.from({ length: 200 }, (_, i) => random(i * 25, piece)),
  ];
  for (const src of texts) {
    const w = readWords(src);
    for (const [e, n] of w.named) {
      expect(n).toBeGreaterThan(0);
      const s = w.strength(e);
      expect(s > 0 && s <= 1).toBe(true);
    }
  }
  const long = [...texts.filter((t) => t.length >= 4975), ...Array.from({ length: 40 }, () => random(5000, piece))];
  const t0 = performance.now();
  let chars = 0;
  for (let k = 0; k < 3; k++) {
    for (const src of long) {
      readWords(src);
      chars += src.length;
    }
  }
  const perK = (performance.now() - t0) / (chars / 1000);
  expect(perK).toBeLessThan(1);
});
