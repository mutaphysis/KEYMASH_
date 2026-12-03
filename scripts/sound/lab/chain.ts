// The lab's piano chain, shared by its sections: the sets cut by scripts/sound/piano.ts, decoded once, and the live
// chain (sampler → felt lowpass → dry + room → master → a gentle compressor), with the knobs the piano section turns.
import { Sampler, SOFT_PIANO, loadSampleSet } from '../../../src/engine/sampler';
import type { SampleSet } from '../../../src/engine/sampler';
import { roomImpulse } from '../../../src/engine/room';
import { picks } from './picks';

const BASE = '/scripts/sound/raw/piano/';
export interface SetsJson {
  roots: number[];
  sets: { id: string; label: string; gain: number; layers: { upTo: number; notes: Record<number, string> }[] }[];
  noises: Record<string, string>;
}

/** the knobs, with their defaults (picks.json remembers the last ones) */
export const TONE = {
  volume: 0.8,
  felt: 3200,
  dark: 700,
  attack: 6,
  release: 350,
  room: 0.32,
  noise: 0.004,
  mech: 0.5,
};
export type Knob = keyof typeof TONE;
export const KNOBS: [Knob, string, number, number, number, (v: number) => string][] = [
  ['volume', 'volume', 0, 1.5, 0.01, (v) => v.toFixed(2)],
  ['felt', 'felt (master lowpass)', 600, 16000, 10, (v) => `${Math.round(v)} Hz`],
  ['dark', 'soft notes dark at', 200, 4000, 10, (v) => `${Math.round(v)} Hz`],
  ['attack', 'hammer softening', 0, 40, 0.5, (v) => `${v} ms`],
  ['release', 'damper', 50, 1500, 10, (v) => `${v} ms`],
  ['room', 'room', 0, 1, 0.01, (v) => v.toFixed(2)],
  ['noise', 'room noise (hiss)', 0, 0.03, 0.0005, (v) => v.toFixed(4)],
  ['mech', 'pedal + hammer noises', 0, 2, 0.01, (v) => v.toFixed(2)],
];

export type Chain = Awaited<ReturnType<typeof makeChain>>;
let made: Promise<Chain> | null = null;
/** the chain, made once */
export const chain = (): Promise<Chain> => (made ??= makeChain());

async function makeChain() {
  const info = (await (await fetch(BASE + 'sets.json')).json()) as SetsJson;
  Object.assign(TONE, picks.tone ?? {});
  // The pictures decode on a context of their own (buffers are shared between contexts), so the sets load before any
  // click. The live context and its chain are made on the first click: Firefox started a context made at page load
  // with a loud burst on the first sound, and every level here is set outright, never eased down from full.
  const decoder = new OfflineAudioContext(2, 1, 44100);
  let live: ReturnType<typeof build> | null = null;
  const build = () => {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    // the chain: sampler → felt lowpass → dry + room → master (fading in) → a gentle compressor
    const master = gain(0);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 2.5;
    master.connect(comp).connect(ctx.destination);
    const felt = ctx.createBiquadFilter();
    felt.type = 'lowpass';
    felt.Q.value = 0.4;
    felt.frequency.value = TONE.felt;
    const dry = gain(1 - TONE.room * 0.5);
    const wet = gain(TONE.room * 1.4);
    const room = ctx.createConvolver();
    room.buffer = roomImpulse(ctx);
    felt.connect(dry).connect(master);
    felt.connect(room).connect(wet).connect(master);
    // a quiet hiss of the room the piano stands in: noise, band-limited, never quite silent
    const hissBuf = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = hissBuf.getChannelData(c);
      let b = 0;
      for (let i = 0; i < d.length; i++) d[i] = b = 0.97 * b + 0.03 * (Math.random() * 2 - 1) * 4;
    }
    const hiss = ctx.createBufferSource();
    hiss.buffer = hissBuf;
    hiss.loop = true;
    const hissHp = ctx.createBiquadFilter();
    hissHp.type = 'highpass';
    hissHp.frequency.value = 120;
    const hissGain = gain(TONE.noise);
    hiss.connect(hissHp).connect(hissGain).connect(master);
    const mechGain = gain(TONE.mech);
    mechGain.connect(felt);
    // once the context runs: the hiss starts and the whole fades in
    void ctx.resume().then(() => {
      hiss.start();
      master.gain.setValueAtTime(0, ctx.currentTime);
      master.gain.linearRampToValueAtTime(TONE.volume, ctx.currentTime + 0.15);
    });
    return { ctx, master, felt, dry, wet, hissGain, mechGain };
  };
  /** the live chain, made on the first click */
  const audio = () => (live ??= build());

  const apply = () => {
    if (!live) return;
    const { ctx, master, felt, dry, wet, hissGain, mechGain } = live;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(TONE.volume, t, 0.03);
    felt.frequency.setTargetAtTime(TONE.felt, t, 0.03);
    dry.gain.setTargetAtTime(1 - TONE.room * 0.5, t, 0.03);
    wet.gain.setTargetAtTime(TONE.room * 1.4, t, 0.03);
    hissGain.gain.setTargetAtTime(TONE.noise, t, 0.03);
    mechGain.gain.setTargetAtTime(TONE.mech, t, 0.03);
  };

  const noises = new Map<string, AudioBuffer>();
  void Promise.all(
    Object.entries(info.noises).map(async ([k, u]) =>
      noises.set(k, await decoder.decodeAudioData(await (await fetch(BASE + u)).arrayBuffer())),
    ),
  );
  const thump = (name: string, t: number, v: number) => {
    const b = noises.get(name);
    if (!b) return;
    const { ctx, mechGain } = audio();
    const s = ctx.createBufferSource();
    s.buffer = b;
    const g = ctx.createGain();
    g.gain.value = v;
    s.connect(g).connect(mechGain);
    s.start(t);
  };

  const sets = new Map<string, Promise<SampleSet>>();
  const setOf = (id: string) => {
    if (!sets.has(id)) {
      const s = info.sets.find((x) => x.id === id)!;
      const layers = s.layers.map((l) => ({
        upTo: l.upTo,
        notes: Object.fromEntries(Object.entries(l.notes).map(([m, u]) => [m, BASE + u])),
      }));
      sets.set(id, loadSampleSet(decoder, layers, s.gain));
    }
    return sets.get(id)!;
  };
  const tone = () => ({ ...SOFT_PIANO, dark: TONE.dark, attack: TONE.attack / 1000, release: TONE.release / 1000 });
  /** a sampler of its own per playing (its output can be cut off without waiting for scheduled notes) */
  const newPlayer = async (id: string) => {
    const { ctx, felt } = audio();
    const out = ctx.createGain();
    out.connect(felt);
    const s = new Sampler(ctx, out, tone());
    s.use(await setOf(id));
    return { s, out };
  };

  return { info, audio, apply, thump, setOf, tone, newPlayer };
}
