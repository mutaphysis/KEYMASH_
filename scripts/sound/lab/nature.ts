// The lab's nature recordings: every Freesound candidate (scripts/sound/freesound.ts) per category, with what the
// forest would use it for, to listen to and vote on.
import { picks, voteButtons, noteInput } from './picks';

interface Candidate {
  id: number;
  category: string;
  name: string;
  username: string;
  duration: number;
  downloads: number;
  rating: number;
  ratings: number;
  tags: string[];
  description: string;
  url: string;
  file: string;
}

/** what each category is for in the forest */
const USE: Record<string, string> = {
  'rain-light':
    'Bed, looped: light rain on leaves, under the piano while it drizzles. Wanted: even, soft, no voices or traffic, no thunder.',
  'rain-heavy': 'Bed, looped: a downpour, crossfaded in as the rain grows and in storms.',
  drips: 'Bed or one-shots: drops falling from the leaves after the rain has stopped.',
  thunder: 'One-shots: far thunder in a storm. Wanted: long, rolling, distant rather than a crack.',
  'birds-spring': 'Morning chorus in spring: the most birds of the year.',
  'birds-summer': 'Birds by day in summer: blackbird, chaffinch, wren, a few at a time.',
  'birds-autumn': 'Fewer birds in autumn: a robin, a tit, sparse.',
  'birds-winter': 'Winter: a crow or raven now and then, a robin, otherwise quiet.',
  crickets: 'Bed: summer and early autumn nights.',
  owl: 'One-shots: a tawny owl at night, rarely.',
  leaves:
    'Reference for the made wind\u2019s rustle (or a bed of its own if the made one can\u2019t match it): leaves in wind, green or dry.',
  creak: 'One-shots: a trunk or bough creaking in a gust.',
  'bird-blackbird':
    'Single species, cut into clean one-shot calls placed around the forest by day: blackbird (spring, summer, the evening song).',
  'bird-robin': 'Robin: sings all year, the main voice of autumn and winter.',
  'bird-wren': 'Wren: loud trilling song from low in the undergrowth, spring and summer.',
  'bird-chaffinch': 'Chaffinch: the descending rattle ending in a flourish, spring and early summer.',
  'bird-thrush': 'Song thrush: repeated phrases, spring evenings.',
  'bird-tit': 'Great tit (teacher-teacher) or blue tit: short calls, all year.',
  'bird-woodpecker': 'Woodpecker drumming, spring; calls all year.',
  'bird-cuckoo': 'Cuckoo, far off: late spring only.',
  'bird-pigeon': 'Wood pigeon cooing: lazy summer afternoons.',
  'bird-crow': 'Crow or raven: winter\u2019s voice, now and then, far.',
  wind: 'For comparison with the synthesized wind (which will follow the visible gusts): wind in leaves, in bare winter trees.',
};

export async function natureSection(root: HTMLElement): Promise<void> {
  const h = (tag: string, text = '', cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  root.append(h('h2', 'Nature recordings (Freesound, CC0)'));
  root.append(
    h(
      'p',
      'Candidates found by search, all CC0. These are Freesound’s MP3 previews; the picked ones are later fetched as originals and cut into loops. Vote pick / maybe / no and note what you hear (e.g. "nice from 0:40", "a car at 1:10", "too close").',
      'note',
    ),
  );
  let all: Candidate[] = [];
  try {
    all = (await (await fetch('/scripts/sound/raw/fs/candidates.json')).json()) as Candidate[];
  } catch {
    root.append(h('p', 'No candidates yet: run bun scripts/sound/freesound.ts', 'note'));
    return;
  }
  const cats = [...new Set(all.map((c) => c.category))];
  for (const cat of cats) {
    const panel = h('div', '', 'panel');
    panel.id = cat;
    panel.append(h('h3', cat), h('p', USE[cat] ?? '', 'note'));
    for (const c of all.filter((x) => x.category === cat)) {
      const row = h('div', '', 'cand');
      const left = h('div');
      const a = document.createElement('a');
      a.href = c.url;
      a.target = '_blank';
      a.textContent = c.name;
      a.style.color = 'inherit';
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'none';
      audio.src = '/scripts/sound/raw/fs/' + c.file;
      // one at a time
      audio.onplay = () => document.querySelectorAll('audio').forEach((x) => x !== audio && x.pause());
      const min = `${Math.floor(c.duration / 60)}:${String(Math.round(c.duration % 60)).padStart(2, '0')}`;
      left.append(
        h('div').appendChild(a).parentElement!,
        h(
          'div',
          `${c.username} · ${min} · ${c.downloads} downloads · ${c.rating ? c.rating.toFixed(1) + '★' : 'unrated'} · ${c.tags.slice(0, 8).join(', ')}`,
          'meta',
        ),
        h('div', c.description, 'desc'),
        audio,
        noteInput(
          () => picks.nature[c.id]?.note,
          (v) => ((picks.nature[c.id] ??= { category: cat, name: c.name }).note = v),
        ),
      );
      row.append(
        left,
        voteButtons(
          () => picks.nature[c.id]?.vote,
          (v) => ((picks.nature[c.id] ??= { category: cat, name: c.name }).vote = v),
        ),
      );
      panel.append(row);
    }
    root.append(panel);
  }
}
