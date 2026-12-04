// MYCELIUM_'s sound, its pure parts: the composer, the bridge between pieces, the mood the forest asks for, the
// textures the wind and rain are made of, and when a mushroom comes up (the piano answers it). What plays them
// (WebAudio) is listened to in the sound lab (scripts/sound/lab), not tested here.
import { expect, test } from 'bun:test';
import { CALM, settled } from '../src/modes/mycelium/climate';
import type { ClimateNow } from '../src/modes/mycelium/climate';
import { CAROLS, Composer, MOODS, bridge } from '../src/modes/mycelium/sound/composer';
import type { Bar, Season } from '../src/modes/mycelium/sound/composer';
import { moodOf, seasonOfYear } from '../src/modes/mycelium/sound/mood';
import type { Listening } from '../src/modes/mycelium/sound/mood';
import { song, songOf } from '../src/modes/mycelium/sound/crickets';
import { DROPS, patter } from '../src/modes/mycelium/sound/rain';
import { TICKS, addTick, rng, rustle } from '../src/modes/mycelium/sound/wind';
import piano from '../src/modes/mycelium/sound/piano/piano.json';
import { lifeAt, lifeStarts } from '../src/modes/mycelium/undergrowth';
import { MUSHROOMS, readWorld } from '../src/modes/mycelium/world';

const SEASONS: Season[] = ['summer', 'autumn', 'winter', 'spring'];
const NIGHTS = [0, 0.55, 1];
const SEEDS = [0, 1, 2, 0xffffffff, 123456789, ...Array.from({ length: 40 }, (_, i) => (i * 2654435761) >>> 0)];

/** the piano's sampled notes (piano.json); a note further than a fifth past them sounds stretched */
const sampled = piano.layers.flatMap((l) => Object.keys(l.notes).map(Number));
const LOWEST = Math.min(...sampled) - 7;
const HIGHEST = Math.max(...sampled) + 7;

const bars = (c: Composer, n: number): Bar[] => Array.from({ length: n }, () => c.next());

test('the composer: the same seed, season and time of day play the same music', () => {
  for (const seed of SEEDS.slice(0, 12))
    for (const season of SEASONS) {
      const a = bars(new Composer(seed, season, 0.3), 40);
      const b = bars(new Composer(seed, season, 0.3), 40);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  // and another seed other music
  expect(JSON.stringify(bars(new Composer(1, 'summer'), 16))).not.toBe(JSON.stringify(bars(new Composer(2, 'summer'), 16)));
});

test('the composer: any seed, season and time of day play sane bars, within the piano', () => {
  for (const seed of SEEDS)
    for (const season of SEASONS)
      for (const night of NIGHTS) {
        const c = new Composer(seed, season, night);
        expect(c.key).toBeGreaterThanOrEqual(0);
        expect(c.key).toBeLessThan(12);
        for (const bar of bars(c, 72)) {
          expect(bar.beats).toBeGreaterThan(0);
          expect(bar.bpm).toBeGreaterThan(40);
          expect(bar.bpm).toBeLessThan(80);
          expect(bar.stretch).toBeGreaterThanOrEqual(1);
          expect(bar.tones).toHaveLength(5);
          expect(bar.notes.length).toBeLessThanOrEqual(24);
          for (const n of bar.notes) {
            expect(Number.isInteger(n.midi)).toBe(true);
            expect(n.midi).toBeGreaterThanOrEqual(LOWEST);
            expect(n.midi).toBeLessThanOrEqual(HIGHEST);
            expect(n.beat).toBeGreaterThanOrEqual(0);
            expect(n.beat).toBeLessThan(bar.beats);
            expect(n.dur).toBeGreaterThan(0);
            expect(n.vel).toBeGreaterThan(0);
            expect(n.vel).toBeLessThanOrEqual(1);
          }
          // the pedal changes with the chords, in order, within the bar
          for (let i = 0; i < bar.pedal.length; i++) {
            expect(bar.pedal[i]!.beat).toBeGreaterThanOrEqual(i ? bar.pedal[i - 1]!.beat : 0);
            expect(bar.pedal[i]!.beat).toBeLessThanOrEqual(bar.beats);
          }
        }
      }
});

test('the composer: no left hand plays a half step over its chord’s root (winter’s diminished vi with a ♭9 grated)', () => {
  for (const seed of SEEDS)
    for (const style of [...SEASONS, 'christmas'] as const)
      for (const bar of bars(new Composer(seed, style, seed % 2), 48)) {
        const root = bar.tones[0]! % 12;
        for (const n of bar.notes) if (n.hand === 'lh') expect((n.midi - root + 12) % 12).not.toBe(1);
      }
});

test('the composer: night is slower and lower than day', () => {
  let day = { bpm: 0, rh: 0, n: 0 };
  let night = { bpm: 0, rh: 0, n: 0 };
  for (const seed of SEEDS.slice(0, 20))
    for (const season of SEASONS)
      for (const [acc, t] of [
        [day, 0],
        [night, 1],
      ] as const)
        for (const bar of bars(new Composer(seed, season, t), 16)) {
          acc.bpm += bar.bpm;
          for (const n of bar.notes.filter((n) => n.hand === 'rh')) {
            acc.rh += n.midi;
            acc.n++;
          }
        }
  day = { ...day, bpm: day.bpm / (20 * 4 * 16), rh: day.rh / day.n };
  night = { ...night, bpm: night.bpm / (20 * 4 * 16), rh: night.rh / night.n };
  expect(night.bpm).toBeLessThan(day.bpm * 0.92);
  expect(night.rh).toBeLessThan(day.rh - 2);
});

test('the composer: a new season or time of day waits for the next phrase, a phrase is never broken off', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const plain = new Composer(seed, 'summer', 0);
    const turned = new Composer(seed, 'summer', 0);
    const a = bars(plain, 3);
    const b = bars(turned, 3);
    turned.season = 'winter';
    turned.night = 1;
    a.push(...bars(plain, 5));
    b.push(...bars(turned, 5));
    // what is played (the chord's name may be spelled the new way at once: a label only)
    const played = (xs: Bar[]) =>
      JSON.stringify(xs.map(({ notes, pedal, bpm, stretch, tones }) => ({ notes, pedal, bpm, stretch, tones })));
    expect(played(b)).toBe(played(a));
    // the next phrase is winter's, at night
    expect(turned.next().bpm).toBeLessThan(plain.next().bpm);
  }
});

test('the composer: a new season mid-song starts a song of its own at the next phrase, at the new season’s tempo', () => {
  for (const seed of SEEDS.slice(0, 20)) {
    const c = new Composer(seed, 'winter', 0);
    // into the song's second phrase, where the old song's next three phrases would follow
    bars(c, 11);
    c.season = 'spring';
    bars(c, 5);
    const [lo, hi] = MOODS.spring.bpm;
    for (const b of bars(c, 8)) {
      expect(b.bpm).toBeGreaterThan(lo * 0.98);
      expect(b.bpm).toBeLessThan(hi * 1.02);
    }
  }
});

test('the bridge: fits its journey, leaves the chord it stopped on, lands on the dominant of the new piece’s first chord', () => {
  for (const seed of SEEDS.slice(0, 20))
    for (const sec of [1, 2.5, 6, 16.6]) {
      const old = new Composer(seed, SEASONS[seed % 4]!, seed % 2);
      const next = new Composer(seed + 1, SEASONS[(seed >>> 3) % 4]!, (seed >>> 5) % 2);
      const stopped = bars(old, 5)[4]!;
      const { notes, chords } = bridge(old, next, sec, { beat: 60 / stopped.bpm, tones: seed % 3 ? stopped.tones : null });
      expect(chords.at(-1)).toEqual({ t: sec, name: next.peek().chord });
      expect(notes.length).toBeGreaterThan(4);
      for (const n of notes) {
        expect(n.t).toBeGreaterThanOrEqual(0);
        expect(n.t + n.dur).toBeLessThanOrEqual(sec + 1e-9);
        expect(n.midi).toBeGreaterThanOrEqual(LOWEST);
        expect(n.midi).toBeLessThanOrEqual(HIGHEST);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThan(0.5);
      }
      // it starts on the beat the old piece stopped on, with another chord than the one it stopped on
      const first = notes.find((n) => n.hand === 'lh')!;
      expect(first.t).toBe(0);
      if (seed % 3 && sec > 6) expect(first.midi % 12).not.toBe(stopped.tones[0]! % 12);
      // what still sounds as it lands: the dominant (sus4, add9) of the new piece's first chord, which it starts with
      const land = next.peek().tones[0]! % 12;
      const ringing = new Set([7, 0, 2, 9].map((k) => (land + k) % 12));
      for (const n of notes.filter((n) => n.t + n.dur >= sec - 1e-9)) expect(ringing.has(n.midi % 12)).toBe(true);
      expect(next.next().tones[0]! % 12).toBe(land);
    }
});

test('peek: the next bar without playing it, the piece the same', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const a = new Composer(seed, 'autumn', 0.5);
    const b = new Composer(seed, 'autumn', 0.5);
    const peeked = b.peek();
    expect(b.peek()).toBe(peeked);
    expect(JSON.stringify([b.next(), ...bars(b, 9)])).toBe(JSON.stringify(bars(a, 10)));
  }
});

/** a forest to listen to: calm, over ground (y points up: the soil is under floorY), growing, the tour shot */
const listening = (change: Partial<ClimateNow> = {}, l: Partial<Listening> = {}): Listening => ({
  climate: { ...settled(CALM), ...change },
  phase: 'growing',
  shot: 'tour',
  blooms: [],
  cam: { x: 0, y: 100 },
  viewW: 900,
  floorY: 0,
  ...l,
});

test('the mood: the year’s seasons, wrapping', () => {
  expect(seasonOfYear(0)).toBe('summer');
  expect(seasonOfYear(1)).toBe('autumn');
  expect(seasonOfYear(2)).toBe('autumn');
  expect(seasonOfYear(3)).toBe('winter');
  expect(seasonOfYear(3.75)).toBe('spring');
  expect(seasonOfYear(4.2)).toBe('summer');
  expect(seasonOfYear(-0.25)).toBe('spring');
});

test('the mood: a Christmas text plays carols while the year is in winter, its season’s music otherwise', () => {
  const at = (year: number, christmas: boolean) => moodOf(listening({ year }, { christmas })).style;
  expect(at(3, true)).toBe('christmas');
  expect(at(3, false)).toBe('winter');
  expect(at(0, true)).toBe('summer');
  expect(at(2, true)).toBe('autumn');
  expect(moodOf(listening({ year: 3 }, { christmas: true })).season).toBe('winter');
});

test('Christmas: sane bars in 3/4 and 4/4 for any seed, carols quoted as sung, the same per seed', () => {
  const quoted = new Set<string>();
  const meters = new Set<number>();
  for (const seed of SEEDS)
    for (const night of NIGHTS) {
      const c = new Composer(seed, 'christmas', night);
      const played = bars(c, 64);
      expect(JSON.stringify(bars(new Composer(seed, 'christmas', night), 64))).toBe(JSON.stringify(played));
      for (const bar of played) {
        expect([3, 4]).toContain(bar.beats);
        meters.add(bar.beats);
        expect(bar.tones).toHaveLength(5);
        for (const n of bar.notes) {
          expect(n.midi).toBeGreaterThanOrEqual(LOWEST);
          expect(n.midi).toBeLessThanOrEqual(HIGHEST);
          expect(n.beat).toBeGreaterThanOrEqual(0);
          expect(n.beat).toBeLessThan(bar.beats);
          expect(n.vel).toBeGreaterThan(0);
          expect(n.vel).toBeLessThanOrEqual(1);
        }
        expect(bar.pedal.at(-1)!.beat).toBeLessThanOrEqual(bar.beats);
        if (!bar.carol) continue;
        quoted.add(bar.carol);
        // a carol keeps its meter, and its tune's onsets are the carol's (the bells and the third below share them)
        const carol = CAROLS.find((k) => k.name === bar.carol)!;
        expect(bar.beats).toBe(carol.meter);
        const onsets = new Set(carol.bars.flatMap((b) => b.tune.map(([beat]) => beat)));
        for (const n of bar.notes.filter((n) => n.hand === 'rh')) expect([...onsets].some((b) => Math.abs(n.beat - b) < 0.06)).toBe(true);
      }
    }
  expect(meters).toEqual(new Set([3, 4]));
  expect(quoted).toEqual(new Set(CAROLS.map((k) => k.name)));
  // a carol's bars fill its meter exactly
  for (const carol of CAROLS)
    for (const b of carol.bars) {
      const [beat, , dur] = b.tune.at(-1)!;
      expect(beat + dur).toBe(carol.meter);
    }
});

test('the mood: the soil muffles, rain and storms take the piano back, snow hushes, a journey brings up the wind', () => {
  const calm = moodOf(listening());
  expect(calm.muffle).toBe(0);
  expect(calm.hush).toBe(0);
  expect(calm.music).toBeCloseTo(1, 5);
  expect(calm.nature).toBe(1);
  expect(calm.rain.rain).toBe(0);
  expect(moodOf(listening({}, { cam: { x: 0, y: -400 } })).muffle).toBe(1);
  const buried = moodOf(listening({}, { cam: { x: 0, y: -110 } })).muffle;
  expect(buried).toBeGreaterThan(0);
  expect(buried).toBeLessThan(1);
  const rain = moodOf(listening({ rain: 1, wet: 1 }));
  expect(rain.music).toBeLessThan(calm.music * 0.7);
  expect(rain.rain).toMatchObject({ rain: 1, wet: 1 });
  expect(moodOf(listening({ rain: 1, weather: { ...CALM.weather, storm: 1 } })).music).toBeLessThan(rain.music);
  expect(moodOf(listening({ snow: 1 })).hush).toBeGreaterThan(0.5);
  expect(moodOf(listening({}, { phase: 'flying' })).nature).toBeGreaterThan(1);
  // softly under the hyphae, leaning in as a mushroom comes up
  const follow = moodOf(listening({}, { shot: 'follow' })).music;
  expect(follow).toBeLessThan(calm.music);
  expect(moodOf(listening({}, { shot: 'follow', blooms: [{ id: 'a', in: 0.2 }] })).music).toBeGreaterThan(follow);
});

test('the mood: crickets on warm nights, slower as it cools; not by day, in rain or in winter', () => {
  const night = moodOf(listening({ night: 1 })).crickets;
  expect(night.out).toBeGreaterThan(0.9);
  expect(night.warm).toBe(1);
  expect(moodOf(listening({ night: 0 })).crickets.out).toBe(0);
  expect(moodOf(listening({ night: 1, rain: 0.6 })).crickets.out).toBe(0);
  expect(moodOf(listening({ night: 1, year: 3 })).crickets.out).toBe(0);
  expect(moodOf(listening({ night: 1, year: 3.5 })).crickets.out).toBe(0);
  expect(moodOf(listening({ night: 1, year: 1.1 })).crickets.warm).toBeLessThan(0.5);
});

test('the mood: any climate gives values in range', () => {
  const r = rng(7);
  for (let i = 0; i < 400; i++) {
    const m = moodOf(
      listening(
        {
          year: r() * 12 - 4,
          night: r() * 1.4 - 0.2,
          rain: r(),
          wet: r(),
          snow: r(),
          pack: r(),
          windTime: r() * 1000,
          wind: { breeze: r(), gust: r(), dir: r() * 2 - 1 },
          weather: { ...CALM.weather, storm: r() },
        },
        { cam: { x: r() * 4000 - 2000, y: r() * 800 - 400 }, blooms: [{ id: 'b', in: r() * 8 - 4 }] },
      ),
    );
    expect(SEASONS).toContain(m.season);
    for (const v of [
      m.night,
      m.muffle,
      m.hush,
      m.wind.left,
      m.wind.right,
      m.wind.whistle,
      m.wind.creak,
      m.rain.gust,
      m.crickets.out,
      m.crickets.warm,
    ]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(m.music).toBeGreaterThan(0);
    expect(m.music).toBeLessThanOrEqual(1.2);
  }
});

test('the textures: the same seed the same sound, finite, never clipping, never past their end', () => {
  for (const [make, name] of [
    [(s: number) => rustle(1, 300, TICKS.green, s, 8000), 'leaves'],
    [(s: number) => rustle(1, 200, TICKS.dry, s, 8000), 'dry leaves'],
    [(s: number) => patter(1, 400, 3, DROPS.tap, s), 'patter'],
    [(s: number) => song(songOf('chirp', s), 1.3, s, 22050), 'chirps'],
    [(s: number) => song(songOf('trill', s), 1.3, s, 22050), 'trill'],
  ] as const) {
    for (const seed of [1, 2, 99]) {
      const a = make(seed);
      expect(a).toEqual(make(seed));
      let peak = 0;
      for (const x of a) {
        expect(Number.isFinite(x)).toBe(true);
        peak = Math.max(peak, Math.abs(x));
      }
      expect(peak, name).toBeGreaterThan(0.001);
      expect(peak, name).toBeLessThanOrEqual(1);
    }
  }
  // a tick started at the very end stays inside its buffer
  const d = new Float32Array(100);
  for (let i = 0; i < 20; i++) addTick(d, 95 + (i % 10), DROPS.drip, rng(i), 44100);
  expect(d.every(Number.isFinite)).toBe(true);
});

test('a mushroom’s lives start where lifeStarts says (the piano answers them then)', () => {
  for (const src of ['', 'under the spruces\nneedles and moss', 'moss 7'])
    for (const m of readWorld(src).get(MUSHROOMS)) {
      const starts = lifeStarts(m, 0, 400);
      expect(starts.length).toBeGreaterThan(0);
      expect(starts[0]!.t).toBe(m.delay);
      for (const s of starts) {
        expect(lifeAt(m, s.t - 0.05, false)).toBeNull();
        const life = lifeAt(m, s.t + 0.05, false)!;
        expect(life).not.toBeNull();
        expect(life.x).toBeCloseTo(s.x, 6);
      }
      // a window sees only the lives starting within it
      for (const s of lifeStarts(m, 50, 120)) {
        expect(s.t).toBeGreaterThanOrEqual(50);
        expect(s.t).toBeLessThan(120);
      }
    }
});
