// The lab's composer: MYCELIUM_'s Composer (src/modes/mycelium/sound/composer.ts) playing endlessly on the piano
// chain, in its variants (how much tune) and moods, to judge by ear which it should be.
import { Composer, MOODS } from '../../../src/modes/mycelium/sound/composer';
import type { MoodName } from '../../../src/modes/mycelium/sound/composer';
import { chain } from './chain';
import { picks, noteInput, voteButtons } from './picks';

/** the variants: how much tune, or a story moving between them phrase by phrase */
const VARIANTS: { id: string; label: string; melody: (phrase: number) => number; about: string }[] = [
  { id: 'tune', label: 'tune', melody: () => 1, about: 'a two-bar motif that returns: A, A lower, A higher and louder, a cadence' },
  {
    id: 'sparse',
    label: 'sparse tune',
    melody: () => 0.5,
    about: 'long notes in every other pair of bars, silence between; phrases drawn between tune, sparse and texture',
  },
  { id: 'texture', label: 'texture', melody: () => 0, about: 'no tune: broken chords, now and then a high note floating over them' },
  {
    id: 'story',
    label: 'story',
    melody: (p) => [0, 0, 0.5, 1, 1, 0.5][p % 6]!,
    about: 'phrase by phrase: texture, texture, sparse, tune, tune, sparse (the slice’s arc: underground, the net, the bloom, the tour)',
  },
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
  const state = { mood: 'summer' as MoodName, variant: 'tune', seed: 1 + Math.floor(Math.random() * 99999), key: -1 };

  const row1 = h('div', '', 'row');
  const row2 = h('div', '', 'row');
  row2.style.marginTop = '10px';
  const row3 = h('div', '', 'row');
  row3.style.marginTop = '10px';
  const now = h('div');
  now.id = 'composer-now';
  now.style.cssText = 'color:#b5d47a;margin-top:10px;font-variant-numeric:tabular-nums;min-height:1.4em';
  const about = h('p', '', 'note');
  panel.append(row1, row2, row3, now, about);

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
  row1.append(h('span', 'variant', 'meta'));
  group(
    row1,
    VARIANTS.map((v) => [v.id, v.label]),
    () => state.variant,
    (v) => {
      state.variant = v;
      about.textContent = VARIANTS.find((x) => x.id === v)!.about;
    },
  );
  about.textContent = VARIANTS[0]!.about;
  row2.append(h('span', 'mood', 'meta'));
  group(
    row2,
    (Object.keys(MOODS) as MoodName[]).map((m) => [m, m]),
    () => state.mood,
    (m) => {
      state.mood = m as MoodName;
      if (composer) composer.mood = state.mood;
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
    composer = new Composer(state.seed, state.mood, 1, state.key >= 0 ? state.key : undefined);
    let t = ctx.currentTime + 0.3;
    let bars = 0;
    play.textContent = '■ stop';
    // a lookahead scheduler: bars are scheduled up to a second ahead of the audio clock
    timer = setInterval(() => {
      if (!composer || !player) return;
      while (t < ctx.currentTime + 1) {
        const variant = VARIANTS.find((v) => v.id === state.variant)!;
        if (bars % 8 === 0) composer.melody = variant.melody(bars / 8);
        const bar = composer.next();
        const spb = (60 / bar.bpm) * bar.stretch;
        for (const n of bar.notes) {
          const v = player.s.noteOn(n.midi, n.vel, t + n.beat * spb, n.hand === 'lh' ? -0.2 : 0.15);
          v.release(t + (n.beat + n.dur) * spb);
        }
        for (const p of bar.pedal) {
          player.s.pedal(p.down, t + p.beat * spb);
          c.thump(p.down ? 'pedalD1' : 'pedalU1', t + p.beat * spb, 0.4);
        }
        const label = `bar ${bar.index + 1}/8 · ${bar.chord} · ${bar.kind} · ${Math.round(bar.bpm)} bpm · key ${composer.keyName} · ${state.mood}`;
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

  // a verdict per variant
  const votes = h('div', '', 'panel');
  root.append(votes);
  votes.append(h('h3', 'Your verdict per variant'));
  for (const v of VARIANTS) {
    const row = h('div', '', 'cand');
    const left = h('div');
    left.append(
      h('div', v.label),
      noteInput(
        () => picks.music[v.id]?.note,
        (x) => ((picks.music[v.id] ??= {}).note = x),
        'how it feels, what is missing… (mention the mood and seed if it matters)',
      ),
    );
    row.append(
      left,
      voteButtons(
        () => picks.music[v.id]?.vote,
        (x) => ((picks.music[v.id] ??= {}).vote = x),
      ),
    );
    votes.append(row);
  }
}
