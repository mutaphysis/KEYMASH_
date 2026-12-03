// MYCELIUM_'s piano music, composed as it plays: one bar at a time, from a seed, so the same text and moment always
// play the same music and nothing loops. In the manner of quiet piano records: the left hand breaks open chords
// (root, fifth, ninth, tenth), the right hand plays a short tune that comes back varied, the pedal changes with each
// chord, and phrases breathe at their ends. Pure and DOM-free: it only says what to play (beats, MIDI notes,
// velocities); the music module schedules it on the piano.
//
// The music changes on three scales, so it never sits still for long:
//   bar      the left hand's figure is redrawn now and then within its family (eighths rising further, turning
//            back, a syncopated pulse), a passing note in the bass leads into the next chord, voicings change colour
//   phrase   eight bars over four chords, twice; the tune: a two-bar motif (A), the same a step lower (A'), higher
//            and louder (A''), then a cadence
//   song     four phrases, A A B A: B its own progression, its own figure, its own motif, higher; the last A the
//            first one varied. Then a new song, new material in the same key
// The season picks the mode, the progressions, the figures, the tempo and the register; night, apart from it, makes
// any season slower, lower, softer, its figures calmer and its tune's notes longer: a summer night, a winter night.
// A new season or time of day is taken at the next phrase, so a phrase is never broken off.
import { mulberry32 } from '../../../lang/rng';

export type Season = 'summer' | 'autumn' | 'winter' | 'spring';

/** the left hand's figures: a family of patterns, one redrawn now and then within a phrase */
type Family = 'flow' | 'rise' | 'pulse' | 'roll';

/** what a season plays: a mode (seven scale steps), its progressions (scale degrees, 0 the tonic), how likely each
 * left-hand family is, tempo, where the tune sits (MIDI, its middle), how loud it plays, its energy (0 … 1: livelier
 * rhythms in the tune, its high pair doubled a third below) and how its tunes lean (0 as likely down as up, 1 they
 * climb) */
export interface Mood {
  scale: readonly number[];
  progs: readonly (readonly number[])[];
  families: Readonly<Record<Family, number>>;
  bpm: readonly [number, number];
  register: number;
  loud: number;
  energy: number;
  climb: number;
}

const IONIAN = [0, 2, 4, 5, 7, 9, 11];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

export const MOODS: Record<Season, Mood> = {
  // warm major, flowing eighths (the lab's summer sketch)
  summer: {
    scale: IONIAN,
    progs: [
      [0, 5, 3, 4],
      [0, 4, 5, 3],
      [3, 4, 0, 5],
      [0, 3, 5, 4],
      [5, 3, 0, 4],
      [3, 0, 4, 5],
    ],
    families: { flow: 0.55, rise: 0.15, pulse: 0.28, roll: 0.02 },
    bpm: [68, 74],
    register: 75,
    loud: 0.46,
    energy: 0.6,
    climb: 0.15,
  },
  // wistful minor, rising quarters (the lab's autumn sketch: i – ♭VI – ♭III – ♭VII)
  autumn: {
    scale: AEOLIAN,
    progs: [
      [0, 5, 2, 6],
      [0, 3, 5, 6],
      [5, 6, 0, 0],
      [0, 6, 5, 6],
      [3, 0, 5, 6],
      [5, 2, 6, 0],
    ],
    families: { rise: 0.5, flow: 0.3, pulse: 0.1, roll: 0.1 },
    bpm: [58, 64],
    register: 72,
    loud: 0.44,
    energy: 0.3,
    climb: 0,
  },
  // the year's quietest: minor with dorian's brighter sixth, slower, higher and thinner
  winter: {
    scale: DORIAN,
    progs: [
      [0, 3, 0, 6],
      [0, 6, 3, 4],
      [5, 3, 0, 6],
      [3, 6, 0, 0],
    ],
    families: { rise: 0.45, roll: 0.3, flow: 0.2, pulse: 0.05 },
    bpm: [54, 60],
    register: 77,
    loud: 0.38,
    energy: 0.1,
    climb: 0,
  },
  // growth: bright major on I, IV and V (no minor vi: lydian's minor chords sounded sad), tunes that climb,
  // eighths and the pulse, the quickest and highest
  spring: {
    scale: IONIAN,
    progs: [
      [0, 3, 4, 0],
      [0, 4, 3, 4],
      [3, 4, 0, 0],
      [0, 1, 3, 4],
      [3, 0, 4, 4],
    ],
    families: { flow: 0.5, pulse: 0.4, rise: 0.1, roll: 0 },
    bpm: [70, 76],
    register: 77,
    loud: 0.46,
    energy: 0.75,
    climb: 0.45,
  },
};

/** how night changes any season: tempo, the tune's register (semitones), loudness, and the left hand's families
 * leaning to the calm ones */
const NIGHT = { bpm: 0.86, register: -5, loud: 0.8, calm: 0.7 };

/** a note to play: its beat within the bar (rests are gaps), MIDI note, beats held, velocity 0 … 1, which hand */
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
  /** its chord's root, third, fifth, seventh and ninth (MIDI, about octave 4) */
  tones: number[];
  /** where in the phrase: 0 … 7 */
  index: number;
  /** which section of the song: A, B, or the last A varied (A2) */
  section: 'A' | 'B' | 'A2';
  /** the left hand's family this phrase */
  family: Family;
}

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
/** a lively tune's: more eighths */
const LIVELY = [
  [0.5, 0.5, 1, 2],
  [1, 0.5, 0.5, 1, 1],
  [0.5, 1, 0.5, 2],
  [1.5, 0.5, 1, 1],
  [-0.5, 0.5, 0.5, 0.5, 2],
];
/** a night's tune: fewer, longer notes */
const CALM_RHYTHMS = [[3, 1], [2, 2], [-1, 1, 2], [1.5, 0.5, 2], [4], [-1, 3]];
const ENDINGS = [[4], [3, 1], [2, 2], [-1, 3]];

/**
 * The left hand's figures, by family: indices into the bar's voicing (low to high: root, fifth, ninth, tenth, and a
 * fifth tone on top, the fifth an octave up), as eighths, quarters or placed notes. Within a phrase a bar keeps its
 * figure or now and then takes another of the family.
 */
const FIGURES: Record<Family, { at: number; k: number; dur: number }[][]> = {
  flow: [
    [0, 1, 2, 3, 2, 1, 2, 1].map((k, j) => ({ at: j / 2, k, dur: 0.5 })),
    [0, 1, 2, 1, 3, 1, 2, 1].map((k, j) => ({ at: j / 2, k, dur: 0.5 })),
    [0, 1, 2, 3, 4, 3, 2, 1].map((k, j) => ({ at: j / 2, k, dur: 0.5 })),
    [0, 2, 1, 3, 2, 4, 3, 2].map((k, j) => ({ at: j / 2, k, dur: 0.5 })),
  ],
  rise: [
    [0, 1, 2, 3].map((k, j) => ({ at: j, k, dur: 1 })),
    [0, 1, 3, 2].map((k, j) => ({ at: j, k, dur: 1 })),
    [0, 2, 3, 4].map((k, j) => ({ at: j, k, dur: 1 })),
    [
      { at: 0, k: 0, dur: 2 },
      { at: 1, k: 1, dur: 1 },
      { at: 1.5, k: 2, dur: 2.5 },
      { at: 3, k: 3, dur: 1 },
    ],
  ],
  // the bass held, two tones above it on the off-beats
  pulse: [
    [
      { at: 0, k: 0, dur: 2 },
      { at: 0.5, k: 2, dur: 0.5 },
      { at: 0.5, k: 3, dur: 0.5 },
      { at: 1.5, k: 2, dur: 0.5 },
      { at: 1.5, k: 3, dur: 0.5 },
      { at: 2, k: 1, dur: 2 },
      { at: 2.5, k: 2, dur: 0.5 },
      { at: 2.5, k: 3, dur: 1 },
    ],
    [
      { at: 0, k: 0, dur: 3 },
      { at: 1, k: 1, dur: 1 },
      { at: 1.5, k: 3, dur: 1 },
      { at: 2.5, k: 2, dur: 1 },
      { at: 3, k: 4, dur: 1 },
    ],
  ],
  // a rolled chord, the bass again on three
  roll: [
    [
      { at: 0, k: 0, dur: 4 },
      { at: 0.1, k: 1, dur: 4 },
      { at: 0.2, k: 2, dur: 4 },
      { at: 0.3, k: 3, dur: 4 },
      { at: 2, k: 0, dur: 2 },
      { at: 2.5, k: 1, dur: 1.5 },
    ],
    [
      { at: 0, k: 0, dur: 4 },
      { at: 0.12, k: 1, dur: 4 },
      { at: 0.24, k: 3, dur: 4 },
      { at: 3, k: 2, dur: 1 },
    ],
  ],
};

/** a section's material: its progression, its left-hand family, its motif, how much higher its tune sits */
interface Material {
  prog: readonly number[];
  family: Family;
  motif: Motif;
  lift: number;
}

export class Composer {
  private r: () => number;
  /** the key: its tonic, 0 C … 11 B */
  key: number;
  season: Season;
  /** 0 day … 1 night; taken at the next phrase */
  night: number;
  private live: { mood: Mood; bpm: number; night: number; section: Bar['section']; m: Material } | null = null;
  private song: { A: Material; B: Material; bpm: number } | null = null;
  private phrase = 0;
  private bar = 0;
  private figure = 0;
  /** the tune's notes for the two bars of a pair (velocity relative), worked out at its first */
  private pending: Note[][] = [[], []];
  /** a bar worked out before its turn (peek: a bridge into this piece needs its first chord) */
  private ahead: Bar | null = null;

  constructor(seed: number, season: Season = 'summer', night = 0, key?: number) {
    this.r = mulberry32(seed >>> 0);
    this.key = key ?? Math.floor(this.r() * 12);
    this.season = season;
    this.night = night;
  }

  private pick<T>(xs: readonly T[], bias = 0): T {
    // bias > 0 leans toward the list's front (its likeliest)
    const u = Math.pow(this.r(), 1 + bias);
    return xs[Math.min(xs.length - 1, Math.floor(u * xs.length))]!;
  }

  /** a family drawn by the season's weights, night leaning to the calm ones; never `not` */
  private family(mood: Mood, night: number, not?: Family): Family {
    const w = { ...mood.families };
    w.rise += night * NIGHT.calm * 0.5;
    w.roll += night * NIGHT.calm * 0.5;
    w.flow *= 1 - night * NIGHT.calm;
    w.pulse *= 1 - night * NIGHT.calm;
    if (not) w[not] = 0;
    const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
    let u = this.r() * total;
    for (const [f, x] of Object.entries(w) as [Family, number][]) if ((u -= x) <= 0) return f;
    return 'rise';
  }

  /** a motif: its rhythm from the calm pool at night, from the lively one as likely as the mood's energy, its
   * contour mostly steps, now and then a leap, leaning upward as the mood climbs */
  private newMotif(mood: Mood, night: number): Motif {
    const energy = mood.energy * (1 - night);
    const pool = () => (night > 0.5 ? CALM_RHYTHMS : this.r() < energy ? LIVELY : RHYTHMS);
    const rhythm = [this.pick(pool()), this.pick(this.r() < 0.5 ? pool() : ENDINGS)];
    const n = rhythm.flat().filter((b) => b > 0).length;
    const up = 0.5 + mood.climb * 0.5;
    const steps = Array.from({ length: Math.max(0, n - 1) }, () => {
      const dir = this.r() < up ? 1 : -1;
      const u = this.r();
      return dir * (u < 0.7 ? 1 : u < 0.9 ? 2 : 3);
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
    const rhythm = [m.rhythm[0]!, this.r() < 0.35 ? this.pick(RHYTHMS) : m.rhythm[1]!];
    const n = rhythm.flat().filter((b) => b > 0).length;
    while (steps.length < n - 1) steps.push(this.r() < 0.5 ? 1 : -1);
    steps.length = Math.max(0, n - 1);
    return { rhythm, steps };
  }

  private startPhrase(): void {
    const mood = MOODS[this.season];
    const night = Math.max(0, Math.min(1, this.night));
    const at = this.phrase % 4;
    if (at === 0 || !this.song) {
      // a new song: A's material, and B's apart from it (another progression, another family, its own motif, higher)
      const prog = this.pick(mood.progs, 0.3);
      const A: Material = { prog, family: this.family(mood, night), motif: this.newMotif(mood, night), lift: 0 };
      const others = mood.progs.filter((p) => p !== prog);
      const B: Material = {
        prog: this.pick(others),
        family: this.family(mood, night, A.family),
        motif: this.newMotif(mood, night),
        lift: 3,
      };
      this.song = { A, B, bpm: mood.bpm[0] + this.r() * (mood.bpm[1] - mood.bpm[0]) };
    }
    const S = this.song;
    // A A B A, the last A varied: its motif turned a little, its figure perhaps of another family
    const section: Bar['section'] = at === 2 ? 'B' : at === 3 ? 'A2' : 'A';
    const m =
      section === 'B'
        ? S.B
        : section === 'A2'
          ? { ...S.A, motif: this.vary(S.A.motif), family: this.r() < 0.4 ? this.family(mood, night) : S.A.family }
          : S.A;
    // night came on since the song began: a busy family calms down
    const family = night > 0.5 && (m.family === 'flow' || m.family === 'pulse') && this.r() < night ? this.family(mood, night) : m.family;
    // the song's tempo, drifting a little per phrase (a jump between phrases is heard)
    const bpm = S.bpm * (0.99 + this.r() * 0.02) * (1 - (1 - NIGHT.bpm) * night);
    this.live = { mood, bpm, night, section, m: { ...m, family } };
    this.figure = 0;
    this.phrase++;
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
    for (let s = -28; s <= 28; s++) {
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
    for (let s = -28; s <= 28; s++) {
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
   * ninth and its third (the tenth), the fifth an octave up on top; `colour` swaps the ninth for the seventh */
  private voicing(deg: number, colour: boolean): number[] {
    const [r, third, fifth, seventh, ninth] = this.chordSteps(deg).map((s) => this.stepMidi(s));
    let root = r!;
    while (root > 45) root -= 12;
    while (root < 34) root += 12;
    const k = root - r!;
    return [root, fifth! + k, (colour ? seventh! : ninth!) + k, third! + k + 12, fifth! + k + 12];
  }

  private chordName(deg: number): string {
    const [r, third, fifth] = this.chordSteps(deg).map((s) => this.stepMidi(s));
    const q = (third! - r! + 12) % 12 === 3 ? (fifth! - r! === 6 ? '°' : 'm') : '';
    return this.names()[r! % 12]! + q;
  }

  /** the tempo it plays at (the phrase's, before the first: its season's middle) */
  get tempo(): number {
    const m = MOODS[this.season];
    return this.live?.bpm ?? ((m.bpm[0] + m.bpm[1]) / 2) * (1 - (1 - NIGHT.bpm) * this.night);
  }

  /** the next bar to play */
  next(): Bar {
    const bar = this.ahead ?? this.compose();
    this.ahead = null;
    return bar;
  }

  /** the next bar, without playing it: next() gives the same one */
  peek(): Bar {
    return (this.ahead ??= this.compose());
  }

  private compose(): Bar {
    if (this.bar % 8 === 0 || !this.live) this.startPhrase();
    const L = this.live!;
    const index = this.bar % 8;
    this.bar++;
    const prog = L.m.prog;
    const deg = prog[index % 4]!;
    const nextDeg = prog[(index + 1) % 4]!;
    const notes: Note[] = [];
    const end = index === 7;
    const loud = L.mood.loud * (1 - (1 - NIGHT.loud) * L.night) * (L.section === 'B' ? 1.08 : 1);
    const loose = () => (this.r() - 0.5) * 0.03;
    // breath: a phrase's last bar slows
    const stretch = end ? 1.12 : 1;

    // the left hand: the bar's figure, kept or now and then redrawn within the family
    const lh = (beat: number, midi: number, dur: number, vel: number) =>
      notes.push({ beat: Math.max(0, beat + loose()), midi, dur, vel: vel * (0.92 + this.r() * 0.12), hand: 'lh' });
    const figs = FIGURES[L.m.family];
    if (index > 0 && this.r() < 0.3) this.figure = Math.floor(this.r() * figs.length);
    const v = this.voicing(deg, this.r() < 0.25);
    const base = loud * 0.72;
    if (end && this.r() < 0.6) {
      // the phrase's end: the chord rolled and held
      v.slice(0, 4).forEach((m, j) => lh(j * 0.1, m, 4, base * (1 - j * 0.06)));
    } else {
      const fig = figs[this.figure % figs.length]!;
      fig.forEach((n, j) => lh(n.at, v[n.k]!, n.dur, j === 0 ? base * 1.25 : base));
      // a passing note in the bass, a scale step from the next chord's root, on the bar's last half beat
      const rootStep = this.midiStep(v[0]!);
      const nextRoot = this.midiStep(this.voicing(nextDeg, false)[0]!);
      const gap = nextRoot - rootStep;
      if (Math.abs(gap) >= 2 && Math.abs(gap) <= 4 && this.r() < 0.35) {
        const pass = this.stepMidi(nextRoot - Math.sign(gap));
        for (let i = notes.length - 1; i >= 0; i--) if (notes[i]!.hand === 'lh' && notes[i]!.beat >= 3.4) notes.splice(i, 1);
        lh(3.5, pass, 0.5, base * 0.9);
      }
    }
    // a section's first bar: the bass doubled an octave down, deep and soft
    if (index === 0 && v[0]! - 12 >= 28 && this.r() < 0.6) lh(0, v[0]! - 12, 4, base * 0.8);

    // the right hand: the motif's two bars over this pair of chords, worked out at the pair's first bar: A, A' (a step
    // lower), A'' (higher and louder), then the cadence
    const arc = 0.9 + 0.3 * Math.sin((Math.PI * (index + 0.5)) / 8);
    const rh = (beat: number, midi: number, dur: number, vel: number) =>
      notes.push({ beat: Math.max(0, beat + loose() + 0.015), midi, dur, vel: vel * (0.94 + this.r() * 0.1), hand: 'rh' });
    const pair = Math.floor(index / 2);
    if (index % 2 === 0) this.pending = this.tunePair(pair, deg, nextDeg, index === 6);
    // the high pair (A''): in a lively mood, its longer notes doubled a third below, a fuller voice at the phrase's top
    const energy = L.mood.energy * (1 - L.night);
    for (const n of this.pending[index % 2]!) {
      const vel = loud * arc * (pair === 2 ? 1.18 : 1) * n.vel;
      rh(n.beat, n.midi, n.dur, vel);
      if (pair === 2 && n.dur >= 1 && this.r() < energy) rh(n.beat + 0.01, this.stepMidi(this.midiStep(n.midi) - 2), n.dur, vel * 0.55);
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
      tones: this.chordSteps(deg).map((s) => this.stepMidi(s)),
      index,
      section: L.section,
      family: L.m.family,
    };
  }

  /** the tune over a pair of bars on degrees d0, d1: the motif starting on a chord tone near the register lifted by
   * the pair (A, A' lower, A'' higher) and the section, each note a step of the contour from the last; long notes
   * and a cadence's last note rest on the chord under them */
  private tunePair(pair: number, d0: number, d1: number, cadence: boolean): Note[][] {
    const L = this.live!;
    const reg = L.mood.register + NIGHT.register * L.night;
    const motif = L.m.motif;
    const rhythm = [motif.rhythm[0]!, pair === 3 ? this.pick(ENDINGS) : motif.rhythm[1]!];
    const lift = [0, -2, 3, 0][pair]! + L.m.lift;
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
        if (j > 0) s += motif.steps[(j - 1) % Math.max(1, motif.steps.length)] ?? (this.r() < 0.5 ? 1 : -1);
        let m = this.stepMidi(s);
        while (m > reg + 12) m -= 12;
        while (m < reg - 9) m += 12;
        if (len >= 2 || (cadence && j === count - 1)) m = this.nearestChordTone(deg, m);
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
    const sc = MOODS[this.season].scale;
    // the mode is the major scale begun on its degree d: its parent major's tonic lies IONIAN[d] below
    const d = IONIAN.findIndex((_, i) => IONIAN.every((_, j) => (IONIAN[(i + j) % 7]! - IONIAN[i]! + 12) % 12 === sc[j]));
    const parent = (this.key - IONIAN[Math.max(0, d)]! + 12) % 12;
    return SHARP_KEYS.includes(parent) ? SHARPS : FLATS;
  }

  /** the key's name */
  get keyName(): string {
    return this.names()[this.key]!;
  }

  /** a pitch class's name as this key spells it */
  spell(pc: number): string {
    return this.names()[((pc % 12) + 12) % 12]!;
  }
}

/** a note of a bridge: seconds from its start */
export interface TimedNote {
  t: number;
  midi: number;
  dur: number;
  vel: number;
  hand: 'lh' | 'rh';
}

/** scale step s of a key in a scale as MIDI (0: the tonic in octave 4) */
function pitch(key: number, scale: readonly number[], s: number): number {
  return 60 + key + 12 * Math.floor(s / 7) + scale[((s % 7) + 7) % 7]!;
}
/** pitch class pc in the octave from `lo` up */
function from(pc: number, lo: number): number {
  return lo + ((((pc - lo) % 12) + 12) % 12);
}
const pc = (m: number) => ((m % 12) + 12) % 12;

/** the MIDI note of a pitch class in `pcs` nearest to m (below when between) */
function nearest(m: number, pcs: readonly number[]): number {
  for (let d = 0; d < 12; d++) {
    if (pcs.includes(pc(m - d))) return m - d;
    if (pcs.includes(pc(m + d + 1)) && !pcs.includes(pc(m - d - 1))) return m + d + 1;
  }
  return m;
}

/** voices led to the chord `pcs` (its most needed tones first): each to its nearest tone of the chord, then a tone
 * no voice took by the doubled voice it costs least to move */
function led(voices: readonly number[], pcs: readonly number[]): number[] {
  const out = voices.map((v) => nearest(v, pcs));
  for (const want of pcs) {
    if (out.some((m) => pc(m) === want)) continue;
    let best = -1,
      cost = 1e9;
    out.forEach((m, i) => {
      if (out.filter((x) => pc(x) === pc(m)).length < 2) return;
      const c = Math.abs(nearest(voices[i]!, [want]) - voices[i]!);
      if (c < cost) {
        cost = c;
        best = i;
      }
    });
    if (best >= 0) out[best] = nearest(voices[best]!, [want]);
  }
  return out.sort((a, b) => a - b);
}

/**
 * The chord a bridge turns on, between the chord sounding as the old piece stops (`sounding`: its root's pitch class,
 * or null) and the dominant `dom` (its tones' pitch classes, root first) of where the new piece starts (`land`): one of
 * the old key's triads, not the one sounding nor the dominant nor the landing (a chord struck again sounded stuck),
 * none diminished; the one in both keys if it can (a pivot), sharing tones with the dominant, its root a fourth or a
 * step below the dominant's (ii – V, IV – V), else the old key's IV. Its tones: root, third, fifth, and the ninth when
 * it is a whole step up.
 */
function pivot(old: Composer, next: Composer, sounding: number | null, dom: readonly number[], land: number): number[] {
  const scale = MOODS[old.season].scale;
  const inNew = MOODS[next.season].scale.map((s) => pc(next.key + s));
  let best: number[] = [],
    score = -1e9;
  for (const d of [3, 1, 5, 0, 2, 4, 6]) {
    const [r, third, fifth, ninth] = [0, 2, 4, 8].map((k) => pitch(old.key, scale, d + k));
    if (fifth! - r! === 6) continue;
    const root = pc(r!);
    if (root === sounding || root === dom[0] || root === land) continue;
    const triad = [r!, third!, fifth!].map(pc);
    const up = pc(dom[0]! - root);
    const s =
      triad.filter((x) => inNew.includes(x)).length +
      triad.filter((x) => dom.includes(x)).length +
      (up === 5 ? 2 : up === 2 ? 1.5 : up === 7 ? 0.5 : 0) +
      (d === 3 ? 0.25 : 0);
    if (s > score) {
      score = s;
      best = ninth! - r! === 14 ? [...triad, pc(ninth!)] : triad;
    }
  }
  return best;
}

/** a bridge: its notes, and the chords it goes through (seconds from its start, named; the last the new piece's first,
 * at the landing) */
export interface Bridge {
  notes: TimedNote[];
  chords: { t: number; name: string }[];
}

/** where a bridge sets out from: the old piece's beat (seconds; it stopped on one) and the chord it stopped on */
export interface Handover {
  beat: number;
  /** its chord's root, third, fifth, seventh, ninth (a bar's tones), or null if no bar was sounding */
  tones: readonly number[] | null;
}

/**
 * What the piano plays while the forest moves on (`sec`: from where the old piece stopped, on its beat, to the landing,
 * where the next piece starts with its first bar): a chord between the two keys (pivot) on the old piece's beat, its
 * root low and its tones climbing a beat apart as the camera rises; then the dominant of the new piece's first chord
 * with a fourth for its third (no major or minor: it fits any key and season) and a ninth when the new key has it,
 * rolled up while the rows pass, a high note falling onto the landing chord's root over it; the new piece's first bar
 * resolves it. Each chord's voices move to the next chord's nearest tones, from the chord the old piece stopped on.
 * Soft, like the end of a phrase (user, 3 Dec: the silent journey wanted a bridge; the turn at any moment onto the old
 * key's IV sounded wrong, and its V into a piece starting on IV or vi landed wrong).
 */
export function bridge(old: Composer, next: Composer, sec: number, handover: Handover): Bridge {
  const night = Math.max(0, Math.min(1, old.night));
  const low = Math.round(-5 * night);
  const beat = Math.min(handover.beat, sec / 6);
  const notes: TimedNote[] = [];
  const chords: Bridge['chords'] = [];
  const play = (t: number, midi: number, end: number, vel: number, hand: TimedNote['hand']) =>
    notes.push({ t, midi, dur: Math.max(0.2, Math.min(sec, end) - t), vel: vel * (1 - 0.2 * night), hand });
  // where it lands: the new piece's first chord; its dominant sus4 add9, the tones the new key lacks left out
  const land = pc(next.peek().tones[0]!);
  const inNew = MOODS[next.season].scale.map((s) => pc(next.key + s));
  const dom = [7, 0, 2, 9].map((k) => pc(land + k)).filter((x, i) => i === 0 || inNew.includes(x));
  // the voices: the chord the old piece stopped on, climbing from G3 (or the old key's tonic chord)
  const was = handover.tones
    ? [0, 1, 2, 4].map((k) => handover.tones![k]!)
    : [0, 2, 4, 8].map((k) => pitch(old.key, MOODS[old.season].scale, k));
  let m = 54 + low;
  let voices = was.map((p) => (m = from(pc(p), m + 1)));
  // the pivot, if the journey has the beats for it: its root on the beat the old piece stopped on, its tones climbing
  const beats = Math.floor(sec / beat + 1e-6);
  const turn = beats >= 5 ? beat * Math.min(beats - 2, Math.max(3, Math.round((sec * 0.45) / beat))) : 0;
  if (turn > 0) {
    const chord = pivot(old, next, handover.tones ? pc(handover.tones[0]!) : null, dom, land);
    const minor = pc(chord[1]! - chord[0]!) === 3;
    chords.push({ t: 0, name: old.spell(chord[0]!) + (minor ? 'm' : '') + (chord.length > 3 ? 'add9' : '') });
    play(0, from(chord[0]!, 34 + low), turn + 0.3, 0.34, 'lh');
    voices = led(voices, chord);
    const step = turn >= beat * 5 ? beat : beat / 2;
    voices.forEach((p, i) => play(step * (i + 1), p, turn + 0.4, 0.3 - 0.02 * i, 'rh'));
  }
  // the dominant: its root deep, its voices rolled up, ringing into the landing
  chords.push({ t: turn, name: next.spell(dom[0]!) + 'sus4' + (dom.includes(pc(land + 9)) ? 'add9' : '') });
  play(turn, from(dom[0]!, 31 + low), sec, 0.3, 'lh');
  voices = led(voices, dom);
  const roll = Math.min(0.17, (sec - turn) / 10);
  voices.forEach((p, i) => play(turn + roll * i, p, sec, 0.27 - 0.01 * i, 'rh'));
  // a high note on a beat, falling onto the landing chord's root (the dominant's fourth) a beat later
  const shimmer = beat * Math.round((turn + (sec - turn) * 0.55) / beat);
  if (shimmer > turn && shimmer + beat < sec - 0.3) {
    const high = from(dom.includes(pc(land + 9)) ? land + 9 : land + 2, 79 + low);
    play(shimmer, high, sec, 0.2, 'rh');
    play(shimmer + beat, high - (pc(high - land) || 12), sec, 0.18, 'rh');
  }
  chords.push({ t: sec, name: next.peek().chord });
  return { notes, chords };
}
