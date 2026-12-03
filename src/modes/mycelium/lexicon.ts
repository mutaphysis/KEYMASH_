// MYCELIUM_'s words: what a text says about its forest, read once. Every feature that reacts to words asks here
// instead of keeping a regular expression of its own, so one word never means two things and conflicts are settled
// in one place (readClimate decides what wins: a "winter storm" snows, it doesn't rain). Pure and DOM-free, total for
// any text (emoji, lone surrogates, NUL).
//
// The lexicon only says what is named. Which effect wins when a text names two that pull apart is readClimate's job.
// Its rules (climate.ts implements them; keep the two in step), each with its reason:
// - Time of day: the effect named most often wins, a tie goes to the darker one (night, dusk, morning, noon). A text
//   naming the night means it as a mood; "from morning to night" ends in the dark.
// - Night beats sun: by night the sun words only keep the sky clear (no clouds, no fog), the moon gives the light.
//   Dusk keeps the sun but low and warm; morning too, but paler.
// - Weather beats sun: cloud, fog, rain, storm or snow named, the sun is all but out (19 did so). "Sunny with
//   showers" is a showery day; naming bad weather is the more particular wish.
// - Rain or snow: snow, when snow, cold or winter is named or the season is winter; rain otherwise. A storm is rain or
//   snow by the same rule, harder and with strong gusts. So a "winter storm" and a "cold rain" both snow: the climate
//   has room for one kind of fall at a time (Climate.rain, Climate.snow).
// - Fog and clear: a fog word beats clear, since "clear" and "klar" say "obviously" far more often than they describe
//   the sky ("alles klar"). Morning alone brings fog (20) unless clear, sun or noon is named.
// - Seasons: a season word sets the season (it is random per text otherwise; integration.md, section 8); snow, cold
//   and winter weather bring winter (17), and so does Christmas (its carols play while the year is in winter). Several seasons named: the one named most often, a tie goes to the later
//   one in the year. Spring has no crown of its own: it reads as fresh summer green.
//
// How a word is found: the text is lower-cased with umlauts and ß spelled out (Nässe and naesse, weiß and weiss are
// one word) and emoji stripped of their variation selectors, then every entry is looked up at every position. A
// longer entry covering a shorter one hides it (Weihnacht is Christmas, not night; sunrise is morning, not sun), and
// HIDDEN lists words that do nothing but hide what they hold (Monday is no moon, Nachtisch no night).

/** what words can ask of the forest */
export type Effect =
  | 'night'
  | 'dusk'
  | 'morning'
  | 'noon'
  | 'sun'
  | 'cloud'
  | 'fog'
  | 'clear'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'cold'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'winter'
  | 'christmas';

/** the effects a text names, and how often (a word repeated counts more, up to a point) */
export interface Words {
  has(e: Effect): boolean;
  /** 0 not named … 1 named often: half once, three quarters twice, and so on */
  strength(e: Effect): number;
  /** every effect named and how many times, for tests and debugging */
  readonly named: ReadonlyMap<Effect, number>;
}

/** one entry of the lexicon: a word in any language the app speaks (lower case), or an emoji, and its effect.
 * `start`: counts where a word starts (Mondlicht, darkness) but not inside one; `whole`: only as a whole word (owl,
 * not bowl); neither: anywhere (Vollmondnacht, tonight). Emoji count anywhere */
export interface Entry {
  word: string;
  effect: Effect;
  match?: 'start' | 'whole';
}

/** an effect's words by how they match (Entry), and its emoji */
interface Row {
  any?: string[];
  start?: string[];
  whole?: string[];
  emoji?: string[];
}

// Collected from the feature branches (11 night, 12 rain, 17 snow, 19 sunflecks, 20 ground fog; 03's rays read no
// words), English and German. A word that is short or common inside other words matches only at a word's start or
// only whole; the comment over its list names what that keeps out. "white" and "weiß" are left out: a white birch
// isn't snow.
const TABLE: Record<Effect, Row> = {
  night: {
    any: ['nacht', 'moon', 'dunkel', 'vollmond', 'halbmond', 'neumond'],
    // knight, fortnight; almond, Edmond; stark, start; western, sternum; bowl, howl; Beule, Keule
    start: ['night', 'tonight', 'midnight', 'goodnight', 'dark', 'mond', 'starlight', 'starlit', 'starry', 'sternen', 'sternschnuppe'],
    whole: ['star', 'stars', 'stern', 'sterne', 'owl', 'owls', 'eule', 'eulen'],
    emoji: ['🌙', '🌛', '🌜', '🌕', '🌑', '⭐', '🦉', '🌃', '🌌'],
  },
  dusk: {
    any: ['twilight', 'abend', 'dämmer', 'sunset', 'sundown', 'sonnenuntergang'],
    start: ['dusk', 'evening'],
    emoji: ['🌆', '🌇'],
  },
  morning: {
    // Morgendämmerung is dawn, not dusk
    any: ['morgen', 'morgendämmer', 'sunrise', 'sonnenaufgang'],
    start: ['morning', 'dawn'],
    // früher (formerly), Frühstück; Frühling is spring
    whole: ['früh'],
    emoji: ['🌅', '🌄'],
  },
  noon: {
    any: ['noon', 'midday', 'mittag'],
  },
  sun: {
    any: ['sunlight', 'sunlit', 'sonne', 'sonnig', 'lichtung'],
    start: ['sunny', 'sunshine', 'sunbeam', 'glade', 'bright', 'helligkeit'],
    // sunday, sunk, sung, Sonntag; hello, shell (English hell still counts)
    whole: ['sun', 'suns', 'clearing', 'hell', 'helle', 'heller', 'hellen'],
    emoji: ['☀', '🌞', '🌤'],
  },
  cloud: {
    any: ['cloud', 'wolk', 'wölk', 'overcast'],
    start: ['trüb', 'gloom'],
    // greyhound, grausam, Grauen
    whole: ['grey', 'gray', 'grau', 'graue', 'grauer'],
    emoji: ['☁', '🌥'],
  },
  fog: {
    any: ['nebel', 'neblig', 'dunst', 'diesig'],
    start: ['fog'],
    // mistake, mister, mistletoe; hazel
    whole: ['mist', 'mists', 'misty', 'haze', 'hazy'],
    emoji: ['🌫', '🌁'],
  },
  clear: {
    any: ['cloudless', 'wolkenlos'],
    // Klarinette is hidden; clearly isn't the sky
    start: ['klar'],
    whole: ['clear', 'clears', 'cleared', 'clearer', 'heiter'],
  },
  rain: {
    // anregen, aufregen, erregen are hidden
    any: ['regen', 'niesel', 'nass', 'nässe', 'tropf', 'pfütze', 'monsoon', 'downpour', 'wolkenbruch'],
    // train, brain, terrain; Zuschauer
    start: ['rain', 'regn', 'shower', 'schauer', 'drizzl', 'pour', 'drip', 'puddle'],
    // between, sweater, Wetter; Ausguss, Zuckerguss
    whole: ['wet', 'wetness', 'guss', 'güsse'],
    emoji: ['🌧', '☔', '🌦', '💧'],
  },
  storm: {
    any: ['sturm', 'stürm', 'gewitter', 'blizzard'],
    // brainstorm; Donnerstag is hidden
    start: ['storm', 'thunder', 'donner'],
    emoji: ['⛈'],
  },
  snow: {
    any: ['snow', 'schnee', 'flocke', 'blizzard'],
    // cornflakes; a flock of birds is left out, Haferflocken are hidden
    start: ['flake'],
    emoji: ['❄', '☃', '⛄', '🌨'],
  },
  cold: {
    any: ['frost', 'kalt', 'kälte'],
    // scold; police, nice, rice; Reise, heiß, Eisen
    start: ['cold', 'icy', 'iceberg', 'icicle', 'eisig', 'freez', 'frozen', 'frier', 'gefror'],
    whole: ['ice', 'eis'],
  },
  spring: {
    any: ['frühling', 'frühjahr', 'springtime'],
    // springen (to jump), springboard, springs of water
    whole: ['spring'],
    emoji: ['🌷', '🌸'],
  },
  summer: {
    any: ['summer', 'sommer'],
  },
  autumn: {
    any: ['autumn', 'herbst'],
    emoji: ['🍂', '🍁'],
  },
  winter: {
    any: ['winter', 'schlitten'],
    start: ['wintry', 'sleigh'],
    emoji: ['⛷', '🏂'],
  },
  // Advent but not an adventure, Santa but not Santana
  christmas: {
    any: ['christmas', 'weihnacht', 'christkind', 'tannenbaum'],
    start: ['xmas', 'yule', 'nikolaus', 'advents'],
    whole: ['advent', 'santa'],
    emoji: ['🎄', '🎅', '🤶', '🎁'],
  },
};

/** every word and emoji, one entry each */
export const LEXICON: readonly Entry[] = (Object.keys(TABLE) as Effect[]).flatMap((effect) => {
  const t = TABLE[effect];
  return [
    ...(t.any ?? []).map((word): Entry => ({ word, effect })),
    ...(t.start ?? []).map((word): Entry => ({ word, effect, match: 'start' })),
    ...(t.whole ?? []).map((word): Entry => ({ word, effect, match: 'whole' })),
    ...(t.emoji ?? []).map((word): Entry => ({ word, effect })),
  ];
});

/** words that only hide the entries inside them (anywhere in a word): what would otherwise be misread */
export const HIDDEN: readonly string[] = [
  'monday', // mond
  'nachtisch', // nacht (dessert)
  'besonnen', // sonne (level-headed)
  'klarinette', // klar
  'anregen', // regen (to stir)
  'aufregen', // regen (to upset)
  'erregen', // regen (to arouse)
  'abregen', // regen (to calm down)
  'donnerstag', // donner (Thursday)
  'haferflocke', // flocke (oat flakes)
  'grabend', // abend (digging)
];

/** the spelling every lookup sees: composed, lower case, umlauts and ß spelled out, no variation selectors */
function fold(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[äöüß]|\ufe0e|\ufe0f/g, (c) => FOLD[c] ?? '');
}

const FOLD: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** an entry as the trie keeps it; a null effect is a HIDDEN word */
interface End {
  effect: Effect | null;
  match?: 'start' | 'whole';
}

/** a trie over the folded words, by UTF-16 unit: one walk from each position finds every entry starting there */
interface Node {
  next: Map<number, Node>;
  ends: End[];
}

const ROOT: Node = { next: new Map(), ends: [] };

function add(word: string, effect: Effect | null, match?: 'start' | 'whole') {
  const w = fold(word);
  let n = ROOT;
  for (let i = 0; i < w.length; i++) {
    const c = w.charCodeAt(i);
    let m = n.next.get(c);
    if (!m) n.next.set(c, (m = { next: new Map(), ends: [] }));
    n = m;
  }
  n.ends.push({ effect, match });
}

for (const e of LEXICON) add(e.word, e.effect, e.match);
for (const w of HIDDEN) add(w, null);

/** a letter or a mark of one at the sticky index; \b knows only ASCII, so Mondlicht's ö or a Cyrillic word would
 * break it */
const LETTER = /[\p{L}\p{M}]/uy;

function letterAt(s: string, i: number): boolean {
  LETTER.lastIndex = i;
  return LETTER.test(s);
}

/** whether the code point before i is a letter (a pair of surrogates read as one) */
function letterBefore(s: string, i: number): boolean {
  if (i === 0) return false;
  let a = i - 1;
  const lo = s.charCodeAt(a);
  if (lo >= 0xdc00 && lo <= 0xdfff && a > 0) {
    const hi = s.charCodeAt(a - 1);
    if (hi >= 0xd800 && hi <= 0xdbff) a--;
  }
  return letterAt(s, a);
}

/** whether every code point from a up to b is a letter */
function letters(s: string, a: number, b: number): boolean {
  for (let j = a; j < b; j += s.codePointAt(j)! > 0xffff ? 2 : 1) if (!letterAt(s, j)) return false;
  return true;
}

/** whether an entry found from i to j counts there; `starts`: no letter stands before i */
function fits(s: string, j: number, end: End, starts: boolean): boolean {
  return !end.match || (starts && (end.match === 'start' || !letterAt(s, j)));
}

/** the words of a text */
export function readWords(src: string): Words {
  const named = new Map<Effect, number>();
  const s = fold(src);
  // the furthest any match so far reaches: a match ending within it lies inside an earlier, longer one
  let reach = 0;
  // which word a match is in (a run of letters; each emoji its own), and the word each effect was last counted in:
  // a word names an effect once, so Schneeflocke is one snow and "snow snow" two
  let word = 0;
  const counted = new Map<Effect, number>();
  for (let i = 0; i < s.length; i++) {
    let n = ROOT.next.get(s.charCodeAt(i));
    if (!n) continue;
    let starts: boolean | undefined;
    let len = 0;
    let found: Node | undefined;
    for (let j = i + 1; n; j++) {
      if (n.ends.length) {
        starts ??= !letterBefore(s, i);
        for (const end of n.ends) {
          if (!fits(s, j, end, starts)) continue;
          len = j - i;
          found = n;
          break;
        }
      }
      n = j < s.length ? n.next.get(s.charCodeAt(j)) : undefined;
    }
    if (!found || i + len <= reach) continue;
    if (reach === 0 || !letters(s, Math.min(reach - 1, i), i + 1)) word++;
    reach = i + len;
    for (const end of found.ends) {
      if (!end.effect || !fits(s, reach, end, starts!) || counted.get(end.effect) === word) continue;
      counted.set(end.effect, word);
      named.set(end.effect, (named.get(end.effect) ?? 0) + 1);
    }
  }
  return {
    has: (e) => named.has(e),
    strength: (e) => 1 - 0.5 ** (named.get(e) ?? 0),
    named,
  };
}
