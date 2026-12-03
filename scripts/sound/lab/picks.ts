// What the listener decided in the lab, saved to scripts/sound/picks.json through the lab server (lab.ts).

export type Vote = 'pick' | 'maybe' | 'no';
export interface Picks {
  /** per piano set: a vote and a note */
  piano: Record<string, { vote?: Vote; note?: string }>;
  /** the piano settings last used */
  tone?: Record<string, number | boolean>;
  /** per Freesound id */
  nature: Record<string, { vote?: Vote; note?: string; category: string; name: string }>;
  /** per composer variant (and other music experiments): a vote and a note */
  music: Record<string, { vote?: Vote; note?: string }>;
  /** free notes per section */
  notes: Record<string, string>;
}

export const picks: Picks = { piano: {}, nature: {}, music: {}, notes: {} };

export async function loadPicks(): Promise<void> {
  const got = (await (await fetch('/__sound/picks')).json()) as Partial<Picks>;
  Object.assign(picks, { piano: {}, nature: {}, music: {}, notes: {} }, got);
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** saves soon (typing in a note saves once it pauses) */
export function save(): void {
  clearTimeout(timer);
  const el = document.getElementById('saved')!;
  el.textContent = 'saving…';
  timer = setTimeout(async () => {
    await fetch('/__sound/picks', { method: 'POST', body: JSON.stringify(picks) });
    el.textContent = 'saved ' + new Date().toLocaleTimeString();
  }, 400);
}

/** pick / maybe / no buttons; clicking the chosen one again clears it */
export function voteButtons(get: () => Vote | undefined, set: (v: Vote | undefined) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'vote';
  const btns = (['pick', 'maybe', 'no'] as const).map((v) => {
    const b = document.createElement('button');
    b.textContent = v;
    b.className = v;
    b.onclick = () => {
      set(get() === v ? undefined : v);
      paint();
      save();
    };
    box.append(b);
    return b;
  });
  const paint = () => btns.forEach((b) => b.classList.toggle('on', b.textContent === get()));
  paint();
  return box;
}

export function noteInput(get: () => string | undefined, set: (s: string) => void, placeholder = 'note…'): HTMLInputElement {
  const i = document.createElement('input');
  i.type = 'text';
  i.placeholder = placeholder;
  i.value = get() ?? '';
  i.oninput = () => {
    set(i.value);
    save();
  };
  return i;
}
