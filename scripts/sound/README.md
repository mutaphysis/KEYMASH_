# Sound tools (MYCELIUM_)

The scripts behind MYCELIUM_'s sound: the piano it plays, the recordings it was compared with, and the lab where
everything was listened to and picked. What the mode itself plays is described in
[src/modes/mycelium/README.md](../../src/modes/mycelium/README.md#sound).

```sh
bun scripts/sound/lab.ts        # the sound lab: http://localhost:5190/scripts/sound/lab/
bun scripts/sound/piano.ts      # cut the two pianos into sets the lab compares (needs raw/, below)
bun scripts/sound/pack.ts       # pack the picked set into src/modes/mycelium/sound/piano/
bun scripts/sound/freesound.ts  # fetch CC0 nature recordings for the lab (needs FREESOUND_API_KEY in .env.local)
```

`raw/` is gitignored: the downloads and what is cut from them. To rebuild the piano, unpack into it:

- `raw/SalamanderGrandPianoV3_44.1khz16bit/`: Salamander Grand Piano V3 (Alexander Holm, CC-BY 3.0), from
  [FreePats](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html). The mode plays its layers 2, 5 and 8.
- `raw/UprightPianoKW-SFZ+FLAC-20220221/`: Upright Piano KW (CC0), also FreePats: the other candidate.

The tools need ffmpeg (cutting, fading, AAC) and, for the lab, nothing else: it is a Vite server running the mode's
real sound code (`src/modes/mycelium/sound/`), so what the lab plays is what the forest plays.

## The lab

One page, a section per experiment; votes and notes made there go to `picks.json` (committed: the record of what was
picked and why).

- **Forest (everything together)**: the mode's `ForestSound` on a stand-in engine, fed a forest of sliders (season,
  time of day, weather, the camera's shot and depth, a journey to the next piece). For the mix. The music read out
  under it (`ForestSound.musicInfo()`): the piece playing and its bars scheduled, and the last bridges, each with
  where the old piece handed over (bar line or beat) and on what chord, its pivot, its dominant and the new piece's
  first chord (peeked), the chord sounding lit. "🎄 carols" is a text naming Christmas (carols while the season is
  winter: it turns winter on, and flies to the next forest so a new piece starts as one); the "christmas eve"
  preset sets it too.
- **Piano**: the sets side by side, and the tone (felt, darkness, attack, damper, room) the mode took over.
- **Composer**: the composer per season (and Christmas) and time of day, endless, with its key, chords, meter and carol read out.
- **Wind** and **Rain**: the synthesized ones on their own sliders and presets.
- **Nature**: the Freesound recordings, to compare with (none of them made it into the mode so far).
