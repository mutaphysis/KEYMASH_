// The Sampler's bookkeeping on a stand-in context: which notes it fades, and when. What it sounds like is the sound
// lab's (scripts/sound/lab).
import { expect, test } from 'bun:test';
import { Sampler } from '../src/engine/sampler';
import { fakeAudio, fakeBuffer } from './fakeaudio';
import type { FakeParam } from './fakeaudio';

function sampler(): { s: Sampler; amps: FakeParam[] } {
  const { ctx, out, amps } = fakeAudio();
  const s = new Sampler(ctx, out);
  s.use({ layers: [{ upTo: 1, buffers: new Map([[60, fakeBuffer(10)]]) }], gain: 1, curve: 1 });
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
