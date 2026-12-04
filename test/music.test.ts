// MYCELIUM_'s Music on a stand-in context with a clock the test moves: what it schedules and keeps listed when one
// piece hands over to the next. What it sounds like is the sound lab's (scripts/sound/lab).
import { expect, test } from 'bun:test';
import { Music } from '../src/modes/mycelium/sound/music';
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
