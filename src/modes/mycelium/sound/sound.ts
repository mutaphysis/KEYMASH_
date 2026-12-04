// The forest's sound: the piano (music.ts), the wind (wind.ts), the rain (rain.ts) and the crickets (crickets.ts),
// set once a frame from what the forest is (mood.ts).
// One bus for all of it, registered with the engine so mute and stop reach it; the wind (and what else is above
// ground) is heard two ways, open and through the earth (dull), crossfaded as the camera goes into the soil; snow
// takes the highs of everything.
import type { AudioEngine } from '../../../engine/audio';
import { hash } from '../../../lang/rng';
import type { PianoLight } from '../layer';
import { moodOf } from './mood';
import type { Listening } from './mood';
import { Music, loadPiano } from './music';
import type { MusicInfo } from './music';
import { CricketVoice } from './crickets';
import { RainVoice } from './rain';
import { WindVoice } from './wind';

/** the music's and the wind's level at full mood (the lab's volume, 0.8; the piano 15% under it, user, 3 Dec) */
const MUSIC = 0.68;
const NATURE = 0.8;
/** what is above ground heard through the earth: two gentle lowpasses (Hz; no resonance), and its level. A crossfade
 * to it, not one lowpass swept down: a filter swept over the rain's noise whooshed like a synth, and its highs were
 * back while the camera was still deep in the soil (user, 3 Dec) */
const OPEN = 18000;
const BURIED = [600, 350] as const;
const BURIED_LEVEL = 0.4;
/** seconds: how quickly the open sound comes in as the camera comes up (slowly: the rain's hiss should not jump at
 * it) and goes as it goes down */
const SURFACE = 1.2;
const SINK = 0.4;
/** snow's lowpass on everything at its fullest (Hz) */
const SNOWED = 4000;
/** seconds: how quickly the sound follows the mood (the wind its own gusts quicker) */
const FOLLOW = 0.8;
/** how often the music is scheduled while frames don't come (a hidden tab), ms */
const TICK = 500;
/** a mushroom's answer is scheduled this far ahead (seconds: within what the music has scheduled), and comes at most
 * once in this many */
const ANSWER_AHEAD = 1.2;
const ANSWER_GAP = 4;

interface Chain {
  ctx: AudioContext;
  bus: GainNode;
  hush: BiquadFilterNode;
  /** above ground heard open, and through the earth */
  open: GainNode;
  buried: GainNode;
  nature: GainNode;
  music: Music;
  wind: WindVoice | null;
  rain: RainVoice | null;
  crickets: CricketVoice | null;
}

export class ForestSound {
  private c: Chain | null = null;
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** the mushrooms' lives answered (Listening.blooms ids), the piece they were answered in, and when the last was */
  private answered = new Set<string>();
  private answeredIn = 0;
  private lastAnswer = -Infinity;
  private bands = new Float32Array(4);
  /** when the light last read the notes (heard time; -Infinity while it didn't): its accents count each chord once */
  private lit = -Infinity;

  constructor(private audio: AudioEngine) {}

  /** what the music is doing (the sound lab's read-out), null before the forest has run */
  musicInfo(): MusicInfo | null {
    return this.c?.music.info() ?? null;
  }

  /** the forest runs: the bus up, the wind blowing, the piano in once it is decoded (loading since the mode opened) */
  start(): void {
    const c = this.chain();
    if (!c) return;
    this.running = true;
    const t = c.ctx.currentTime;
    c.bus.gain.cancelScheduledValues(t);
    c.bus.gain.setTargetAtTime(this.audio.muted ? 0 : 1, t, 0.6);
    c.wind ??= new WindVoice(c.ctx, c.nature);
    c.rain ??= new RainVoice(c.ctx, c.nature);
    c.crickets ??= new CricketVoice(c.ctx, c.nature);
    if (!c.music.ready)
      loadPiano()
        .then((set) => c.music.use(set))
        .catch(() => {}); // no piano: the forest plays without one, RUN tries again
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.running) c.music.tick();
    }, TICK);
  }

  /** once a frame: the voices eased toward what the forest is now */
  frame(l: Listening, src: string, slice: number, landsIn: number): void {
    const c = this.c;
    if (!c || !this.running) return;
    const m = moodOf(l);
    const t = c.ctx.currentTime;
    // a piece per slice of a text: on a journey a bridge plays into the next forest's, which starts as it lands
    const seed = hash(`${slice}\u0000${src}`);
    c.music.play(seed, m.style, m.night, landsIn);
    this.answer(c, l, seed);
    c.music.tick();
    c.music.level.gain.setTargetAtTime(MUSIC * m.music, t, FOLLOW);
    c.wind?.set(m.wind);
    c.rain?.set(m.rain);
    c.crickets?.set(m.crickets);
    // the open sound only near the surface: eased, so its highs come in over the last stretch up, not at once
    const u = 1 - m.muffle;
    const open = u * u * u;
    const level = Math.sin((open * Math.PI) / 2);
    const tau = level > c.open.gain.value ? SURFACE : SINK;
    c.open.gain.setTargetAtTime(level, t, tau);
    c.buried.gain.setTargetAtTime(BURIED_LEVEL * Math.cos((open * Math.PI) / 2), t, tau);
    c.nature.gain.setTargetAtTime(NATURE * m.nature, t, FOLLOW / 2);
    c.hush.frequency.setTargetAtTime(OPEN * Math.pow(SNOWED / OPEN, m.hush), t, FOLLOW * 2);
  }

  /** a mushroom coming up in view: the piano answers as it does (music.ts answer), scheduled to be heard then; each
   * life once, at most one every ANSWER_GAP seconds */
  private answer(c: Chain, l: Listening, seed: number): void {
    if (this.answeredIn !== seed) {
      this.answered.clear();
      this.answeredIn = seed;
    }
    const now = heard(c.ctx);
    for (const b of l.blooms) {
      if (b.in <= 0 || b.in > ANSWER_AHEAD || this.answered.has(b.id)) continue;
      this.answered.add(b.id);
      const at = now + b.in;
      if (at - this.lastAnswer < ANSWER_GAP) continue;
      this.lastAnswer = at;
      c.music.answer(at);
    }
  }

  /** the piano as light, as it is heard now, into `out` (zero while stopped): its notes' swell, all and per band, as
   * loud as the music plays */
  light(out: PianoLight): void {
    const c = this.c;
    if (!c || !this.running || this.audio.muted) {
      out.beat = 0;
      out.bands.fill(0);
      out.accent = 0;
      this.lit = -Infinity;
      return;
    }
    const b = this.bands;
    const now = heard(c.ctx);
    c.music.swell(now, b);
    const k = Math.min(1, c.music.level.gain.value / MUSIC);
    // a chord struck since the last frame; the first frame after a pause takes none of what went before
    out.accent = this.lit === -Infinity ? 0 : c.music.accent(this.lit, now) * k;
    this.lit = now;
    out.beat = b[3]! * k;
    for (let i = 0; i < 3; i++) out.bands[i] = b[i]! * k;
  }

  /** the beads' pace for the music playing: one a bar (periods a second; one every two beats ran too fast); null while
   * none plays */
  beadRate(): number | null {
    const bpm = this.running ? this.c?.music.tempo : null;
    return bpm ? bpm / 240 : null;
  }

  /** the forest stopped: everything fades (the engine's stop fades the bus too), the wind's sources end after it */
  stop(): void {
    this.running = false;
    clearInterval(this.timer);
    const c = this.c;
    if (!c) return;
    c.bus.gain.setTargetAtTime(0, c.ctx.currentTime, 0.35);
    c.music.rest();
    const { wind, rain, crickets } = c;
    c.wind = c.rain = c.crickets = null;
    setTimeout(() => {
      wind?.stop();
      rain?.stop();
      crickets?.stop();
    }, 2000);
  }

  /** the nodes, made once the engine has its context (RUN made it) */
  private chain(): Chain | null {
    if (this.c) return this.c;
    const ctx = this.audio.ctx;
    if (!ctx) return null;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.audio.master);
    this.audio.registerBus(bus);
    const hush = ctx.createBiquadFilter();
    hush.type = 'lowpass';
    hush.frequency.value = OPEN;
    hush.connect(bus);
    const nature = ctx.createGain();
    nature.gain.value = NATURE;
    const open = ctx.createGain();
    nature.connect(open).connect(hush);
    const buried = ctx.createGain();
    buried.gain.value = 0;
    let earth: AudioNode = nature;
    for (const f of BURIED) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = f;
      lp.Q.value = 0.5;
      earth = earth.connect(lp);
    }
    earth.connect(buried).connect(hush);
    this.c = { ctx, bus, hush, open, buried, nature, music: new Music(ctx, hush), wind: null, rain: null, crickets: null };
    return this.c;
  }
}

/** the audio clock's time at the speakers now: the output timestamp's, moved on by the time since it was taken. Only
 * while the context runs and has rendered: before its first block the timestamp is 0, and while suspended it stands
 * still as performance.now() goes on, running ahead of the clock (an answer then waited as long as the suspension
 * lasted). Never past currentTime: nothing later has been played. */
export function heard(ctx: AudioContext): number {
  const ts = ctx.state === 'running' ? ctx.getOutputTimestamp?.() : undefined;
  const taken = ts?.performanceTime ?? 0;
  const at =
    ts?.contextTime !== undefined && taken > 0
      ? ts.contextTime + (performance.now() - taken) / 1000
      : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  return Math.min(at, ctx.currentTime);
}
