// The sound lab's page: its sections, each a module, and the picks they save.
import { loadPicks, picks, save } from './picks';
import { pianoSection } from './piano';
import { natureSection } from './nature';
import { windSection } from './wind';
import { rainSection } from './rain';
import { forestSection } from './forest';
import { composerSection } from './composer';

await loadPicks();
const root = document.getElementById('sections')!;
const sections: [string, (el: HTMLElement) => Promise<void>][] = [
  ['forest', forestSection],
  ['piano', pianoSection],
  ['composer', composerSection],
  ['wind', windSection],
  ['rain', rainSection],
  ['nature', natureSection],
];
const nav = document.getElementById('nav')!;
for (const [id, make] of sections) {
  const el = document.createElement('section');
  el.id = 'sec-' + id;
  root.append(el);
  const a = document.createElement('a');
  a.href = '#sec-' + id;
  a.textContent = id;
  nav.append(a);
  await make(el);
}

// free notes, for anything the buttons don't catch
const notes = document.createElement('section');
notes.innerHTML = '<h2>Anything else</h2>';
const ta = document.createElement('textarea');
ta.rows = 5;
ta.style.cssText = 'width:100%;background:#111;color:inherit;border:1px solid #34322a;border-radius:6px;padding:8px;font:inherit';
ta.placeholder = 'what you liked, what to try next…';
ta.value = picks.notes.general ?? '';
ta.oninput = () => {
  picks.notes.general = ta.value;
  save();
};
notes.append(ta);
root.append(notes);
