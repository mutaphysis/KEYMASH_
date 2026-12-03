// The lab's rain: the synthesized rain (src/modes/mycelium/sound/rain.ts) on sliders and a few presets, to compare with
// the recorded rain candidates further down.
import { RainVoice } from '../../../src/modes/mycelium/sound/rain';
import type { RainNow } from '../../../src/modes/mycelium/sound/rain';
import { picks, noteInput, voteButtons } from './picks';

const PRESETS: Record<string, RainNow> = {
  drizzle: { rain: 0.15, wet: 0.5, leafy: 1, gust: 0.1 },
  'steady rain': { rain: 0.45, wet: 0.9, leafy: 1, gust: 0.2 },
  downpour: { rain: 0.85, wet: 1, leafy: 0.9, gust: 0.3 },
  storm: { rain: 1, wet: 1, leafy: 0.8, gust: 0.9 },
  'after the rain': { rain: 0, wet: 0.85, leafy: 1, gust: 0.15 },
  'after, a gust': { rain: 0, wet: 0.85, leafy: 1, gust: 0.7 },
  'bare crowns': { rain: 0.45, wet: 0.9, leafy: 0.12, gust: 0.2 },
};

export async function rainSection(root: HTMLElement): Promise<void> {
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  root.append(h('h2', 'Rain (synthesized)'));
  root.append(
    h(
      'p',
      'Made, not recorded, so it follows the forest from a drizzle to a downpour without a seam: a soft hiss of far drops; drops tapping the leaves near by (sparse in a drizzle, dense when it pours); fat drops thudding on the litter (more under bare crowns); after the rain, single drips falling from the wet crowns, more in a gust. Pick a preset, compare with the recorded rain and drips in the nature section.',
      'note',
    ),
  );
  const panel = h('div', '', 'panel');
  root.append(panel);
  let ctx: AudioContext | null = null;
  let voice: RainVoice | null = null;
  let out: GainNode | null = null;
  const state = { ...PRESETS['steady rain']!, volume: 0.8 };
  const row = h('div', '', 'row');
  panel.append(row);
  const startBtn = h('button', '▶ rain');
  let raf = 0;
  const tick = () => {
    voice?.set(state);
    raf = requestAnimationFrame(tick);
  };
  startBtn.onclick = () => {
    if (voice) {
      voice.stop();
      voice = null;
      cancelAnimationFrame(raf);
      startBtn.textContent = '▶ rain';
      return;
    }
    ctx ??= new AudioContext();
    out = ctx.createGain();
    out.gain.value = state.volume;
    out.connect(ctx.destination);
    voice = new RainVoice(ctx, out);
    startBtn.textContent = '■ stop rain';
    raf = requestAnimationFrame(tick);
  };
  row.append(startBtn);
  const sliders: Record<string, HTMLInputElement> = {};
  for (const name of Object.keys(PRESETS)) {
    const b = h('button', name);
    b.onclick = () => {
      Object.assign(state, PRESETS[name]);
      for (const [k, el] of Object.entries(sliders)) el.value = String(state[k as keyof typeof state]);
    };
    row.append(b);
  }
  const knobs = h('div', '', 'row');
  knobs.style.marginTop = '12px';
  panel.append(knobs);
  for (const [k, label, max] of [
    ['rain', 'how hard it rains', 1],
    ['wet', 'how wet the forest is (drips)', 1],
    ['leafy', 'leaves on the trees', 1],
    ['gust', 'wind (shakes drips loose)', 1],
    ['volume', 'volume', 1.5],
  ] as const) {
    const l = h('label', label);
    const r = document.createElement('input');
    r.type = 'range';
    r.min = '0';
    r.max = String(max);
    r.step = '0.01';
    r.value = String(state[k]);
    r.oninput = () => {
      state[k] = Number(r.value);
      if (k === 'volume' && out && ctx) out.gain.setTargetAtTime(state.volume, ctx.currentTime, 0.05);
    };
    sliders[k] = r;
    l.append(r);
    knobs.append(l);
  }
  const verdict = h('div', '', 'cand');
  verdict.append(
    noteInput(
      () => picks.notes.rain,
      (v) => (picks.notes.rain = v),
      'how the rain sounds, what to change…',
    ),
    voteButtons(
      () => picks.piano['rain-synth']?.vote,
      (v) => ((picks.piano['rain-synth'] ??= {}).vote = v),
    ),
  );
  panel.append(verdict);
}
