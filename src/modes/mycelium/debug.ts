// MYCELIUM_'s debug menu, dev builds only (player.ts imports it under import.meta.env.DEV, so it never reaches a
// production chunk): a corner button opening a popover (the browser's own: no open or close code here, Escape and a
// click outside close it) with every knob the forest has, to look at one thing at a time.
//
// - Climate: a weather to pick (the simulation's own spells, SPELLS, rain and snow apart: the sliders pinned to it),
//   then each slider shows the live value and follows it; moving one pins it (the renderer's goal: the live climate
//   as it is then with the pins in it, eased like an edit, or at once), its section's reset hands it back to the
//   text. While the clock runs, the time and the season move the clock itself (setClock), not pinned.
// - Clock: the forest's own clock (climate.ts CLIMATE_RATES: the day, the weather's spells, what the weather leaves
//   building up), each part to stop; the seasons on a clock of their own too (else they move only with the journeys).
// - Wind: its breeze and gusts scaled.
// - Layers: each kind of layer, and the canopy, drawn or not.
// - View: the wireframe and its legend; a journey now (as Space does); the pixel budget held at a rung; the live
//   values read out.
import { CLIMATE_RATES, CLOCK, SPELLS } from './climate';
import type { ClimateChange, ClimateNow, ClimateRates, Weather } from './climate';
import type { ForestRenderer } from './render';
import { LADDER } from '../../ui/budget';
import { t } from './messages';
import { iconEl } from '../../ui/icon';
import { checks, head, panel, readout, row, section, small, value } from './debug.css';
import { debugCorner, wireLegend } from './theme.css';

/** what the menu needs of its player */
export interface DebugHost {
  r: ForestRenderer;
  wrap: HTMLElement;
  /** the director, while one moves the forest on: a journey now, what the camera does (its story's shot) */
  director(): { moveOn(): void; readonly shot: string } | null;
}

type Key = 'day' | 'year' | Exclude<keyof Weather, 'snows'>;
/** a climate slider: what it moves, its range, how its value reads */
interface Knob {
  key: Key;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const SEASONS = ['summer', 'turning', 'autumn', 'winter', 'spring'];
const KNOBS: readonly Knob[] = [
  {
    key: 'day',
    min: 0,
    max: 0.999,
    step: 0.002,
    show: (v) => `${String(Math.floor(v * 24)).padStart(2, '0')}:${String(Math.floor((v * 1440) % 60)).padStart(2, '0')}`,
  },
  { key: 'year', min: 0, max: 3.99, step: 0.01, show: (v) => SEASONS[v >= 3.5 ? 4 : Math.floor(v)]! },
  { key: 'cloud', min: 0, max: 1, step: 0.01, show: pct },
  { key: 'fall', min: 0, max: 1, step: 0.01, show: pct },
  { key: 'storm', min: 0, max: 1, step: 0.01, show: pct },
  { key: 'fog', min: 0, max: 1, step: 0.01, show: pct },
  { key: 'mist', min: 0, max: 1, step: 0.01, show: pct },
  { key: 'dir', min: -1, max: 1, step: 0.01, show: (v) => (v > 0.05 ? '→' : v < -0.05 ? '←' : '·') + Math.abs(v).toFixed(2) },
];

/** the weathers to pick: each pins the sliders to one of the simulation's spells (its wind direction left alone);
 * a fall as rain or as snow */
const WEATHERS: Record<string, Omit<Weather, 'dir'>> = {
  clear: SPELLS.clear,
  cloud: SPELLS.cloud,
  fog: SPELLS.fog,
  rain: SPELLS.fall,
  snow: { ...SPELLS.fall, snows: true },
  storm: SPELLS.storm,
};
/** the select's values besides WEATHERS: the text's weather (no pins), and the sliders' own (pinned one by one) */
const TEXT = '';
const OWN = 'own';

export class DebugMenu {
  readonly button: HTMLElement;
  private panel: HTMLElement;
  private legend: HTMLElement;
  private change: ClimateChange = {};
  private snap = false;
  private sliders = new Map<Key, { input: HTMLInputElement; out: HTMLElement; line: HTMLElement }>();
  private snows!: HTMLInputElement;
  private weather!: HTMLSelectElement;
  private text!: HTMLElement;
  private shown = 0;
  /** the slider being dragged, if any */
  private held: HTMLInputElement | null = null;
  private fps = 60;

  constructor(private host: DebugHost) {
    const button = document.createElement('km-button');
    button.className = debugCorner;
    button.setAttribute('variant', 'corner');
    button.setAttribute('icon', 'lab');
    button.style.display = 'none'; // shown while this mode plays
    this.button = button;
    this.panel = document.createElement('div');
    this.panel.className = panel;
    this.panel.popover = 'auto';
    this.panel.id = 'mycelium-debug';
    this.legend = document.createElement('div');
    this.legend.className = wireLegend;
    this.build();
    host.wrap.append(button, this.legend, this.panel);
    // km-button renders its inner <button> when connected: the invoker is that one
    queueMicrotask(() => {
      const b = (button as HTMLElement & { button: HTMLButtonElement }).button;
      b.title = b.ariaLabel = t('debugMenu');
      b.popoverTargetElement = this.panel;
    });
  }

  /** the button belongs to this mode's stage: shown while it plays, the legend while the wireframe draws */
  show(on: boolean): void {
    this.button.style.display = on ? '' : 'none';
    this.legend.classList.toggle('on', on && this.host.r.wire);
    if (!on) this.panel.hidePopover();
  }

  /** each frame: the sliders follow what they don't pin, the readout the live climate (a few times a second) */
  tick(dt: number): void {
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    if (!this.panel.matches(':popover-open')) return;
    if ((this.shown += dt) < 0.2) return;
    this.shown = 0;
    const c = this.host.r.climateNow();
    if (!c) return;
    for (const k of KNOBS) {
      const s = this.sliders.get(k.key)!;
      const pinned = this.pinned(k.key) !== undefined;
      // a pinned time or season sets where the clock starts from: while it runs, the slider shows it running on
      const clock = this.runs(k.key);
      const v = pinned && !clock ? Number(s.input.value) : this.live(c, k.key);
      if (clock && this.held !== s.input) s.input.value = String(v);
      if (!pinned) s.input.value = String(v);
      s.out.textContent = k.show(v);
      s.line.classList.toggle('pinned', pinned);
    }
    if (this.change.weather?.snows === undefined) this.snows.checked = c.weather.snows;
    const f = (v: number) => v.toFixed(2);
    this.text.textContent = [
      `night ${f(c.night)}  sun ${f(c.sun.strength)}  slant ${f(c.sun.slant)}`,
      `rain ${f(c.rain)}  snow ${f(c.snow)}  fog ${f(c.fog)}  cloud ${f(c.cloud)}`,
      `wet ${f(c.wet)}  soak ${c.soak.toFixed(0)}  pack ${f(c.pack)}`,
      `season ${f(c.season)}  breeze ${f(c.wind.breeze)}  gust ${f(c.wind.gust)}`,
      `camera ${this.host.director()?.shot ?? '-'}  ${this.fps.toFixed(0)} fps`,
      `scene ${this.host.r.sceneSize.w} × ${this.host.r.sceneSize.h}`,
    ].join('\n');
  }

  /** whether slider k's value runs on a clock: the time while the day runs, the season while the seasons do */
  private runs(k: Key): boolean {
    const rates = this.host.r.debug.rates ?? CLIMATE_RATES;
    return (k === 'day' && rates.day > 0) || (k === 'year' && rates.year > 0);
  }

  private live(c: ClimateNow, k: Key): number {
    return k === 'day' || k === 'year' ? c[k] : c.weather[k];
  }

  private pinned(k: Key): number | undefined {
    return k === 'day' || k === 'year' ? this.change[k] : this.change.weather?.[k];
  }

  /** the overrides to the renderer: the goal it eases to (or jumps to) */
  private apply(): void {
    const r = this.host.r;
    const empty = this.change.day === undefined && this.change.year === undefined;
    r.debug.climate =
      empty && !Object.keys(this.change.weather ?? {}).length ? null : { ...this.change, weather: { ...this.change.weather } };
    if (this.snap) r.snapClimate();
  }

  private build(): void {
    const climate = this.section(t('debugClimate'), () => {
      this.change = {};
      this.weather.value = TEXT;
      this.apply();
    });
    climate.append(this.weatherSelect());
    for (const k of KNOBS) {
      const line = document.createElement('div');
      line.className = row;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(k.min);
      input.max = String(k.max);
      input.step = String(k.step);
      input.addEventListener('input', () => {
        const v = Number(input.value);
        // while the clock runs, the time and the season move the clock itself, straight there: no goal, no easing
        // (each step of a drag eased anew, and backwards it went round the whole day), and nothing pinned
        if (this.runs(k.key)) {
          this.host.r.setClock(k.key === 'day' ? v : undefined, k.key === 'year' ? v : undefined);
          return;
        }
        if (k.key === 'day' || k.key === 'year') this.change[k.key] = v;
        else {
          this.change.weather = { ...this.change.weather, [k.key]: v };
          if (k.key !== 'dir') this.weather.value = OWN;
        }
        this.apply();
      });
      // while it is held, the slider is the hand's: the clock doesn't pull it along
      input.addEventListener('pointerdown', () => (this.held = input));
      for (const ev of ['pointerup', 'pointercancel', 'change'] as const) input.addEventListener(ev, () => (this.held = null));
      const out = document.createElement('span');
      out.className = value;
      line.append(this.label(k.key), input, out);
      climate.append(line);
      this.sliders.set(k.key, { input, out, line });
    }
    const flags = document.createElement('div');
    flags.className = checks;
    this.snows = this.check(flags, t('debugSnows'), false, (on) => {
      this.change.weather = { ...this.change.weather, snows: on };
      this.weather.value = OWN;
      this.apply();
    });
    this.check(flags, t('debugSnap'), false, (on) => {
      this.snap = on;
      if (on) this.host.r.snapClimate();
    });
    climate.append(flags);

    // the clock: the forest's own rates (CLIMATE_RATES) by default, each part to stop; the seasons on their own clock
    // too, besides the journeys
    const clock = this.section(t('debugClock'));
    const speeds = document.createElement('div');
    speeds.className = checks;
    const rates = { run: true, seasons: false, spells: true, build: true };
    const set = (): void => {
      const own = CLIMATE_RATES;
      const r: ClimateRates = {
        day: rates.run ? own.day : 0,
        year: rates.seasons ? 1 / (CLOCK.season * 60) : 0,
        weather: rates.spells ? own.weather : 0,
        wet: rates.build ? own.wet : 0,
        soak: rates.build ? own.soak : 0,
        pack: rates.build ? own.pack : 0,
      };
      const same = (Object.keys(r) as (keyof ClimateRates)[]).every((k) => r[k] === own[k]);
      this.host.r.debug.rates = same ? null : r;
    };
    this.check(speeds, t('debugRun', { day: CLOCK.day }), rates.run, (on) => ((rates.run = on), set()));
    this.check(speeds, t('debugSeasons', { season: CLOCK.season }), rates.seasons, (on) => ((rates.seasons = on), set()));
    this.check(speeds, t('debugSpells'), rates.spells, (on) => ((rates.spells = on), set()));
    this.check(speeds, t('debugBuild'), rates.build, (on) => ((rates.build = on), set()));
    clock.append(speeds);

    // the wind: scaled
    const wind = this.section(t('debugWind'));
    const line = document.createElement('div');
    line.className = row;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '4';
    input.step = '0.05';
    input.value = '1';
    const out = document.createElement('span');
    out.className = value;
    out.textContent = '×1.00';
    input.addEventListener('input', () => {
      this.host.r.debug.wind = Number(input.value);
      out.textContent = `×${Number(input.value).toFixed(2)}`;
    });
    const name = document.createElement('span');
    name.textContent = t('debugBreeze');
    line.append(name, input, out);
    wind.append(line);

    // the layers: each kind, and the canopy
    const layers = this.section(t('debugLayers'));
    const kinds = document.createElement('div');
    kinds.className = checks;
    const hidden = this.host.r.debug.hidden;
    for (const id of ['canopy', ...this.host.r.layerIds()])
      this.check(kinds, id, true, (on) => {
        if (on) hidden.delete(id);
        else hidden.add(id);
      });
    layers.append(kinds);

    // the view
    const view = this.section(t('debugView'));
    const tools = document.createElement('div');
    tools.className = checks;
    this.check(tools, t('debugWire'), false, (on) => {
      this.host.r.wire = on;
      this.legend.classList.toggle('on', on);
      this.fillLegend();
    });
    const go = document.createElement('button');
    go.className = small;
    go.textContent = t('debugJourney');
    go.addEventListener('click', () => this.host.director()?.moveOn());
    tools.append(go);
    view.append(tools);
    view.append(this.pixelSelect());
    this.text = document.createElement('div');
    this.text.className = readout;
    view.append(this.text);
  }

  /** the pixel budget: the ladder (steps down as frames come slowly) or held at one rung, to see what a slower device
   * draws (the Apple TV's A12 settles at 600k: 1033 × 581 on a 4K screen) */
  private pixelSelect(): HTMLElement {
    const line = document.createElement('div');
    line.className = row;
    const select = document.createElement('select');
    for (const v of [0, ...LADDER]) {
      const o = document.createElement('option');
      o.value = String(v);
      o.textContent = v ? `${Math.round(v / 1000)}k` : t('debugPixelsAuto');
      select.append(o);
    }
    select.addEventListener('change', () => this.host.r.pinPixels(Number(select.value) || null));
    const name = document.createElement('span');
    name.textContent = t('debugPixels');
    line.append(name, select);
    return line;
  }

  /** the weather picked: one of WEATHERS pins every weather slider but the wind's direction to it; the text's
   * takes those pins away (the time, the season and the direction stay as pinned); `own` is only shown, for
   * sliders pinned one by one */
  private weatherSelect(): HTMLElement {
    const line = document.createElement('div');
    line.className = row;
    const select = (this.weather = document.createElement('select'));
    const option = (v: string, text: string, hidden = false) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = text;
      o.hidden = hidden;
      select.append(o);
    };
    option(TEXT, t('debugWeatherText'));
    for (const name of Object.keys(WEATHERS)) option(name, name);
    option(OWN, t('debugWeatherOwn'), true);
    select.addEventListener('change', () => {
      const dir = this.change.weather?.dir;
      const w = WEATHERS[select.value];
      this.change.weather = w ? { ...w, ...(dir === undefined ? {} : { dir }) } : dir === undefined ? {} : { dir };
      // a pinned slider shows its own value: the spell's
      if (w) for (const [k, s] of this.sliders) if (k in w) s.input.value = String(w[k as keyof typeof w]);
      if (w) this.snows.checked = w.snows;
      this.apply();
    });
    const name = document.createElement('span');
    name.textContent = t('debugWeather');
    line.append(name, select);
    return line;
  }

  /** the wireframe's legend: its materials' colours and triangles (taken when it is turned on) */
  private fillLegend(): void {
    this.legend.replaceChildren(
      ...this.host.r.wireLegend().map((m) => {
        const line = document.createElement('div');
        const [r, g, b, a] = m.color.map((c, i) => (i < 3 ? Math.round(c * 255) : c));
        line.style.color = `rgba(${r},${g},${b},${a})`;
        line.textContent = `■ ${m.name}  ${m.tris} △`;
        return line;
      }),
    );
  }

  private section(title: string, reset?: () => void): HTMLElement {
    const s = document.createElement('div');
    s.className = section;
    const h = document.createElement('div');
    h.className = head;
    const name = document.createElement('span');
    name.textContent = title;
    h.append(name);
    if (reset) {
      const b = document.createElement('button');
      b.className = small;
      b.append(iconEl('undo'));
      b.title = t('debugReset');
      b.addEventListener('click', reset);
      h.append(b);
    }
    s.append(h);
    this.panel.append(s);
    return s;
  }

  private label(k: Key): HTMLElement {
    const l = document.createElement('span');
    l.textContent = k;
    return l;
  }

  private check(into: HTMLElement, text: string, on: boolean, change: (on: boolean) => void): HTMLInputElement {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = on;
    box.addEventListener('change', () => change(box.checked));
    label.append(box, text);
    into.append(label);
    return box;
  }
}
