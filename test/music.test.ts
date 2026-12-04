// MYCELIUM_'s Music on a stand-in context with a clock the test moves: what it schedules and keeps listed when one
// piece hands over to the next. What it sounds like is the sound lab's (scripts/sound/lab).
import { expect, test } from 'bun:test';
import { Music, answerPitches } from '../src/modes/mycelium/sound/music';
import { Composer, MOODS } from '../src/modes/mycelium/sound/composer';
import type { Style } from '../src/modes/mycelium/sound/composer';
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
