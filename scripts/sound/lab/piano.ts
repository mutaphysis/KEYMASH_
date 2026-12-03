// The lab's piano: every set cut by scripts/sound/piano.ts, played through the engine's Sampler, a felt lowpass, a
// made room (src/engine/room.ts), the pedal's and hammers' noises and a little room noise, all on sliders, so the
// tone can be found by ear before the composer exists.
import { Sampler, SOFT_PIANO, loadSampleSet } from '../../../src/engine/sampler';
import type { SampleSet } from '../../../src/engine/sampler';
import { roomImpulse } from '../../../src/engine/room';
import { SKETCHES, perform } from './sketches';
import { picks, save, voteButtons, noteInput } from './picks';

const BASE = '/scripts/sound/raw/piano/';
interface SetsJson {
  roots: number[];
  sets: { id: string; label: string; gain: number; notes: Record<number, string> }[];
  noises: Record<string, string>;
}

/** the knobs, with their defaults (picks.json remembers the last ones) */
const TONE = {
  volume: 0.8,
  felt: 3200,
  dark: 700,
  attack: 6,
  release: 350,
  room: 0.32,
  noise: 0.004,
  mech: 0.5,
};
type Knob = keyof typeof TONE;
const KNOBS: [Knob, string, number, number, number, (v: number) => string][] = [
  ['volume', 'volume', 0, 1.5, 0.01, (v) => v.toFixed(2)],
  ['felt', 'felt (master lowpass)', 600, 16000, 10, (v) => `${Math.round(v)} Hz`],
  ['dark', 'soft notes dark at', 200, 4000, 10, (v) => `${Math.round(v)} Hz`],
  ['attack', 'hammer softening', 0, 40, 0.5, (v) => `${v} ms`],
  ['release', 'damper', 50, 1500, 10, (v) => `${v} ms`],
  ['room', 'room', 0, 1, 0.01, (v) => v.toFixed(2)],
  ['noise', 'room noise (hiss)', 0, 0.03, 0.0005, (v) => v.toFixed(4)],
  ['mech', 'pedal + hammer noises', 0, 2, 0.01, (v) => v.toFixed(2)],
];

export async function pianoSection(root: HTMLElement): Promise<void> {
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
      const notes = Object.fromEntries(Object.entries(s.notes).map(([m, u]) => [m, BASE + u]));
      sets.set(id, loadSampleSet(decoder, notes, s.gain));
    }
    return sets.get(id)!;
  };
  let current = (picks.tone?.set as unknown as string) ?? info.sets[0]!.id;
  if (!info.sets.some((s) => s.id === current)) current = info.sets[0]!.id;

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

  // ---- the page ----
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  root.append(h('h2', 'Piano'));
  root.append(
    h(
      'p',
      'Two free sample sets. Upright Piano KW (CC0): a Kawai upright in a living room, recorded where the player’s head is: two velocity layers. Salamander Grand V3 (CC-BY): a Yamaha C5, mics over the strings, 16 layers: only soft ones here, as felt piano is played soft. Pick a set, play the sketches, and turn the knobs until it sounds like the playlist. Computer keyboard: the home row and the row above it are the white and black keys (A is C), the two leftmost keys of the bottom row shift an octave down / up. Clicking low on a key plays louder.',
      'note',
    ),
  );

  const panel = h('div', '', 'panel');
  root.append(panel);
  const setsRow = h('div', '', 'row sets');
  panel.append(setsRow);
  for (const s of info.sets) {
    const l = h('label');
    const i = document.createElement('input');
    i.type = 'radio';
    i.name = 'set';
    i.checked = s.id === current;
    i.onchange = () => {
      current = s.id;
      (picks.tone ??= {}).set = s.id as never;
      save();
      void setOf(s.id);
    };
    l.append(i, s.label);
    setsRow.append(l);
  }

  const knobs = h('div', '', 'row');
  knobs.style.marginTop = '12px';
  panel.append(knobs);
  for (const [k, label, min, max, step, fmt] of KNOBS) {
    const l = h('label', label);
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(min);
    r.max = String(max);
    r.step = String(step);
    r.value = String(TONE[k]);
    const o = h('output', fmt(TONE[k]));
    r.oninput = () => {
      TONE[k] = Number(r.value);
      o.textContent = fmt(TONE[k]);
      apply();
      (picks.tone ??= {})[k] = TONE[k];
      save();
    };
    l.append(r, o);
    knobs.append(l);
  }

  // sketches
  const now = h('div', '', '');
  now.id = 'now';
  const sk = h('div', '', 'row');
  sk.style.marginTop = '14px';
  panel.append(sk, now);
  let stopAll: (() => void) | null = null;
  const stop = () => {
    stopAll?.();
    stopAll = null;
    now.textContent = '';
  };
  const play = async (sketchId: string, setIds: string[]) => {
    stop();
    const sketch = SKETCHES.find((s) => s.id === sketchId)!;
    const { notes, pedal, length } = perform(sketch);
    const players = await Promise.all(setIds.map((id) => newPlayer(id)));
    const t0 = audio().ctx.currentTime + 0.15;
    const timers: ReturnType<typeof setTimeout>[] = [];
    players.forEach(({ s }, k) => {
      // A/B: the sets one after another, the sketch's first four bars each
      const span = setIds.length > 1 ? (length - 6) * Math.min(1, 4 / sketch.bars.length) + 2 : length;
      const at = t0 + k * span;
      for (const n of notes) {
        if (setIds.length > 1 && n.t > span - 2) continue;
        const v = s.noteOn(n.midi, n.vel, at + n.t, n.hand === 'lh' ? -0.25 : 0.2);
        v.release(at + n.t + n.dur);
        if (n.hand === 'rh' && TONE.mech > 0) thump(['rel20', 'rel40', 'rel60'][n.midi % 3]!, at + n.t + n.dur, 0.25 * n.vel);
      }
      for (const p of pedal) {
        if (setIds.length > 1 && p.t > span - 1.5) continue;
        s.pedal(p.down, at + p.t);
        thump(p.down ? (p.t % 2 < 1 ? 'pedalD1' : 'pedalD2') : p.t % 2 < 1 ? 'pedalU1' : 'pedalU2', at + p.t, 0.5);
      }
      if (setIds.length > 1) s.pedal(false, at + span - 1);
      const label = info.sets.find((x) => x.id === setIds[k])!.label;
      timers.push(setTimeout(() => (now.textContent = `now: ${label}`), (at - audio().ctx.currentTime) * 1000));
    });
    const total = setIds.length > 1 ? players.length * ((length - 6) * Math.min(1, 4 / sketch.bars.length) + 2) + 4 : length;
    timers.push(setTimeout(stop, (t0 - audio().ctx.currentTime + total) * 1000));
    stopAll = () => {
      timers.forEach(clearTimeout);
      for (const { out } of players) {
        out.gain.setTargetAtTime(0, audio().ctx.currentTime, 0.08);
        setTimeout(() => out.disconnect(), 500);
      }
    };
  };
  for (const s of SKETCHES) {
    const b = h('button', `▶ ${s.id}`);
    b.title = s.name;
    b.onclick = () => {
      audio();
      void play(s.id, [current]);
      now.textContent = s.name;
    };
    sk.append(b);
  }
  const ab = h('button', 'A/B: summer on every set');
  ab.onclick = () => {
    audio();
    void play(
      'summer',
      info.sets.map((s) => s.id),
    );
  };
  const st = h('button', '■ stop');
  st.onclick = stop;
  sk.append(ab, st);

  // the keyboard: C3 … C6, louder lower down a key
  const keys = h('div');
  keys.id = 'keys';
  panel.append(keys);
  const LO = 48,
    HI = 84;
  const white = [0, 2, 4, 5, 7, 9, 11];
  const whites = [];
  for (let m = LO; m <= HI; m++) if (white.includes(m % 12)) whites.push(m);
  const W = 100 / whites.length;
  const keyEls = new Map<number, HTMLElement>();
  const held = new Map<number, { release(t: number): void }>();
  let kb: Awaited<ReturnType<typeof newPlayer>> | null = null;
  let kbSet = '';
  const down = async (m: number, vel: number) => {
    audio();
    if (!kb || kbSet !== current) {
      kb = await newPlayer(current);
      kbSet = current;
    }
    kb.s.tone = tone();
    held.get(m)?.release(audio().ctx.currentTime);
    held.set(m, kb.s.noteOn(m, vel, audio().ctx.currentTime));
    keyEls.get(m)?.classList.add('down');
  };
  const up = (m: number) => {
    held.get(m)?.release(audio().ctx.currentTime);
    held.delete(m);
    keyEls.get(m)?.classList.remove('down');
  };
  for (let m = LO; m <= HI; m++) {
    const k = h('div');
    const isW = white.includes(m % 12);
    k.className = 'k ' + (isW ? 'w' : 'b');
    const wi = whites.filter((x) => x < m).length;
    k.style.left = isW ? `${wi * W}%` : `${wi * W - W * 0.3}%`;
    k.style.width = isW ? `${W}%` : `${W * 0.6}%`;
    if (m % 12 === 0) k.append(h('span', `C${m / 12 - 1}`));
    k.onpointerdown = (e) => {
      const r = k.getBoundingClientRect();
      void down(m, 0.15 + 0.85 * ((e.clientY - r.top) / r.height));
      k.setPointerCapture(e.pointerId);
    };
    k.onpointerup = () => up(m);
    keys.append(k);
    keyEls.set(m, k);
  }
  const CODES = [
    'KeyA',
    'KeyW',
    'KeyS',
    'KeyE',
    'KeyD',
    'KeyF',
    'KeyT',
    'KeyG',
    'KeyY',
    'KeyH',
    'KeyU',
    'KeyJ',
    'KeyK',
    'KeyO',
    'KeyL',
    'KeyP',
    'Semicolon',
  ];
  let octave = 60;
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.repeat || (e.target as HTMLElement).tagName === 'INPUT') return;
    // by position: the bottom row's first two keys, whatever the layout prints on them
    if (e.code === 'KeyZ' || e.code === 'KeyX') octave = Math.max(36, Math.min(84, octave + (e.code === 'KeyZ' ? -12 : 12)));
    const i = CODES.indexOf(e.code);
    if (i >= 0) void down(octave + i, 0.45);
  });
  document.addEventListener('keyup', (e: KeyboardEvent) => {
    const i = CODES.indexOf(e.code);
    if (i >= 0) up(octave + i);
  });

  // a vote per set
  const votes = h('div', '', 'panel');
  root.append(votes);
  votes.append(h('h3', 'Your verdict per set'));
  for (const s of info.sets) {
    const row = h('div', '', 'cand');
    const left = h('div');
    left.append(
      h('div', s.label),
      noteInput(
        () => picks.piano[s.id]?.note,
        (v) => ((picks.piano[s.id] ??= {}).note = v),
        'how it sounds…',
      ),
    );
    row.append(
      left,
      voteButtons(
        () => picks.piano[s.id]?.vote,
        (v) => ((picks.piano[s.id] ??= {}).vote = v),
      ),
    );
    votes.append(row);
  }
  void setOf(current);
}
