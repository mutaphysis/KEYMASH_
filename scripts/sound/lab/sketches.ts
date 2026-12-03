// Hand-written sketches in the playlist's manner, only to judge the piano sets and their tone by: broken chords in
// the left hand, a slow tune in the right, the pedal changing with each chord. The composer comes later.

export interface NoteEvent {
  /** seconds from the start */
  t: number;
  midi: number;
  /** seconds held */
  dur: number;
  vel: number;
  hand: 'lh' | 'rh';
}
export interface PedalEvent {
  t: number;
  down: boolean;
}

type Pattern = 'eighths' | 'quarters' | 'rolled' | 'dyad';
interface Bar {
  /** the left hand's voicing, low to high */
  lh: number[];
  pattern: Pattern;
  /** the tune: beat, MIDI note, beats held */
  rh: [number, number, number][];
}
export interface Sketch {
  id: string;
  name: string;
  bpm: number;
  bars: Bar[];
}

const C = { maj7: [36, 43, 50, 52], am9: [33, 40, 47, 48], fmaj7: [41, 48, 55, 57], g69: [43, 50, 57, 59] };

export const SKETCHES: Sketch[] = [
  {
    id: 'summer',
    name: 'Summer: C major, Cmaj9 – Am9 – Fmaj9 – G6/9, broken chords in eighths, 66 bpm',
    bpm: 66,
    bars: [
      {
        lh: C.maj7,
        pattern: 'eighths',
        rh: [
          [0, 76, 1.5],
          [1.5, 74, 0.5],
          [2, 71, 2],
        ],
      },
      {
        lh: C.am9,
        pattern: 'eighths',
        rh: [
          [0, 72, 1.5],
          [1.5, 71, 0.5],
          [2, 76, 2],
        ],
      },
      {
        lh: C.fmaj7,
        pattern: 'eighths',
        rh: [
          [0, 69, 1],
          [1, 72, 1],
          [2, 76, 2],
        ],
      },
      {
        lh: C.g69,
        pattern: 'eighths',
        rh: [
          [0, 74, 3],
          [3, 71, 1],
        ],
      },
      {
        lh: C.maj7,
        pattern: 'eighths',
        rh: [
          [0, 79, 1.5],
          [1.5, 76, 0.5],
          [2, 74, 2],
        ],
      },
      {
        lh: C.am9,
        pattern: 'eighths',
        rh: [
          [0, 72, 1.5],
          [1.5, 71, 0.5],
          [2, 69, 2],
        ],
      },
      {
        lh: C.fmaj7,
        pattern: 'eighths',
        rh: [
          [0, 69, 1],
          [1, 72, 1],
          [2, 77, 2],
        ],
      },
      {
        lh: C.g69,
        pattern: 'eighths',
        rh: [
          [0, 74, 2],
          [2, 71, 1],
          [3, 74, 1],
        ],
      },
      {
        lh: [36, 43, 52],
        pattern: 'rolled',
        rh: [
          [0, 76, 4],
          [0.05, 67, 4],
        ],
      },
    ],
  },
  {
    id: 'autumn',
    name: 'Autumn: D dorian, Dm9 – B♭maj9 – F – C/E, rising quarters, 60 bpm',
    bpm: 60,
    bars: [
      {
        lh: [38, 45, 52, 53],
        pattern: 'quarters',
        rh: [
          [0, 77, 2],
          [2, 76, 1],
          [3, 74, 1],
        ],
      },
      {
        lh: [34, 41, 48, 50],
        pattern: 'quarters',
        rh: [
          [0, 74, 2],
          [2, 72, 1],
          [3, 69, 1],
        ],
      },
      {
        lh: [41, 48, 55, 57],
        pattern: 'quarters',
        rh: [
          [0, 72, 3],
          [3, 69, 1],
        ],
      },
      {
        lh: [40, 47, 48, 55],
        pattern: 'quarters',
        rh: [
          [0, 67, 2],
          [2, 76, 2],
        ],
      },
      {
        lh: [38, 45, 52, 53],
        pattern: 'quarters',
        rh: [
          [0, 74, 1.5],
          [1.5, 77, 0.5],
          [2, 81, 2],
        ],
      },
      {
        lh: [34, 41, 48, 50],
        pattern: 'quarters',
        rh: [
          [0, 79, 1],
          [1, 77, 1],
          [2, 74, 2],
        ],
      },
      {
        lh: [41, 48, 55, 57],
        pattern: 'quarters',
        rh: [
          [0, 72, 2],
          [2, 69, 2],
        ],
      },
      {
        lh: [38, 45, 50, 53],
        pattern: 'rolled',
        rh: [
          [0, 74, 4],
          [0.05, 65, 4],
        ],
      },
    ],
  },
  {
    id: 'winter',
    name: 'Winter: A minor, sparse and high, Am(add9) – Fmaj7♯11 – C – G, 54 bpm',
    bpm: 54,
    bars: [
      { lh: [45, 52, 59], pattern: 'dyad', rh: [[1, 83, 3]] },
      {
        lh: [41, 48, 55],
        pattern: 'dyad',
        rh: [
          [0.5, 81, 1.5],
          [2, 83, 2],
        ],
      },
      {
        lh: [36, 43, 52],
        pattern: 'dyad',
        rh: [
          [1, 79, 1.5],
          [2.5, 76, 1.5],
        ],
      },
      { lh: [43, 50, 59], pattern: 'dyad', rh: [[0, 74, 4]] },
      {
        lh: [45, 52, 59],
        pattern: 'dyad',
        rh: [
          [1, 88, 1],
          [2, 83, 2],
        ],
      },
      { lh: [41, 48, 57], pattern: 'dyad', rh: [[0, 81, 4]] },
      { lh: [45, 52, 60, 64], pattern: 'rolled', rh: [[1, 83, 3]] },
    ],
  },
  {
    id: 'night',
    name: 'Night: D lydian, low and slow, D – E/D – Bm7 – G6, 50 bpm',
    bpm: 50,
    bars: [
      {
        lh: [38, 45, 52, 54],
        pattern: 'rolled',
        rh: [
          [1, 66, 1],
          [2, 69, 2],
        ],
      },
      {
        lh: [38, 47, 52, 56],
        pattern: 'rolled',
        rh: [
          [0, 68, 2],
          [2, 64, 2],
        ],
      },
      {
        lh: [35, 42, 50, 54],
        pattern: 'rolled',
        rh: [
          [1, 66, 1.5],
          [2.5, 62, 1.5],
        ],
      },
      { lh: [31, 38, 47, 52], pattern: 'rolled', rh: [[0, 64, 4]] },
      {
        lh: [38, 45, 52, 54],
        pattern: 'rolled',
        rh: [
          [0, 69, 1],
          [1, 73, 1],
          [2, 76, 2],
        ],
      },
      { lh: [38, 45, 50, 57], pattern: 'rolled', rh: [[1, 74, 3]] },
    ],
  },
];

/** a tiny seeded random, so a sketch's humanizing is the same each time */
function rnd(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** the sketch's notes and pedal in seconds: a little loose in time, the tune swelling over each four bars */
export function perform(s: Sketch): { notes: NoteEvent[]; pedal: PedalEvent[]; length: number } {
  const beat = 60 / s.bpm;
  const r = rnd(7);
  const loose = () => (r() - 0.5) * 0.02;
  const notes: NoteEvent[] = [];
  const pedal: PedalEvent[] = [];
  s.bars.forEach((bar, i) => {
    const t0 = i * 4 * beat;
    const arc = 0.85 + 0.25 * Math.sin((Math.PI * ((i % 4) + 0.5)) / 4);
    const last = i === s.bars.length - 1;
    pedal.push({ t: Math.max(0, t0 + 0.04), down: true });
    pedal.push({ t: t0 + 4 * beat - 0.03 + (last ? 6 : 0), down: false });
    const lh = (b: number, m: number, d: number, v: number) =>
      notes.push({ t: t0 + b * beat + loose(), midi: m, dur: d * beat, vel: v * (0.92 + r() * 0.12), hand: 'lh' });
    const v = bar.lh;
    if (bar.pattern === 'eighths') [0, 1, 2, 3, 2, 1, 2, 1].forEach((k, j) => lh(j / 2, v[k % v.length]!, 0.5, j === 0 ? 0.36 : 0.27));
    else if (bar.pattern === 'quarters') v.slice(0, 4).forEach((m, j) => lh(j, m, 1, j === 0 ? 0.34 : 0.26));
    else if (bar.pattern === 'rolled') v.forEach((m, j) => lh(j * 0.09, m, 4, 0.3 - j * 0.02));
    else {
      lh(0, v[0]!, 4, 0.32);
      lh(0.02, v[1]!, 4, 0.26);
      if (v[2]) lh(2, v[2], 2, 0.22);
    }
    for (const [b, m, d] of bar.rh)
      notes.push({ t: t0 + b * beat + loose() + 0.012, midi: m, dur: d * beat, vel: 0.46 * arc * (0.94 + r() * 0.1), hand: 'rh' });
  });
  return { notes, pedal, length: s.bars.length * 4 * beat + 6 };
}
