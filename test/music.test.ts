// MYCELIUM_'s Music on a stand-in context with a clock the test moves: what it schedules and keeps listed when one
// piece hands over to the next, and the time the forest reads as heard. What it sounds like is the sound lab's
// (scripts/sound/lab).
import { expect, test } from 'bun:test';
import { Music, answerPitches } from '../src/modes/mycelium/sound/music';
import { Composer, MOODS } from '../src/modes/mycelium/sound/composer';
import type { Style } from '../src/modes/mycelium/sound/composer';
import { heard } from '../src/modes/mycelium/sound/sound';
import { fakeAudio, fakeBuffer } from './fakeaudio';

function music() {
  const audio = fakeAudio();
  const m = new Music(audio.ctx, audio.out);
  m.use({ layers: [{ upTo: 1, buffers: new Map([[60, fakeBuffer(10)]]) }], gain: 1, curve: 1 });
  const clock = audio.ctx as unknown as { currentTime: number };
  return { m, clock, amps: audio.amps };
}

test('a piece handing over to a bridge on a beat: its bar ends there, and no answer rolls its chord over the bridge', () => {
  for (const seed of [1, 2, 3, 7, 11]) {
    const { m, clock, amps } = music();
    m.play(seed, 'summer', 0);
    m.tick();
    // early in its first bar, so it hands over on a beat, not the bar line
    clock.currentTime = 0.4;
    m.tick();
    m.play(seed + 100, 'winter', 0, 5);
    const info = m.info();
    const at = info.bridges[0]!.at;
    expect(info.bridges[0]!.how).toBe('beat');
    for (const b of info.bars) expect(b.t1).toBeLessThanOrEqual(at);
    // the bridge plays until the new piece lands: an answer then finds no bar and plays nothing
    const notes = amps.length;
    m.answer(at + 0.5);
    expect(amps.length).toBe(notes);
  }
});

test('a mushroom’s answer never puts a half step over the chord’s root (the ninth that grates takes the seventh)', () => {
  let flat9 = 0;
  for (const style of Object.keys(MOODS) as Style[])
    for (let seed = 0; seed < 40; seed++) {
      const c = new Composer(seed, style, seed % 3 === 0 ? 1 : 0);
      for (let i = 0; i < 48; i++) {
        const { tones } = c.next();
        if ((((tones[4]! - tones[0]!) % 12) + 12) % 12 === 1) flat9++;
        const ms = answerPitches(tones);
        expect(ms.length).toBe(4);
        for (const m of ms) {
          expect((((m - tones[0]!) % 12) + 12) % 12).not.toBe(1);
          expect(m).toBeGreaterThanOrEqual(74);
          // within the piano: its highest sample (99) shifted up a fifth at most
          expect(m).toBeLessThanOrEqual(106);
        }
      }
    }
  // the case is there to be tested: winter's diminished vi, Christmas's altered chords
  expect(flat9).toBeGreaterThan(0);
});

test('the notes listed for the light stay few while nothing asks for it (muted: swell() is never called)', () => {
  const { m, clock } = music();
  m.play(1, 'summer', 0);
  for (let t = 0; t < 600; t += 0.5) {
    clock.currentTime = t;
    m.tick();
  }
  // a few seconds' notes: what is scheduled ahead and what swell() still reads
  expect((m as unknown as { onsets: unknown[] }).onsets.length).toBeLessThan(200);
});

test('heard: never ahead of the audio clock, the output timestamp trusted only while the context runs and has rendered', () => {
  const now = performance.now();
  const at = (state: AudioContextState, contextTime: number, performanceTime: number) =>
    heard({
      state,
      currentTime: 10,
      outputLatency: 0.05,
      getOutputTimestamp: () => ({ contextTime, performanceTime }),
    } as unknown as AudioContext);
  // suspended a while ago: the timestamp stood still while performance.now() went on
  expect(at('suspended', 10, now / 2)).toBeCloseTo(9.95);
  // nothing rendered yet: {0, 0}
  expect(at('running', 0, 0)).toBeCloseTo(9.95);
  // an old timestamp, the context running: still not past currentTime
  expect(at('running', 10, now / 2)).toBe(10);
  // running: the timestamp moved on by the time since it was taken
  expect(at('running', 9.9, now - 20)).toBeGreaterThan(9.9);
  expect(at('running', 9.9, now - 20)).toBeLessThan(10);
});
