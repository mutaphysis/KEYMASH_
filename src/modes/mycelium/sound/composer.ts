// MYCELIUM_'s piano music, composed as it plays: one bar at a time, from a seed, so the same text and moment always
// play the same music and nothing loops. In the manner of quiet piano records: the left hand breaks the chord in
// eighths or rising quarters (open voicings: root, fifth, ninth, tenth), the right hand plays a short tune that
// comes back varied, the pedal changes with each chord, and phrases breathe at their ends. Pure and DOM-free: it only
// says what to play (beats, MIDI notes, velocities); the music module schedules it on the piano.
//
// A phrase is eight bars over a progression of four chords, twice. Its tune (how much of one: `melody`):
//   0     texture: no tune, now and then a high chord tone floating over the left hand
//   0.5   a sparse tune: long notes, in every other pair of bars, silence between
//   1     a tune: a two-bar motif (A), the same over the next chords a little lower (A'), higher and louder (A''),
//         then a cadence coming to rest on the chord
// Between them a phrase draws which it plays. The mood (season and time of day) picks the mode, the progressions,
// the left hand's pattern, the tempo and the register; a new mood, a new melody amount or a new key are taken at
// the next phrase, so a phrase is never broken off.
import { mulberry32 } from '../../../lang/rng';

export type MoodName = 'summer' | 'autumn' | 'winter' | 'spring' | 'night';

/** what a mood plays: a mode (seven scale steps), its progressions (scale degrees, 0 the tonic), the left hand's
 * patterns (the first likeliest), tempo, where the tune sits (MIDI, its middle), and how loud it plays */
export interface Mood {
  scale: readonly number[];
  progs: readonly (readonly number[])[];
  patterns: readonly Pattern[];
  bpm: readonly [number, number];
  register: number;
  loud: number;
}
type Pattern = 'eighths' | 'eighths2' | 'quarters' | 'halves';

const IONIAN = [0, 2, 4, 5, 7, 9, 11];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];

export const MOODS: Record<MoodName, Mood> = {
  // warm major, flowing eighths (the summer sketch)
  summer: {
    scale: IONIAN,
    progs: [
      [0, 5, 3, 4],
      [0, 4, 5, 3],
      [3, 4, 0, 5],
      [0, 3, 5, 4],
      [5, 3, 0, 4],
    ],
    patterns: ['eighths', 'eighths2', 'quarters'],
    bpm: [64, 70],
    register: 74,
    loud: 0.46,
  },
  // wistful minor, rising quarters (the autumn sketch: i – ♭VI – ♭III – ♭VII)
  autumn: {
    scale: AEOLIAN,
    progs: [
      [0, 5, 2, 6],
      [0, 3, 5, 6],
      [5, 6, 0, 0],
      [0, 6, 5, 6],
      [3, 0, 5, 6],
    ],
    patterns: ['quarters', 'eighths', 'quarters'],
    bpm: [58, 64],
    register: 72,
    loud: 0.44,
  },
  // the year's quietest: minor with dorian's brighter sixth, slow halves and quarters, high and thin
  winter: {
    scale: DORIAN,
    progs: [
      [0, 3, 0, 6],
      [0, 6, 3, 4],
      [5, 3, 0, 6],
    ],
    patterns: ['quarters', 'halves'],
    bpm: [54, 58],
    register: 77,
    loud: 0.38,
  },
  // fresh: lydian's raised fourth (never a chord on it: diminished), eighths, a little faster and higher
  spring: {
    scale: LYDIAN,
    progs: [
      [0, 1, 0, 4],
      [0, 5, 1, 4],
      [5, 1, 0, 4],
    ],
    patterns: ['eighths', 'eighths2'],
    bpm: [68, 74],
    register: 76,
    loud: 0.46,
  },
  // night: low and slow, lydian's float, quarters and halves
  night: {
    scale: LYDIAN,
    progs: [
      [0, 1, 5, 4],
      [0, 5, 1, 0],
      [5, 1, 0, 0],
    ],
    patterns: ['quarters', 'halves'],
    bpm: [50, 56],
    register: 67,
    loud: 0.36,
  },
};

/** a note to play: its beat within the bar (may run past the bar's end: rests are gaps), MIDI note, beats held,
 * velocity 0 … 1, which hand */
export interface Note {
  beat: number;
  midi: number;
  dur: number;
  vel: number;
  hand: 'lh' | 'rh';
}
/** one bar: four beats, stretched (rubato: a phrase's last bar slows); its notes, its pedal, what it plays over */
export interface Bar {
  beats: number;
  bpm: number;
  stretch: number;
  notes: Note[];
  pedal: { beat: number; down: boolean }[];
  chord: string;
  /** where in the phrase: 0 … 7 */
  index: number;
  /** what the phrase plays: 'tune' | 'sparse' | 'texture' */
  kind: PhraseKind;
}
export type PhraseKind = 'tune' | 'sparse' | 'texture';

const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** keys spelled with sharps (as their major scale is): G D A E B F♯; the rest with flats */
const SHARP_KEYS = [7, 2, 9, 4, 11, 6];

/** a motif: two bars of rhythm (beats; a negative one is a rest) and its contour in scale steps between notes */
interface Motif {
  rhythm: number[][];
  steps: number[];
}
const RHYTHMS = [
  [1.5, 0.5, 2],
  [1, 1, 2],
  [2, 1, 1],
  [3, 1],
  [1, 0.5, 0.5, 2],
  [-1, 1, 2],
  [-0.5, 0.5, 1, 2],
  [2, 2],
];
const ENDINGS = [[4], [3, 1], [2, 2], [-1, 3]];
const SPARSE = [[2, 2], [3, 1], [4], [-2, 2], [-1, 3]];

export class Composer {
  private r: () => number;
  /** the key: its tonic, 0 C … 11 B */
  key: number;
  mood: MoodName;
  /** 0 texture … 1 a tune, taken at the next phrase */
  melody: number;
  private live: { mood: Mood; bpm: number; prog: readonly number[]; pattern: Pattern; kind: PhraseKind; motif: Motif } | null = null;
  private bar = 0;
  private motif: Motif | null = null;
  /** the tune's notes for the two bars of a pair (velocity relative), worked out at its first */
  private pending: Note[][] = [[], []];

  constructor(seed: number, mood: MoodName = 'summer', melody = 1, key?: number) {
    this.r = mulberry32(seed >>> 0);
    this.key = key ?? Math.floor(this.r() * 12);
    this.mood = mood;
    this.melody = melody;
  }

  private pick<T>(xs: readonly T[], bias = 0): T {
    // bias > 0 leans toward the list's front (its likeliest)
    const u = Math.pow(this.r(), 1 + bias);
    return xs[Math.min(xs.length - 1, Math.floor(u * xs.length))]!;
  }

  private newMotif(): Motif {
    const rhythm = [this.pick(RHYTHMS), this.pick(this.r() < 0.5 ? RHYTHMS : ENDINGS)];
    const n = rhythm.flat().filter((b) => b > 0).length;
    // mostly steps, now and then a leap, ending where it began or a step off
    const steps = Array.from({ length: Math.max(0, n - 1) }, () => {
      const u = this.r();
      return u < 0.35 ? -1 : u < 0.7 ? 1 : u < 0.8 ? -2 : u < 0.9 ? 2 : u < 0.95 ? 3 : -3;
    });
    return { rhythm, steps };
  }

  /** a variation: one step of the contour turned, the second bar's rhythm now and then redrawn */
  private vary(m: Motif): Motif {
    const steps = [...m.steps];
    if (steps.length) {
      const i = Math.floor(this.r() * steps.length);
      steps[i] = -steps[i]!;
    }
    const rhythm = [m.rhythm[0]!, this.r() < 0.3 ? this.pick(RHYTHMS) : m.rhythm[1]!];
    const n = rhythm.flat().filter((b) => b > 0).length;
    while (steps.length < n - 1) steps.push(this.r() < 0.5 ? 1 : -1);
    steps.length = Math.max(0, n - 1);
    return { rhythm, steps };
  }

  private startPhrase(): void {
    const mood = MOODS[this.mood];
    const u = this.r();
    // how much tune: below 0.25 texture, above 0.75 a tune, between them drawn
    const kind: PhraseKind =
      this.melody >= 0.75
        ? u < 0.85
          ? 'tune'
          : 'sparse'
        : this.melody <= 0.25
          ? u < 0.85
            ? 'texture'
            : 'sparse'
          : u < 0.5
            ? 'sparse'
            : u < 0.75
              ? 'tune'
              : 'texture';
    // a new motif now and then, else the last one varied, so phrases are kin
    this.motif = !this.motif || this.r() < 0.4 ? this.newMotif() : this.vary(this.motif);
    const bpm = mood.bpm[0] + this.r() * (mood.bpm[1] - mood.bpm[0]);
    this.live = { mood, bpm, prog: this.pick(mood.progs, 0.5), pattern: this.pick(mood.patterns, 0.8), kind, motif: this.motif };
  }

  /** scale step s (any integer, 0 the tonic in octave 4 of the key) as MIDI */
  private stepMidi(s: number): number {
    const sc = this.live!.mood.scale;
    const o = Math.floor(s / 7);
    return 60 + this.key + 12 * o + sc[((s % 7) + 7) % 7]!;
  }
  /** the scale step nearest to MIDI note m (below when between) */
  private midiStep(m: number): number {
    let best = 0,
      d = 1e9;
    for (let s = -21; s <= 21; s++) {
      const x = Math.abs(this.stepMidi(s) - m);
      if (x < d) {
        d = x;
        best = s;
      }
    }
    return best;
  }
  /** chord on degree `deg`: its tones as scale steps (root, third, fifth, seventh, ninth) */
  private chordSteps(deg: number): number[] {
    return [0, 2, 4, 6, 8].map((k) => deg + k);
  }
  /** the chord tone (root, third or fifth, else the ninth) nearest to MIDI note m */
  private nearestChordTone(deg: number, m: number, withNinth = false): number {
    // root, third, fifth (and the ninth, a step above the root) as degrees of the scale
    const tones = [0, 2, 4, ...(withNinth ? [1] : [])].map((k) => (deg + k) % 7);
    let best = m,
      d = 1e9;
    for (let s = -21; s <= 28; s++) {
      if (!tones.includes(((s % 7) + 7) % 7)) continue;
      const x = Math.abs(this.stepMidi(s) - m);
      if (x < d) {
        d = x;
        best = this.stepMidi(s);
      }
    }
    return best;
  }

  /** the left hand's voicing of degree `deg`, open and rising: root low (MIDI 34 … 45), its fifth, an octave up its
   * ninth and its third (the tenth); thirds as the mode has them */
  private voicing(deg: number): number[] {
    const [r, third, fifth, , ninth] = this.chordSteps(deg).map((s) => this.stepMidi(s));
    let root = r!;
    while (root > 45) root -= 12;
    while (root < 34) root += 12;
    return [root, root + fifth! - r!, root + ninth! - r!, root + 12 + third! - r!];
  }

  private chordName(deg: number): string {
    const [r, third, fifth] = this.chordSteps(deg).map((s) => this.stepMidi(s));
    const q = (third! - r! + 12) % 12 === 3 ? (fifth! - r! === 6 ? '°' : 'm') : '';
    return this.names()[r! % 12]! + q;
  }

  /** the next bar to play */
  next(): Bar {
    if (this.bar % 8 === 0 || !this.live) this.startPhrase();
    const L = this.live!;
    const index = this.bar % 8;
    this.bar++;
    const deg = L.prog[index % 4]!;
    const v = this.voicing(deg);
    const notes: Note[] = [];
    const end = index === 7;
    const loose = () => (this.r() - 0.5) * 0.03;
    // breath: a phrase's last bar slows and its chord is rolled and held instead of broken
    const stretch = end ? 1.12 : 1;
    const lh = (beat: number, midi: number, dur: number, vel: number) =>
      notes.push({ beat: Math.max(0, beat + loose()), midi, dur, vel: vel * (0.92 + this.r() * 0.12), hand: 'lh' });
    const base = L.mood.loud * 0.72;
    if (end && this.r() < 0.6) v.forEach((m, j) => lh(j * 0.1, m, 4, base * (1 - j * 0.06)));
    else if (L.pattern === 'eighths') [0, 1, 2, 3, 2, 1, 2, 1].forEach((k, j) => lh(j / 2, v[k]!, 0.5, j === 0 ? base * 1.25 : base));
    else if (L.pattern === 'eighths2') [0, 1, 2, 1, 3, 1, 2, 1].forEach((k, j) => lh(j / 2, v[k]!, 0.5, j === 0 ? base * 1.25 : base));
    else if (L.pattern === 'quarters') [0, 1, 2, 3].forEach((k, j) => lh(j, v[k]!, 1, j === 0 ? base * 1.2 : base * 0.95));
    else {
      lh(0, v[0]!, 4, base * 1.2);
      lh(0.02, v[1]!, 4, base);
      lh(2, v[2]!, 2, base * 0.85);
      lh(3, v[3]!, 1, base * 0.8);
    }

    // the right hand
    const reg = L.mood.register;
    const arc = 0.9 + 0.3 * Math.sin((Math.PI * (index + 0.5)) / 8);
    const rh = (beat: number, midi: number, dur: number, vel: number) =>
      notes.push({ beat: Math.max(0, beat + loose() + 0.015), midi, dur, vel: vel * (0.94 + this.r() * 0.1), hand: 'rh' });
    if (L.kind === 'texture') {
      // now and then a high chord tone floating over the hand, sometimes two
      if (this.r() < 0.55) {
        const at = this.pick([0, 1, 1.5, 2, 2.5, 3]);
        const m = this.nearestChordTone(deg, reg + 5 + Math.floor(this.r() * 8), true);
        rh(at, m, 4 - at + 2, L.mood.loud * 0.75);
        if (at <= 2 && this.r() < 0.3) rh(at + 1, this.nearestChordTone(deg, m - 4), 4 - at, L.mood.loud * 0.65);
      }
    } else {
      // the motif's two bars over this pair of chords, worked out at the pair's first bar: A, A' (a step lower), A''
      // (higher and louder), then the cadence
      const pair = Math.floor(index / 2);
      if (index % 2 === 0)
        this.pending =
          L.kind === 'sparse' && pair % 2 === 1
            ? [[], []]
            : this.tunePair(pair, L.prog[index % 4]!, L.prog[(index + 1) % 4]!, end || index === 6);
      const loud = L.mood.loud * arc * (pair === 2 ? 1.18 : 1);
      for (const n of this.pending[index % 2]!) rh(n.beat, n.midi, n.dur, loud * n.vel);
    }

    return {
      beats: 4,
      bpm: L.bpm,
      stretch,
      notes,
      pedal: [
        { beat: 0.03, down: true },
        { beat: 3.92, down: false },
      ],
      chord: this.chordName(deg),
      index,
      kind: L.kind,
    };
  }

  /** the tune over a pair of bars on degrees d0, d1: the motif (or a sparse tune of long notes), starting on a chord
   * tone near the register lifted by the pair (A, A' lower, A'' higher), each note a step of the contour from the
   * last; long notes and the pair's last note rest on the chord under them */
  private tunePair(pair: number, d0: number, d1: number, cadence: boolean): Note[][] {
    const L = this.live!;
    const reg = L.mood.register;
    const rhythm =
      L.kind === 'sparse'
        ? [this.pick(SPARSE), this.pick(SPARSE)]
        : [L.motif.rhythm[0]!, pair === 3 ? this.pick(ENDINGS) : L.motif.rhythm[1]!];
    const lift = [0, -2, 3, 0][pair]!;
    const out: Note[][] = [[], []];
    let s = this.midiStep(this.nearestChordTone(d0, reg + 2 * lift));
    let j = 0;
    const count = rhythm.flat().filter((x) => x > 0).length;
    rhythm.forEach((parts, half) => {
      let beat = 0;
      const deg = half ? d1 : d0;
      for (const len of parts) {
        if (len < 0) {
          beat -= len;
          continue;
        }
        if (j > 0) s += L.motif.steps[(j - 1) % Math.max(1, L.motif.steps.length)] ?? (this.r() < 0.5 ? 1 : -1);
        let m = this.stepMidi(s);
        while (m > reg + 12) m -= 12;
        while (m < reg - 9) m += 12;
        const last = j === count - 1;
        if (len >= 2 || (cadence && last)) m = this.nearestChordTone(deg, m);
        s = this.midiStep(m);
        out[half]!.push({ beat, midi: m, dur: len + (len >= 2 ? 0.5 : 0.1), vel: j === 0 ? 1.06 : 1, hand: 'rh' });
        beat += len;
        j++;
      }
    });
    return out;
  }

  /** note names as the key spells them: by its parent major (G minor is B♭ major's: flats) */
  private names(): string[] {
    const sc = MOODS[this.mood].scale;
    // the mode is the major scale begun on its degree d: its parent major's tonic lies IONIAN[d] below
    const d = IONIAN.findIndex((_, i) => IONIAN.every((_, j) => (IONIAN[(i + j) % 7]! - IONIAN[i]! + 12) % 12 === sc[j]));
    const parent = (this.key - IONIAN[Math.max(0, d)]! + 12) % 12;
    return SHARP_KEYS.includes(parent) ? SHARPS : FLATS;
  }

  /** the key's name */
  get keyName(): string {
    return this.names()[this.key]!;
  }
}
