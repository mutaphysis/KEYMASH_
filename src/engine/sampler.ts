// A sampled instrument: recorded notes a few semitones apart, each played at the pitch asked for by its playback
// rate. Made for a soft piano: velocity picks the recorded layer (a harder strike is brighter, not only louder), sets
// loudness and how dark the note is (a felt hammer is dull when played softly), the hammer's first milliseconds are
// rounded off, and a sustain pedal holds released notes. It knows no
// mode and no engine: it plays into the node it is given, on any context (an OfflineAudioContext renders previews).

/** one velocity layer: the notes recorded at one strength, root note (MIDI) → its buffer; played up to velocity
 * `upTo` (0 … 1) */
export interface SampleLayer {
  upTo: number;
  buffers: Map<number, AudioBuffer>;
}
/** the recordings, softest layer first, and the loudness that levels the set. `curve`: how loudness follows velocity
 * within a layer (vel^curve); with several layers the recordings already grow louder, so it is flatter */
export interface SampleSet {
  layers: SampleLayer[];
  gain: number;
  curve: number;
}

/** how a sampler shapes its notes */
export interface SamplerTone {
  /** the lowpass's cutoff (Hz) at the softest and the loudest note: soft is dark */
  dark: number;
  bright: number;
  /** seconds over which a note fades in: 0 keeps the hammer's click, a few ms softens it like felt */
  attack: number;
  /** seconds a released note takes to fall silent (the damper) */
  release: number;
  /** the most notes sounding at once; the oldest quiet one makes way */
  voices: number;
}
export const SOFT_PIANO: SamplerTone = { dark: 700, bright: 7000, attack: 0.006, release: 0.35, voices: 40 };

/** a note that sounds: release() lets it go (held on while the pedal is down) */
export interface Voice {
  release(t: number): void;
}

interface Playing {
  midi: number;
  start: number;
  vel: number;
  /** when the hand let it go, while the pedal held it and no pedal-up after was known yet (it fades at the next) */
  held: number | null;
  /** fading out: gone at `ends` */
  ends: number;
  src: AudioBufferSourceNode;
  amp: GainNode;
}

/** where a buffer's sound starts: recordings and AAC's encoder delay leave silence ahead of the hammer */
function onset(b: AudioBuffer): number {
  const d = b.getChannelData(0);
  const n = Math.min(d.length, Math.floor(b.sampleRate * 0.3));
  for (let i = 0; i < n; i++) if (Math.abs(d[i]!) > 0.002) return Math.max(0, i / b.sampleRate - 0.002);
  return 0;
}

export class Sampler {
  tone: SamplerTone;
  private roots: number[][] = [];
  private set: SampleSet | null = null;
  private onsets = new Map<AudioBuffer, number>();
  private playing: Playing[] = [];
  /** the pedal's moves by time, as scheduled (older ones dropped) */
  private moves: { t: number; down: boolean }[] = [];

  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: AudioNode,
    tone: SamplerTone = SOFT_PIANO,
  ) {
    this.tone = { ...tone };
  }

  get ready(): boolean {
    return this.set !== null;
  }

  use(set: SampleSet): void {
    this.set = set;
    this.roots = set.layers.map((l) => [...l.buffers.keys()].sort((a, b) => a - b));
    for (const l of set.layers) for (const b of l.buffers.values()) if (!this.onsets.has(b)) this.onsets.set(b, onset(b));
  }

  /** the nearest recorded root to midi (ties: the one below, shifted up sounds brighter than down sounds dull) */
  private rootOf(roots: number[], midi: number): number {
    let best = roots[0]!;
    for (const r of roots)
      if (Math.abs(r - midi) < Math.abs(best - midi) || (Math.abs(r - midi) === Math.abs(best - midi) && r < best)) best = r;
    return best;
  }

  /** plays midi at time t, vel 0 … 1, pan -1 … 1; a note outside a set's range is shifted from its nearest root */
  noteOn(midi: number, vel: number, t: number, pan = 0): Voice {
    const none = { release() {} };
    const set = this.set;
    if (!set || !set.layers.length || !(vel > 0)) return none;
    const ctx = this.ctx;
    t = Math.max(t, ctx.currentTime);
    vel = Math.min(1, vel);
    let k = set.layers.findIndex((l) => vel <= l.upTo);
    if (k < 0) k = set.layers.length - 1;
    const roots = this.roots[k]!;
    if (!roots.length) return none;
    const root = this.rootOf(roots, midi);
    const buf = set.layers[k]!.buffers.get(root)!;
    const tone = this.tone;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, (midi - root) / 12);
    // felt: soft notes dark, loud ones open; a high note keeps a few of its own harmonics however soft
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.5;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    lp.frequency.value = Math.max(tone.dark + (tone.bright - tone.dark) * vel * vel, f * 3);
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const peak = set.gain * Math.pow(vel, set.curve);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + tone.attack + 0.0005);
    const pan2 = ctx.createStereoPanner();
    pan2.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(lp).connect(amp).connect(pan2).connect(this.out);
    const startAt = this.onsets.get(buf) ?? 0;
    src.start(t, startAt);
    const ends = t + (buf.duration - startAt) / src.playbackRate.value;
    const p: Playing = { midi, start: t, vel, held: null, ends, src, amp };
    src.onended = () => {
      pan2.disconnect();
      const i = this.playing.indexOf(p);
      if (i >= 0) this.playing.splice(i, 1);
    };
    // the same key struck again damps the string it rang on. Notes come scheduled out of order (a bar ahead, an
    // answer in between): one struck later than this one damps this one when it comes, not the other way round,
    // which choked the later note as it began
    let next = Infinity;
    for (const q of this.playing)
      if (q.midi !== midi || q.ends <= t) continue;
      else if (q.start <= t) this.fade(q, t, 0.08);
      else next = Math.min(next, q.start);
    if (next < Infinity) this.fade(p, next, 0.08);
    this.playing.push(p);
    this.steal(t);
    return { release: (rt: number) => this.up(p, rt) };
  }

  /** the sustain pedal at time t: down holds every note let go from then on, up lets them all fall silent. Moves are
   * kept by time, so a note released ahead hears the pedal as it will be then; schedule a span's pedal before the
   * notes let go in it (a note's damper is set when it is released: a move added after can't hold it any more) */
  pedal(down: boolean, t: number): void {
    const keep = this.ctx.currentTime - 1;
    let i = this.moves.length;
    while (i > 0 && this.moves[i - 1]!.t > t) i--;
    this.moves.splice(i, 0, { t, down });
    // what's long past: only the last move before now still says where the pedal is
    while (this.moves.length > 1 && this.moves[1]!.t < keep) this.moves.shift();
    if (down) return;
    for (const p of this.playing)
      if (p.held !== null && p.held <= t) {
        p.held = null;
        this.fade(p, t, this.tone.release);
      }
  }

  /** whether the pedal is down at t */
  private downAt(t: number): boolean {
    let down = false;
    for (const m of this.moves) {
      if (m.t > t) break;
      down = m.down;
    }
    return down;
  }

  /** everything silent within `sec` */
  hush(t: number, sec = 0.5): void {
    for (const p of this.playing) this.fade(p, t, sec);
  }

  /** the notes scheduled to start after `t` never sound (what was scheduled ahead of a piece that ends) */
  cancel(t: number): void {
    this.playing = this.playing.filter((p) => {
      if (p.start <= t) return true;
      p.src.onended = null;
      try {
        p.src.stop();
      } catch {
        /* never started */
      }
      p.amp.disconnect();
      return false;
    });
  }

  /** the hand lets go at t: the damper falls then, or with the pedal's next rise if it is down then */
  private up(p: Playing, t: number): void {
    if (!this.downAt(t)) return this.fade(p, t, this.tone.release);
    const rise = this.moves.find((m) => m.t > t && !m.down);
    if (rise) this.fade(p, rise.t, this.tone.release);
    else p.held = t;
  }

  private fade(p: Playing, t: number, sec: number): void {
    t = Math.max(t, p.start + this.tone.attack + 0.001);
    if (t + sec >= p.ends) return;
    p.amp.gain.cancelScheduledValues(t);
    p.amp.gain.setTargetAtTime(0, t, sec / 4);
    p.ends = t + sec;
    try {
      p.src.stop(t + sec + 0.05);
    } catch {
      /* already stopped */
    }
  }

  /** too many notes sounding at t: the oldest of the quietest make way, quickly but not with a click (notes scheduled
   * after t don't sound yet: their own noteOn counted them) */
  private steal(t: number): void {
    const live = this.playing.filter((p) => p.start <= t && p.ends > t);
    if (live.length <= this.tone.voices) return;
    live.sort((a, b) => a.vel * 0.5 + a.start * 0.1 - (b.vel * 0.5 + b.start * 0.1));
    for (const p of live.slice(0, live.length - this.tone.voices)) this.fade(p, t, 0.05);
  }
}

/** decodes a set from URLs: its layers softest first, each up to a velocity, root note → URL */
export async function loadSampleSet(
  ctx: BaseAudioContext,
  layers: { upTo: number; notes: Record<number, string> }[],
  gain = 1,
  fetchBytes: (url: string) => Promise<ArrayBuffer> = async (u) => (await fetch(u)).arrayBuffer(),
): Promise<SampleSet> {
  const decoded = await Promise.all(
    layers.map(async (l) => ({
      upTo: l.upTo,
      buffers: new Map(
        await Promise.all(
          Object.entries(l.notes).map(async ([m, url]) => [Number(m), await ctx.decodeAudioData(await fetchBytes(url))] as const),
        ),
      ),
    })),
  );
  return { layers: decoded, gain, curve: layers.length > 1 ? 0.8 : 1.6 };
}
