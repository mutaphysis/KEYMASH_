// The forest's sound: the piano (music.ts) and the wind (wind.ts), set once a frame from what the forest is (mood.ts).
// One bus for all of it, registered with the engine so mute and stop reach it; the wind (and what else is above
// ground) passes a lowpass that closes as the camera goes into the soil, and snow takes the highs of everything.
import type { AudioEngine } from '../../../engine/audio';
import { hash } from '../../../lang/rng';
import { moodOf } from './mood';
import type { Listening } from './mood';
import { Music, loadPiano } from './music';
import { WindVoice } from './wind';

/** the music's and the wind's level at full mood (the lab's volume, 0.8; the piano 15% under it, user, 3 Dec) */
const MUSIC = 0.68;
const NATURE = 0.8;
/** the lowpass of what is above ground, open and deep in the soil (Hz), and its level there */
const OPEN = 18000;
const BURIED = 350;
const BURIED_LEVEL = 0.4;
/** snow's lowpass on everything at its fullest (Hz) */
const SNOWED = 4000;
/** seconds: how quickly the sound follows the mood (the wind its own gusts quicker) */
const FOLLOW = 0.8;
/** how often the music is scheduled while frames don't come (a hidden tab), ms */
const TICK = 500;

interface Chain {
  ctx: AudioContext;
  bus: GainNode;
  hush: BiquadFilterNode;
  muffle: BiquadFilterNode;
  nature: GainNode;
  music: Music;
  wind: WindVoice | null;
}

export class ForestSound {
  private c: Chain | null = null;
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private audio: AudioEngine) {}

  /** the forest runs: the bus up, the wind blowing, the piano in once it is decoded (loading since the mode opened) */
  start(): void {
    const c = this.chain();
    if (!c) return;
    this.running = true;
    const t = c.ctx.currentTime;
    c.bus.gain.cancelScheduledValues(t);
    c.bus.gain.setTargetAtTime(this.audio.muted ? 0 : 1, t, 0.6);
    c.wind ??= new WindVoice(c.ctx, c.nature);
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
    c.music.play(hash(`${slice}\u0000${src}`), m.season, m.night, landsIn);
    c.music.tick();
    c.music.level.gain.setTargetAtTime(MUSIC * m.music, t, FOLLOW);
    c.wind?.set(m.wind);
    c.muffle.frequency.setTargetAtTime(OPEN * Math.pow(BURIED / OPEN, m.muffle), t, FOLLOW / 2);
    c.nature.gain.setTargetAtTime(NATURE * m.nature * (1 - (1 - BURIED_LEVEL) * m.muffle), t, FOLLOW / 2);
    c.hush.frequency.setTargetAtTime(OPEN * Math.pow(SNOWED / OPEN, m.hush), t, FOLLOW * 2);
  }

  /** the piano as light, as it is heard now (0 while stopped): its notes' swell, as loud as the music plays */
  light(): number {
    const c = this.c;
    if (!c || !this.running || this.audio.muted) return 0;
    const ctx = c.ctx;
    // the audio clock's time at the speakers now: the output timestamp's, moved on by the time since it was taken
    const ts = ctx.getOutputTimestamp?.();
    const heard =
      ts?.contextTime !== undefined && ts.performanceTime !== undefined
        ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000
        : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    return c.music.swell(heard) * Math.min(1, c.music.level.gain.value / MUSIC);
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
    const wind = c.wind;
    c.wind = null;
    if (wind) setTimeout(() => wind.stop(), 2000);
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
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = OPEN;
    muffle.connect(hush);
    const nature = ctx.createGain();
    nature.gain.value = NATURE;
    nature.connect(muffle);
    this.c = { ctx, bus, hush, muffle, nature, music: new Music(ctx, hush), wind: null };
    return this.c;
  }
}
