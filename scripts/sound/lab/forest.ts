// The lab's forest: everything together as the forest plays it. The real ForestSound (piano, wind, rain, the mood's
// levels, the soil's muffle) on a stand-in engine, fed a forest made of sliders: season, time of day, weather, the
// camera's shot and depth. To judge the mix, not one sound alone (user, 3 Dec: "I need to listen to it in combination
// with all").
import type { AudioEngine } from '../../../src/engine/audio';
import { YEAR } from '../../../src/modes/mycelium/climate';
import type { ClimateNow } from '../../../src/modes/mycelium/climate';
import { ForestSound } from '../../../src/modes/mycelium/sound/sound';
import type { Listening } from '../../../src/modes/mycelium/sound/mood';
import type { MusicInfo } from '../../../src/modes/mycelium/sound/music';
import { stepWind } from '../../../src/modes/mycelium/wind';
import { picks, noteInput, voteButtons } from './picks';

type Season = keyof typeof YEAR;
interface State {
  season: Season;
  night: number;
  breeze: number;
  gust: number;
  rain: number;
  storm: number;
  snow: number;
  wet: number;
  shot: string;
  depth: number;
  volume: number;
  /** the text names Christmas: carols while the season is winter */
  christmas: boolean;
}

const PRESETS: Record<string, Partial<State>> = {
  'summer noon': { season: 'summer', night: 0, breeze: 0.3, gust: 0.5, rain: 0, storm: 0, snow: 0, wet: 0 },
  'spring, drizzle': { season: 'spring', night: 0, breeze: 0.3, gust: 0.5, rain: 0.15, storm: 0, snow: 0, wet: 0.5 },
  'summer, steady rain': { season: 'summer', night: 0, breeze: 0.35, gust: 0.55, rain: 0.45, storm: 0, snow: 0, wet: 0.9 },
  'autumn downpour': { season: 'autumn', night: 0.3, breeze: 0.5, gust: 0.65, rain: 0.85, storm: 0.2, snow: 0, wet: 1 },
  'summer storm': { season: 'summer', night: 0.4, breeze: 0.9, gust: 1, rain: 1, storm: 1, snow: 0, wet: 1 },
  'after the rain': { season: 'summer', night: 0, breeze: 0.3, gust: 0.6, rain: 0, storm: 0, snow: 0, wet: 0.85 },
  'autumn dusk': { season: 'autumn', night: 0.55, breeze: 0.55, gust: 0.7, rain: 0, storm: 0, snow: 0, wet: 0.2 },
  'summer night': { season: 'summer', night: 1, breeze: 0.25, gust: 0.4, rain: 0, storm: 0, snow: 0, wet: 0 },
  'spring dusk': { season: 'spring', night: 0.6, breeze: 0.3, gust: 0.5, rain: 0, storm: 0, snow: 0, wet: 0 },
  'winter snow night': { season: 'winter', night: 1, breeze: 0.45, gust: 0.6, rain: 0, storm: 0, snow: 0.7, wet: 0 },
  'christmas eve': { season: 'winter', night: 0.6, breeze: 0.2, gust: 0.35, rain: 0, storm: 0, snow: 0.3, wet: 0, christmas: true },
};
const SHOTS = ['follow', 'net', 'bloom', 'tour'];
/** where the floor is, and how deep the camera goes at most (mood.ts muffles fully at 220 view units under it) */
const FLOOR = 0;
const DEEP = 260;

export async function forestSection(root: HTMLElement): Promise<void> {
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  root.append(h('h2', 'Forest (everything together)'));
  root.append(
    h(
      'p',
      'The forest\'s own sound module, as the app plays it: the piano (its levels per shot, quieter in rain and storms), the wind on the forest\'s gusts, the rain, everything above ground muffled as the camera goes into the soil, snow taking the highs. Pick a weather, set the shot and depth; "next forest" flies to the next slice (a bridge, then a new piece). Judge the balance: is the rain about as loud as the wind, does the piano sit on top?',
      'note',
    ),
  );
  const panel = h('div', '', 'panel');
  root.append(panel);
  const state: State = { ...(PRESETS['summer noon'] as State), shot: 'tour', depth: 0, volume: 0.8, christmas: false };
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sound: ForestSound | null = null;
  let raf = 0;
  let last = 0;
  let slice = 0;
  let landsIn = 0;
  const climate = { wind: { breeze: 0.3, gust: 0.5, dir: 1 }, windTime: 0, windDrift: 0, weather: { storm: 0 } } as unknown as ClimateNow;
  const status = h('div', '', 'note');
  const music = h('div', '', 'music');

  /** the music read out: the piece playing and its bars (the one sounding lit, those scheduled ahead after it), then
   * the last bridges: where the old piece handed over and on what chord, the chords it went through, the new piece's
   * first chord (peeked before it starts); the bridge sounding lit, its chord sounding too */
  const show = (m: MusicInfo) => {
    const chip = (text: string, on: boolean, gone = false) => h('span', text, `chip${on ? ' on' : ''}${gone ? ' gone' : ''}`);
    const head = h('div');
    const p = m.piece;
    const now = m.bars.find((b) => b.t0 <= m.now && m.now < b.t1);
    head.append(
      p
        ? `playing ${p.key} ${p.season}${now?.carol ? ` · ${now.carol}` : ''}${now ? ` · ${now.beats}/4` : ''}${p.night > 0.05 ? ` (night ${p.night.toFixed(2)})` : ''} · ${p.bpm.toFixed(0)} bpm · bars: `
        : 'no piece playing',
    );
    for (const b of m.bars.filter((b) => b.t1 > m.now - 0.5))
      head.append(chip(`${b.index + 1}/8 ${b.section} ${b.chord}`, b.t0 <= m.now && m.now < b.t1, b.t1 <= m.now));
    const rows = m.bridges.map((b, i) => {
      const live = m.now < b.lands + 1;
      const r = h('div', '', `bridge${live ? ' live' : ''}`);
      const at = (t: number) => `${(t - b.asked).toFixed(1)} s`;
      const night = (n: number) => (n > 0.05 ? ` night ${n.toFixed(2)}` : '');
      const how =
        b.how === 'at once'
          ? 'no bar sounding: at once'
          : `waited ${(b.at - b.asked).toFixed(2)} s to the ${b.how}, stopped on ${b.stopped}`;
      r.append(
        h(
          'div',
          `#${m.bridges.length - i}  ${b.from.key} ${b.from.season}${night(b.from.night)} → ${b.to.key} ${b.to.season}${night(b.to.night)} · ${how} · lands at ${at(b.lands)}`,
        ),
      );
      const line = h('div');
      if (b.stopped) line.append(chip(`${b.stopped} (old)`, live && m.now < b.at, live && m.now >= b.at));
      b.chords.forEach((c, k) => {
        const end = b.chords[k + 1]?.t ?? Infinity;
        const last = k === b.chords.length - 1;
        const label = `${c.name} @ ${at(c.t)}${k === 0 && b.chords.length === 3 ? ' pivot' : last ? ' new piece (peeked)' : ' dominant'}`;
        line.append(chip(label, live && c.t <= m.now && m.now < (last ? b.lands + 1 : end), live && m.now >= end));
      });
      r.append(line);
      return r;
    });
    music.replaceChildren(head, ...rows);
  };

  const frame = (ms: number) => {
    const dt = Math.min(0.1, (ms - (last || ms)) / 1000);
    last = ms;
    const c = climate as unknown as Record<string, unknown> & ClimateNow;
    c.year = YEAR[state.season];
    c.night = state.night;
    c.rain = state.rain;
    c.snow = state.snow;
    c.wet = Math.max(state.wet, state.rain);
    c.pack = state.snow * 0.5;
    c.weather.storm = state.storm;
    c.wind.breeze = Math.min(1, state.breeze + 0.3 * state.storm);
    c.wind.gust = Math.min(1, state.gust + 0.4 * state.storm);
    stepWind(c, dt);
    const flying = landsIn > 0;
    landsIn = Math.max(0, landsIn - dt);
    const l: Listening = {
      climate: c,
      phase: flying ? (landsIn > 1.5 ? 'flying' : 'landing') : 'growing',
      shot: state.shot,
      blooms: [],
      cam: { x: 0, y: FLOOR - state.depth * DEEP },
      viewW: 900,
      floorY: FLOOR,
      christmas: state.christmas,
    };
    sound!.frame(l, 'lab forest', slice, landsIn);
    status.textContent = `piece ${slice + 1}${flying ? ` · flying, lands in ${landsIn.toFixed(1)} s` : ''}`;
    const info = sound!.musicInfo();
    if (info) show(info);
    raf = requestAnimationFrame(frame);
  };

  const row = h('div', '', 'row');
  panel.append(row);
  const play = h('button', '▶ forest');
  play.onclick = () => {
    if (sound) {
      sound.stop();
      sound = null;
      cancelAnimationFrame(raf);
      play.textContent = '▶ forest';
      return;
    }
    ctx ??= new AudioContext();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = state.volume;
      master.connect(ctx.destination);
    }
    // the stand-in engine: what ForestSound asks of the shared one
    const engine = { ctx, master, muted: false, registerBus() {} } as unknown as AudioEngine;
    sound = new ForestSound(engine);
    sound.start();
    last = 0;
    play.textContent = '■ stop';
    raf = requestAnimationFrame(frame);
  };
  const next = h('button', 'next forest ✈');
  next.onclick = () => {
    slice++;
    landsIn = 7;
  };
  row.append(play, next);

  const inputs: Partial<Record<keyof State, HTMLInputElement | HTMLSelectElement>> = {};
  // Christmas: the text naming it, carols while the season is winter (a button that stays down)
  const carols = h('button', '🎄 carols');
  const showCarols = () => {
    carols.textContent = state.christmas ? '🎄 carols: on (in winter)' : '🎄 carols: off';
    carols.style.borderColor = state.christmas ? 'var(--acc)' : '';
  };
  // on to the next forest (a bridge, then a new piece): the piece playing would keep its song's meter and carol
  // until the song ends, minutes away
  carols.onclick = () => {
    state.christmas = !state.christmas;
    if (state.christmas && state.season !== 'winter') state.season = 'winter';
    sync();
    if (sound) {
      slice++;
      landsIn = 7;
    }
  };
  row.append(carols);
  const sync = () => {
    for (const [k, el] of Object.entries(inputs)) el.value = String(state[k as keyof State]);
    showCarols();
  };
  showCarols();
  const presets = h('div', '', 'row');
  presets.style.marginTop = '8px';
  for (const [name, p] of Object.entries(PRESETS)) {
    const b = h('button', name);
    b.onclick = () => {
      Object.assign(state, p);
      sync();
    };
    presets.append(b);
  }
  panel.append(presets);

  const knobs = h('div', '', 'row');
  knobs.style.marginTop = '12px';
  panel.append(knobs);
  const select = (k: 'season' | 'shot', label: string, options: string[]) => {
    const l = h('label', label);
    const s = document.createElement('select');
    for (const o of options) s.append(new Option(o, o));
    s.value = state[k];
    s.onchange = () => ((state as unknown as Record<string, string>)[k] = s.value);
    inputs[k] = s;
    l.append(s);
    knobs.append(l);
  };
  select('season', 'season', Object.keys(YEAR));
  select('shot', 'camera shot', SHOTS);
  for (const [k, label, max] of [
    ['night', 'day … night (dusk 0.55)', 1],
    ['breeze', 'breeze', 1],
    ['gust', 'gusts', 1],
    ['rain', 'rain', 1],
    ['storm', 'storm', 1],
    ['snow', 'snow', 1],
    ['wet', 'wet (drips)', 1],
    ['depth', 'camera in the soil', 1],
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
      if (k === 'volume' && master && ctx) master.gain.setTargetAtTime(state.volume, ctx.currentTime, 0.05);
    };
    inputs[k] = r;
    l.append(r);
    knobs.append(l);
  }
  panel.append(status, music);

  const verdict = h('div', '', 'cand');
  verdict.append(
    noteInput(
      () => picks.notes.forest,
      (v) => (picks.notes.forest = v),
      'the mix: what is too loud, too quiet, what is missing…',
    ),
    voteButtons(
      () => picks.piano['forest-mix']?.vote,
      (v) => ((picks.piano['forest-mix'] ??= {}).vote = v),
    ),
  );
  panel.append(verdict);
}
