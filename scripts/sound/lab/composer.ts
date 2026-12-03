// The lab's composer: MYCELIUM_'s Composer (src/modes/mycelium/sound/composer.ts) playing endlessly on the piano
// chain, in its variants (how much tune) and moods, to judge by ear which it should be.
import { Composer, MOODS } from '../../../src/modes/mycelium/sound/composer';
import type { Style } from '../../../src/modes/mycelium/sound/composer';
import { chain } from './chain';
import { picks, noteInput, voteButtons } from './picks';

/** the time of day: night apart from the season (a summer night, a winter night) */
const TIMES: [string, number][] = [
  ['day', 0],
  ['dusk', 0.5],
  ['night', 1],
];

export async function composerSection(root: HTMLElement): Promise<void> {
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const c = await chain();
  root.append(h('h2', 'Composer'));
  root.append(
    h(
      'p',
      'The forest’s music, composed as it plays from a seed, on the layered Salamander (ppp, layer 5 for louder notes, layer 8 for the loudest) with the tone set in the piano section above. Phrases of eight bars over four chords; a change of mood or variant comes in at the next phrase. Let each play a few minutes: the point is how it feels over time.',
      'note',
    ),
  );
  const panel = h('div', '', 'panel');
  root.append(panel);
  const state = { season: 'summer' as Style, night: 0, seed: 1 + Math.floor(Math.random() * 99999), key: -1 };

  const row1 = h('div', '', 'row');
  const row2 = h('div', '', 'row');
  row2.style.marginTop = '10px';
  const row3 = h('div', '', 'row');
  row3.style.marginTop = '10px';
  const now = h('div');
  now.id = 'composer-now';
  now.style.cssText = 'color:#b5d47a;margin-top:10px;font-variant-numeric:tabular-nums;min-height:1.4em';
  panel.append(row1, row2, row3, now);

  const group = (box: HTMLElement, items: [string, string][], get: () => string, set: (v: string) => void) => {
    const btns = items.map(([id, label]) => {
      const b = h('button', label);
      b.onclick = () => {
        set(id);
        btns.forEach((x, i) => x.classList.toggle('on', items[i]![0] === get()));
      };
      box.append(b);
      return b;
    });
    btns.forEach((x, i) => x.classList.toggle('on', items[i]![0] === get()));
  };
  row1.append(h('span', 'season', 'meta'));
  group(
    row1,
    (Object.keys(MOODS) as Style[]).map((m) => [m, m]),
    () => state.season,
    (m) => {
      state.season = m as Style;
      if (composer) composer.season = state.season;
    },
  );
  row2.append(h('span', 'time of day', 'meta'));
  group(
    row2,
    TIMES.map(([n, v]) => [String(v), n]),
    () => String(state.night),
    (v) => {
      state.night = Number(v);
      if (composer) composer.night = state.night;
    },
  );

  const play = h('button', '▶ play');
  const seedIn = document.createElement('input');
  seedIn.type = 'number';
  seedIn.value = String(state.seed);
  seedIn.style.cssText = 'width:7em;background:#111;color:inherit;border:1px solid #34322a;border-radius:4px;padding:4px';
  const reseed = h('button', 'new seed');
  const keySel = document.createElement('select');
  keySel.style.cssText = 'background:#111;color:inherit;border:1px solid #34322a;border-radius:4px;padding:4px';
  ['key from seed', 'C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'].forEach((k, i) =>
    keySel.add(new Option(k, String(i - 1))),
  );
  row3.append(play, h('span', 'seed', 'meta'), seedIn, reseed, keySel);

  let composer: Composer | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let player: Awaited<ReturnType<typeof c.newPlayer>> | null = null;
  const stop = () => {
    clearInterval(timer);
    composer = null;
    if (player) {
      const p = player;
      p.out.gain.setTargetAtTime(0, c.audio().ctx.currentTime, 0.3);
      setTimeout(() => p.out.disconnect(), 2000);
    }
    player = null;
    play.textContent = '▶ play';
    now.textContent = '';
  };
  const start = async () => {
    stop();
    const set = c.info.sets.some((s) => s.id === 'salamander-layers') ? 'salamander-layers' : picks.tone?.set;
    player = await c.newPlayer(set as unknown as string);
    const ctx = c.audio().ctx;
    state.seed = Number(seedIn.value) || 1;
    composer = new Composer(state.seed, state.season, state.night, state.key >= 0 ? state.key : undefined);
    let t = ctx.currentTime + 0.3;
    let bars = 0;
    play.textContent = '■ stop';
    // a lookahead scheduler: bars are scheduled up to a second ahead of the audio clock
    timer = setInterval(() => {
      if (!composer || !player) return;
      while (t < ctx.currentTime + 1) {
        const bar = composer.next();
        const spb = (60 / bar.bpm) * bar.stretch;
        // the pedal first: the notes let go in the bar hear it
        for (const p of bar.pedal) {
          player.s.pedal(p.down, t + p.beat * spb);
          c.thump(p.down ? 'pedalD1' : 'pedalU1', t + p.beat * spb, 0.4);
        }
        for (const n of bar.notes) {
          const v = player.s.noteOn(n.midi, n.vel, t + n.beat * spb, n.hand === 'lh' ? -0.2 : 0.15);
          v.release(t + (n.beat + n.dur) * spb);
        }
        const label = `section ${bar.section}${bar.carol ? ` (${bar.carol})` : ''} · bar ${bar.index + 1}/8 · ${bar.chord} · ${bar.beats}/4 · left hand: ${bar.family} · ${Math.round(bar.bpm)} bpm · key ${composer.keyName}`;
        setTimeout(() => (now.textContent = label), (t - ctx.currentTime) * 1000);
        t += bar.beats * spb;
        bars++;
      }
    }, 150);
  };
  play.onclick = () => (composer ? stop() : void start());
  reseed.onclick = () => {
    seedIn.value = String(1 + Math.floor(Math.random() * 99999));
    if (composer) void start();
  };
  keySel.onchange = () => {
    state.key = Number(keySel.value);
    if (composer) void start();
  };

  // a verdict per season, and one for night
  const votes = h('div', '', 'panel');
  root.append(votes);
  votes.append(h('h3', 'Your verdict (composer v2)'));
  for (const id of ['summer', 'autumn', 'winter', 'spring', 'night']) {
    const key = 'v2-' + id;
    const row = h('div', '', 'cand');
    const left = h('div');
    left.append(
      h('div', id === 'night' ? 'night (any season)' : id),
      noteInput(
        () => picks.music[key]?.note,
        (x) => ((picks.music[key] ??= {}).note = x),
        'how it feels, what is missing… (the seed, if it matters)',
      ),
    );
    row.append(
      left,
      voteButtons(
        () => picks.music[key]?.vote,
        (x) => ((picks.music[key] ??= {}).vote = x),
      ),
    );
    votes.append(row);
  }
}
