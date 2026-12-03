// Cuts the two FreePats pianos into sets the sound lab can compare: one note every minor third (both are sampled
// that way: A, C, D#, F#) from A1 to D#7, trimmed (a low note rings longer than a high one; the pedal and the room
// carry the rest), faded out, encoded as AAC. Plus the Salamander's pedal noises and hammer releases, for the
// intimate, close-miked sound.
//   Upright Piano KW: a Kawai upright in a living room, recorded where the player's head is; CC0; 2 layers
//   Salamander Grand V3: a Yamaha C5, mics over the strings; CC-BY 3.0 (Alexander Holm); 16 layers, soft ones used
// Usage: bun scripts/sound/piano.ts   (first: the sets unpacked into scripts/sound/raw/, see scripts/sound/README.md)
// Writes scripts/sound/raw/piano/<set>/<midi>.m4a, noises/*.m4a and sets.json.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const RAW = new URL('raw/', import.meta.url).pathname;
const OUT = RAW + 'piano/';
const UPRIGHT = RAW + 'UprightPianoKW-SFZ+FLAC-20220221/samples/';
const SALAMANDER = RAW + 'SalamanderGrandPianoV3_44.1khz16bit/44.1khz16bit/';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const name = (m: number) => NAMES[m % 12]! + (Math.floor(m / 12) - 1);
/** A1 … D#7 in minor thirds */
export const ROOTS = Array.from({ length: 23 }, (_, i) => 33 + 3 * i);

/** seconds kept of a note: low strings ring long, high ones die fast */
const keep = (m: number) => Math.round(10 - ((m - 33) / (99 - 33)) * 6);

interface Set {
  id: string;
  label: string;
  /** the file of note m, or null (then the set's other layer, if any) */
  file(m: number): string | null;
  fallback?: (m: number) => string | null;
}
const at = (dir: string, f: string) => (existsSync(dir + f) ? dir + f : null);
const SETS: Set[] = [
  {
    id: 'upright-soft',
    label: 'Upright KW, soft layer',
    file: (m) => at(UPRIGHT, `${name(m)}vL.flac`),
    fallback: (m) => at(UPRIGHT, `${name(m)}vH.flac`),
  },
  {
    id: 'upright-hard',
    label: 'Upright KW, loud layer',
    file: (m) => at(UPRIGHT, `${name(m)}vH.flac`),
    fallback: (m) => at(UPRIGHT, `${name(m)}vL.flac`),
  },
  { id: 'salamander-v2', label: 'Salamander, layer 2 (ppp)', file: (m) => at(SALAMANDER, `${name(m)}v2.wav`) },
  { id: 'salamander-v5', label: 'Salamander, layer 5 (pp)', file: (m) => at(SALAMANDER, `${name(m)}v5.wav`) },
  { id: 'salamander-v8', label: 'Salamander, layer 8 (p)', file: (m) => at(SALAMANDER, `${name(m)}v8.wav`) },
  { id: 'salamander-v11', label: 'Salamander, layer 11 (mp)', file: (m) => at(SALAMANDER, `${name(m)}v11.wav`) },
];

function ffmpeg(args: string[]): void {
  const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', ...args]);
  if (p.exitCode) throw new Error(`ffmpeg ${args.join(' ')}: ${p.stderr.toString()}`);
}
/** a note: leading silence off (below -60 dB), cut at `sec` with a fade over its last 40 %, AAC 128 kbps */
function encode(src: string, dst: string, sec: number): void {
  const fade = sec * 0.4;
  ffmpeg([
    '-i',
    src,
    '-af',
    `silenceremove=start_periods=1:start_threshold=-60dB,atrim=0:${sec},afade=t=out:st=${sec - fade}:d=${fade}`,
    '-c:a',
    'aac_at',
    '-b:a',
    '128k',
    dst,
  ]);
}

/** mean loudness (dB RMS) of a file, to level the sets against each other */
function rms(src: string): number {
  const p = Bun.spawnSync(['ffmpeg', '-v', 'info', '-i', src, '-af', 'atrim=0:2,volumedetect', '-f', 'null', '-']);
  const m = /mean_volume: (-?[\d.]+) dB/.exec(p.stderr.toString());
  return m ? Number(m[1]) : -30;
}

interface Layer {
  upTo: number;
  notes: Record<number, string>;
}
const sets: { id: string; label: string; gain: number; layers: Layer[] }[] = [];
for (const s of SETS) {
  mkdirSync(OUT + s.id, { recursive: true });
  const notes: Record<number, string> = {};
  for (const m of ROOTS) {
    const src = s.file(m) ?? s.fallback?.(m) ?? null;
    if (!src) continue;
    const dst = `${s.id}/${m}.m4a`;
    encode(src, OUT + dst, keep(m));
    notes[m] = dst;
  }
  // level by the middle octave: every set's C4 about as loud (-24 dB RMS), so the lab compares tone, not volume
  const c4 = s.file(60) ?? s.fallback?.(60);
  const gain = c4 ? Math.pow(10, (-24 - rms(c4)) / 20) : 1;
  sets.push({ id: s.id, label: s.label, gain: Math.round(gain * 1000) / 1000, layers: [{ upTo: 1, notes }] });
  console.log(`${s.id}: ${Object.keys(notes).length} notes, gain ${gain.toFixed(2)}`);
}
// the Salamander's ppp, pp and p layers as one instrument: soft notes from the softest recording, harder ones from
// brighter ones. Levelled by its softest layer, as most of the music is played there
const layer = (id: string) => sets.find((x) => x.id === id)!;
sets.push({
  id: 'salamander-layers',
  label: 'Salamander, layers 2 + 5 + 8',
  gain: Math.round(layer('salamander-v2').gain * 550) / 1000,
  layers: [
    { upTo: 0.5, notes: layer('salamander-v2').layers[0]!.notes },
    { upTo: 0.72, notes: layer('salamander-v5').layers[0]!.notes },
    { upTo: 1, notes: layer('salamander-v8').layers[0]!.notes },
  ],
});

// the pedal going down and up, and the hammers' release thumps (a few, across the range), all from the Salamander
mkdirSync(OUT + 'noises', { recursive: true });
const noises: Record<string, string> = {};
for (const n of ['pedalD1', 'pedalD2', 'pedalU1', 'pedalU2', 'rel20', 'rel40', 'rel60']) {
  ffmpeg(['-i', SALAMANDER + n + '.wav', '-c:a', 'aac_at', '-b:a', '128k', `${OUT}noises/${n}.m4a`]);
  noises[n] = `noises/${n}.m4a`;
}
writeFileSync(OUT + 'sets.json', JSON.stringify({ roots: ROOTS, sets, noises }, null, 1));
