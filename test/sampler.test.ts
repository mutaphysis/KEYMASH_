// The Sampler's bookkeeping on a stand-in context: which notes it fades, and when. What it sounds like is the sound
// lab's (scripts/sound/lab).
import { expect, test } from 'bun:test';
import { Sampler } from '../src/engine/sampler';

/** an AudioParam that records its fades (setTargetAtTime toward 0: when) */
class Param {
  value = 0;
  fades: number[] = [];
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  cancelScheduledValues(): void {}
  setTargetAtTime(v: number, t: number): void {
    if (v === 0) this.fades.push(t);
  }
}
const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
const fake = {
  currentTime: 0,
  createBufferSource: () => ({ ...node(), buffer: null, playbackRate: new Param(), start() {}, stop() {}, onended: null }),
  createBiquadFilter: () => ({ ...node(), type: '', Q: new Param(), frequency: new Param() }),
  createGain: () => ({ ...node(), gain: new Param() }),
  createStereoPanner: () => ({ ...node(), pan: new Param() }),
};
/** a 10 s recording of root 60, sound from its first sample */
const buffer = { duration: 10, sampleRate: 1000, getChannelData: () => new Float32Array(300).fill(0.5) };

function sampler(): { s: Sampler; amps: Param[] } {
  const amps: Param[] = [];
  const ctx = {
    ...fake,
    createGain: () => {
      const g = fake.createGain();
      amps.push(g.gain);
      return g;
    },
  };
  const s = new Sampler(ctx as unknown as BaseAudioContext, node() as unknown as AudioNode);
  s.use({ layers: [{ upTo: 1, buffers: new Map([[60, buffer as unknown as AudioBuffer]]) }], gain: 1, curve: 1 });
  return { s, amps };
}

test('a key struck again damps the note it rang on, whatever order they were scheduled in', () => {
  // in order: the second damps the first as it comes
  const a = sampler();
  a.s.noteOn(64, 0.5, 1);
  a.s.noteOn(64, 0.5, 2);
  expect(a.amps[0]!.fades).toEqual([2]);
  expect(a.amps[1]!.fades).toEqual([]);
  // the later one scheduled first (a bar ahead, then an answer in between): the earlier one is damped when the later
  // comes, the later one rings
  const b = sampler();
  b.s.noteOn(64, 0.5, 2);
  b.s.noteOn(64, 0.5, 1);
  expect(b.amps[0]!.fades).toEqual([]);
  expect(b.amps[1]!.fades).toEqual([2]);
});
