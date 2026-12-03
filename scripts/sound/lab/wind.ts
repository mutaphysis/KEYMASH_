// The lab's wind: the synthesized wind (src/modes/mycelium/sound/wind.ts) driven by the forest's real wind field
// (src/modes/mycelium/wind.ts) on a clock of its own, with the climate's wind on sliders and a few presets.
import { WindVoice } from '../../../src/modes/mycelium/sound/wind';
import { BREEZE, GUST, windAt, stepWind } from '../../../src/modes/mycelium/wind';
import { picks, noteInput, voteButtons } from './picks';

const PRESETS: Record<string, { breeze: number; gust: number; leafy: number; dry: number; whistle: number; creak: number }> = {
  'calm summer': { breeze: 0.3, gust: 0.5, leafy: 1, dry: 0, whistle: 0, creak: 0.2 },
  'breezy autumn': { breeze: 0.55, gust: 0.7, leafy: 0.7, dry: 0.8, whistle: 0.1, creak: 0.5 },
  'winter, bare': { breeze: 0.45, gust: 0.6, leafy: 0.12, dry: 1, whistle: 0.8, creak: 0.6 },
  storm: { breeze: 0.9, gust: 1, leafy: 0.8, dry: 0.3, whistle: 0.6, creak: 1 },
};

export async function windSection(root: HTMLElement): Promise<void> {
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  root.append(h('h2', 'Wind (synthesized)'));
  root.append(
    h(
      'p',
      'Made, not recorded, driven by the same wind field that sways the crowns: a low roar; the leaves rustling left and right (a gust rolls across from upwind), now made of thousands of tiny leaf ticks, green and soft or dry and crisp; thin whistles of bare twigs in strong wind; a creak now and then in a gust. Pick a preset, listen a minute (gusts come every few seconds), compare with the recorded wind candidates further down.',
      'note',
    ),
  );
  const panel = h('div', '', 'panel');
  root.append(panel);
  let ctx: AudioContext | null = null;
  let voice: WindVoice | null = null;
  let out: GainNode | null = null;
  const state = { breeze: 0.3, gust: 0.5, leafy: 1, dry: 0, whistle: 0, creak: 0.2, dir: 1, volume: 0.8 };
  const now = { wind: { breeze: 0.3, gust: 0.5, dir: 1 }, windTime: 0, windDrift: 0 };
  const meters = [h('div'), h('div')].map((m) => {
    m.style.cssText = 'height:8px;background:#b5d47a;width:0;transition:width .1s;border-radius:4px';
    return m;
  });

  const row = h('div', '', 'row');
  panel.append(row);
  const startBtn = h('button', '▶ wind');
  let raf = 0;
  let last = 0;
  const tick = (ms: number) => {
    const dt = Math.min(0.1, (ms - last) / 1000 || 0);
    last = ms;
    Object.assign(now.wind, { breeze: state.breeze, gust: state.gust, dir: state.dir });
    stepWind(now, dt);
    // the view about 1200 units wide: its edges hear the gusts at their own places
    const s = (x: number) => Math.min(1, Math.abs(windAt(now, x)) / (BREEZE + GUST));
    const l = s(-600),
      r = s(600);
    voice?.set({ left: l, right: r, leafy: state.leafy, dry: state.dry, whistle: state.whistle, creak: state.creak });
    meters[0]!.style.width = `${l * 100}%`;
    meters[1]!.style.width = `${r * 100}%`;
    raf = requestAnimationFrame(tick);
  };
  startBtn.onclick = () => {
    if (voice) {
      voice.stop();
      voice = null;
      cancelAnimationFrame(raf);
      startBtn.textContent = '▶ wind';
      return;
    }
    ctx ??= new AudioContext();
    out = ctx.createGain();
    out.gain.value = state.volume;
    out.connect(ctx.destination);
    voice = new WindVoice(ctx, out);
    startBtn.textContent = '■ stop wind';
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
  for (const [k, label, min, max] of [
    ['breeze', 'breeze', 0, 1],
    ['gust', 'gusts', 0, 1],
    ['leafy', 'leaves on the trees', 0, 1],
    ['dry', 'green / dry leaves', 0, 1],
    ['whistle', 'twig whistle', 0, 1],
    ['creak', 'creaks', 0, 1],
    ['dir', 'blows to the right / left', -1, 1],
    ['volume', 'volume', 0, 1.5],
  ] as const) {
    const l = h('label', label);
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(min);
    r.max = String(max);
    r.step = k === 'dir' ? '2' : '0.01';
    r.value = String(state[k]);
    r.oninput = () => {
      state[k] = Number(r.value);
      if (k === 'volume' && out && ctx) out.gain.setTargetAtTime(state.volume, ctx.currentTime, 0.05);
    };
    sliders[k] = r;
    l.append(r);
    knobs.append(l);
  }
  const m = h('div');
  m.style.cssText = 'display:grid;grid-template-columns:4em 1fr;gap:6px;align-items:center;margin-top:12px;max-width:420px';
  m.append(h('span', 'left', 'meta'), meters[0]!, h('span', 'right', 'meta'), meters[1]!);
  panel.append(m);
  const verdict = h('div', '', 'cand');
  verdict.append(
    noteInput(
      () => picks.notes.wind,
      (v) => (picks.notes.wind = v),
      'how the wind sounds, what to change…',
    ),
    voteButtons(
      () => picks.piano['wind-synth']?.vote,
      (v) => ((picks.piano['wind-synth'] ??= {}).vote = v),
    ),
  );
  panel.append(verdict);
}
