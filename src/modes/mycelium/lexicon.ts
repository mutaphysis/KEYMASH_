// MYCELIUM_'s words: what a text says about its forest, read once. Every feature that reacts to words asks here
// instead of keeping a regular expression of its own, so one word never means two things and conflicts are settled
// in one place (readClimate decides what wins: a "winter storm" snows, it doesn't rain). Pure and DOM-free, total for
// any text (emoji, lone surrogates, NUL).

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
  | 'summer'
  | 'autumn'
  | 'winter';

/** the effects a text names, and how often (a word repeated counts more, up to a point) */
export interface Words {
  has(e: Effect): boolean;
  /** 0 not named … 1 named often */
  strength(e: Effect): number;
  /** every effect named, for tests and debugging */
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

/** Phase 0: empty. The lexicon agent fills it from every branch's word list (integration.md, section 2) */
export const LEXICON: readonly Entry[] = [];

/** the words of a text */
export function readWords(src: string): Words {
  const named = new Map<Effect, number>();
  void src;
  return {
    has: (e) => named.has(e),
    strength: (e) => named.get(e) ?? 0,
    named,
  };
}
