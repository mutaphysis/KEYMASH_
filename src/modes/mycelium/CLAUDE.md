# MYCELIUM_ — notes for working on the mode

The whole text → a photographic forest floor seen from the side, its mycelium growing, the forest moving on. What it
does and how it draws: `README.md` here. Shared conventions: the root `CLAUDE.md`.

## Rules

- **A slice shows one ground all its life.** Another text, or the forest moving on, is a journey to another slice
  (`director.ts`), never an easing between grounds.
- **Features are pure readers in stages** (`world.ts`): each a `Feature` (`id`, `stage` of `STAGES`, `after`,
  `read(w)`), reading earlier stages through `w.get(F)` and claiming room in `SoilSpace` / `Surface` (`space.ts`).
  Each draws from its own `stream(name)`, so a new one never changes another's numbers; slice 0 keeps the salts it
  always had. Readers keep no module-level state (two slices stand at once) and stay total (`test/mycelium.test.ts`
  reads random text).
- **A ground is read in a worker** (`grounds.ts` → `ground.worker.ts`): a whole forest's readers take 50–70 ms, so
  the player never reads one in a frame. A `Ground` is plain data (arrays, `Map`s, typed arrays; no classes, no
  functions) and crosses as a structured clone; `test/world.test.ts` holds it to that. The readers' scratch (the
  soil's and the floor's claims) stays in `World`.
- **Season, weather and wind are the climate's** (`climate.ts`), read from `ctx.climate`, never from the ground. A
  feature reads where things stand; how they look in the weather is worked out at draw time from the live climate.
- **One wind**: `wind.ts` on the CPU, `shaders/wind.glsl` on the GPU, the same formula, tuning `#define`d from TS
  (`WIND_DEFINES`); `test/wind.test.ts` holds them together. Keep the GLSL plain floats. A clock that runs faster in
  a gust is integrated on the CPU, never `time * (1 + gust)` in a shader.
- **One light**: every lit surface goes through `lit()` (`shaders/env.glsl`). A program whose stage calls it goes
  into `LIT` (`shaders/index.ts`), which makes its `<name>Weather` twin; slice.ts draws the twins only while
  `weathered(climate)`, so a calm forest's pictures stay byte-identical.
- **Time**: growth runs on the slice's clock (`age` while `grows`); easing through `ease.ts` (`smooth`, `smoothstep`,
  `ramp`) with its timings named, not inline. Reduced motion (`gentle`) stills what moves.
- **Flat varyings** are the same on all of a primitive's vertices (per piece, instance, tree, leaf):
  `firstVertex` (src/engine/gl.ts) takes them from the first vertex, Metal's way, so ANGLE needn't rewrite indices.
- **The uniforms every program shares** are `Shared` (layer.ts), one owner per group; whoever writes them calls
  `touched(common)` (src/engine/gl.ts only sets them again then).

## A new feature

A reader (pure, its `Feature` in `FEATURES`), a file in `layers/` (its `LayerKind` and `Layer`, an entry in `kinds`
in render.ts), its programs in `PROGRAMS` (into `LIT` if it calls `lit()`), its wire colour in its legend, a knob in
the debug menu if it has one. It draws at the anchors in `ANCHORS` (layer.ts) where it belongs; depth slots follow.
A layer that draws only in some weather, season or time of day needs a climate in `WARM` (render.ts) that brings it:
`warm()` draws every program once behind the boot text, since a browser builds a program's GPU pipeline at its
first draw (Safari and Firefox stalled 100 ms the first time rain fell).
A layer that keeps anything of its own from frame to frame that its ground, clock and climate don't give (a
simulation, something eased: the falling leaves, the glints, the rain's slant) saves and loads it (`Layer.save` /
`load`), and so does any other class that does (`Slice`, `ForestRenderer`, `Director`, `Story`, `Fall`): a capture
that misses it restores a different frame (`bun scripts/capture.ts --repro` shows how far off).

## Files

Readers (pure):
- `ground.ts` — `readGround(src, { slice, ongoing, stand })`: the terrain (curve, horizons, moss, hill `ridgeAt`),
  `heightAt`, `WORLD`, the strip's geometry constants.
- `trees.ts` — `readTrees`: trunks across the world, picture, mirror, tilt, scale, stretch, bark, kind of leaves,
  `depth`. `crown.ts` — `readCrown`: per tree its canopy pieces in drawing order, `treeSeason`; `readFlecks`.
- `far.ts` — `readFar`: the far rows, each the forest of a slice still to come; `frontOf`, `onward`, `ahead`.
- `buried.ts` — treasure and stones. `glints.ts` — `Glints`: when each treasure glints (camera rest, strong chords).
- `roots.ts` — `readRoots`. `hyphae.ts` — `readHyphae`: the net, its `birth`s from `spreading()` (Dijkstra in a
  bucket queue), `rises`, `coverage(h, age)`.
- `undergrowth.ts` — `readPlants`, `readShrooms` (by season, `FRUIT_LEAST` troops at least), `lifeAt` / `lifeStarts`
  (a mushroom's lives).
- `lexicon.ts` — `readWords`: the words and emoji per `Effect`. `climate.ts` — `readClimate`, `stepClimate`,
  `travelClimate`, `airOf` (`AIR_STAGES`), `litOf`; `CLIMATE_RATES` / `RATES` (all 0: a forest standing still).
- `wind.ts` — the wind field. `fall.ts` — `Fall`, the falling leaves' simulation (`PREWARM`, `FALL_MAX`).
- `ribbon.ts` — `Ribbons`: the one builder for lines through the soil (preallocated; `add`, `set`, `trisOf`).
- `world.ts` — `readWorld`, `FEATURES`, `stream`, `Stand`, `trunksOf`. `space.ts` — `SoilSpace` (claims in hash
  grids, `steer`: the one avoidance rule, `horizonAt` = soil.glsl's horizons), `Surface` (floor claims, walks).
- `ground.worker.ts` runs `readGround`; `grounds.ts` — `Grounds`, the player's client for it (reads on the main
  thread if the worker won't load).

The picture:
- `render.ts` — `ForestRenderer`: camera, budget, targets, programs (hot relink), layer kinds, the one `ClimateNow`,
  `slices` (`setGround`, `addSlice`, `dropSlice`, `stand`, `prepare`: the slice the next journey adds, built a few ms
  a frame while the forest grows, its new trunk textures `touch`ed a step each), `warm`, post, wireframe.
- `slice.ts` — `Slice` (made `later`, it builds a step at a time: `step`, `finish`): one ground's layers, the canopy and its shade map (`bakeShade`, `LeanPair`), depth slots,
  clock, `metrics` (`'hyphae.coverage'`, `'growth.fruit'`), `view`, `draw(…, part)`, `drawJourney`, `story`.
- `layer.ts` — `ANCHORS`, `Shared`, `DrawCtx` (`at`, `leaves`), `LayerKind`, `Layer` (`setup`, `build`, `prepare`,
  `frame`, `draw`, `journey`, `wire`, `dispose`). `gl.ts` — meshes, `vao`, `ribbonMesh`, targets.
- `layers/` — one file per kind: sky, far, ridge, ground, trunks, buried, roots, hyphae, growth, fog, fall,
  fireflies, rays, rain, snow; `curve.ts`, `picture.ts` helpers.
- `shaders/` — one GLSL piece per file, `#include`d; `index.ts` holds `PROGRAMS`, `LIT`, the `#define`s taken from TS.
  Shared pieces: `env` (`lit()`, `Surface`), `wind`, `fleck`, `air`, `sky`, `fog`, `far`, `fardepth`, `soil`,
  `strip`, `mossfill`, `floorat`, `groundat`, `snowtop`, `ribbon`, `crown`, `shademap`, `leaves`, `season`, `noise`, `hex`.

Camera and journey:
- `director.ts` — `Director` (pure, `Forest` / `Load` interfaces): watches the slice's metrics, prefetches the next,
  moves on (`growing` → `rising` → `flying` → `landing`), an edit's journey, the camera on two springs following the
  story (`CAM_SPRING`, `PAN_*`, `ZOOM_*`, `bounds`), `hand()`. Timings in a `Tempo` (`JOURNEY`, `EDIT_JOURNEY`).
- `story.ts` — `Story`: `at(age)` → `Shot`: follow → net → bloom → a finale of `FINALES` (tour, trees, treasure, web).
- `player.ts` — the frame loop (its `dt` from `FramePace`, src/ui/pace.ts), input (drag, wheel, pinch), loading slices for the director (their grounds through `Grounds`), the
  debug menu in dev.
- `ease.ts`; `assets.ts` (`fetchAssets`, `fetchTrunks`); `mode.ts`, `sheet.ts` (with the piano's credits),
  `demos.ts`, `messages.ts`, `theme.css.ts`.

Sound (`sound/`):
- `composer.ts` — `Composer`: bars from a seed per season, night, Christmas (`CAROLS`); `bridge()` between pieces.
- `music.ts` — `loadPiano`, `Music`: schedules bars ahead, `swell` (the beads), `accent` (the glints), `answer`.
- `mood.ts` — `moodOf(Listening)` → `SoundMood` (pure). `sound.ts` — `ForestSound`: the chain, open / through the
  earth, snow's lowpass. `wind.ts`, `rain.ts`, `crickets.ts` — the made voices. `piano/` — samples and `CREDITS.md`
  (CC-BY: keep it, and the credit in `sheet.ts`).
- Shared: `src/engine/sampler.ts`, `src/engine/room.ts`.

Debug: `debug.ts` — `DebugMenu` (dev only, a dynamic import in player.ts): weather, climate sliders
(`ForestRenderer.debug`), clocks, wind scale, layers on/off, wireframe, a journey, the pixel budget held at a
rung (`pinPixels`; the Apple TV settles at 600k), live values. A new knob is one
entry in its section; the renderer applies it in `frame()`.

Capture: `capture/` (dev only, imported after the debug menu). `capture.ts` — `Capture`: C freezes the player
(`CaptureHost.freeze`: the loop and the sound stop), the state is taken and encoded at once, the frame drawn again
(`ForestRenderer.still()`: `frame(0)` moves nothing) and read back; the overlay takes a region and a note; save draws
the frame with each layer left out (`debug.hidden`) and posts everything to the dev server's `/__capture`
(`scripts/capture/plugin.ts`, which adds the git state and puts the capture into frame.png's iTXt chunk:
`scripts/capture/png.ts`). `snapshot.ts` — `snapshot(host)` / `restore(host, s)`: grounds by what they were asked
with (`Grounds.askOf`) and read again, a digest saying whether they read differently now; everything else through
the classes' `save` / `load` (`restore` for the director). `codec.ts` — JSON with typed arrays, Maps, Sets, the
non-finite numbers, and shared objects kept shared (the renderer and the director compare some climates by identity).
`file.ts` — `CaptureFile`, `CaptureNotes`, plain types the scripts read too. `restore` (via `KEYMASH.player.capture`)
pins the stage at the capture's size (`CaptureHost.pin`); `step(n, dt)` plays on without sound (the piano's light
stays as saved), so stepping is the same every time.

## Tests and tools

- Tests (pure parts): `mycelium` (readGround on random text, its budget), `world`, `space`, `ribbon`, `mycorrhiza`,
  `undergrowth`, `fall`, `wind`, `climate`, `lexicon`, `glints`, `story`, `director` (with fakes; saved mid-journey
  and restored), `music`, `sound`, `sampler`, `capture` (the codec, `rng`'s state, the PNG chunk, a fall and glints
  saved and loaded).
- The cheat sheet: `bun scripts/sheet.ts` (`mycelium` in scripts/sheet/shoot.ts: one renderer, `RATES`).
- **Perf** (`bun scripts/perf.ts`, real GPU): `--label before`, change, `--compare before`; `--per-draw`,
  `--heatmaps`. The scene pictures are byte-identical between runs of the same code and the same texts in the same
  order (each view starts from its text's ground anew, its clocks at 0): `cmp` them to prove a refactor changes no
  pixel (add night, rain, snow and fog texts: a calm forest draws no weather twin). On Apple GPUs timer
  queries split the render pass: trust the ablation. Draws are grouped by program name (`scripts/perf/gltrace.ts`);
  a new program that should split into several groups extends `group` in bench.ts.
- **Frames in real time** (`bun scripts/frames.ts`): plays a text in a real browser (`--browser chromium|firefox|safari`,
  one at a time, never in parallel) and prints every slow frame with the story's shot, the director's loads, and
  with `--gl` what the GPU did for the first time just before (a program's first draw, an upload, a new target).
  `--unlocked` measures fps without vsync (it judders on screen). `--speed 4` runs the story four times as fast (a
  journey at about 49 s in 12 s; frames still timed in real time), `--journey-at <s>` sets out at once, `--calls`
  times the renderer's slice work, `--hide sky,rain` leaves layers out. The steadiness line compares the frames'
  timestamps with the `dt` the player moved by. `--sync` reads a pixel of the scene back after every frame (the
  GPU's time, roughly; it costs frames itself). For what the GPU really did, record a Metal System Trace
  (`xcrun xctrace record --template 'Metal System Trace' --all-processes`) beside a Safari run: every pass's GPU
  time in `com.apple.WebKit.GPU`, ANGLE's own compute work (it found the flat varyings' index rewrites), and the GPU's
  clock (`gpu-performance-state-intervals`: Safari's M4 sits at Minimum, so a heavier frame drops until it ramps).
  `--freeze-at <s> --cycle far,trunks,…` holds the story at one frame and leaves a layer out each second: with
  `--unlocked` in Chromium the intervals give each layer's cost in exactly that frame. The pixel budget stays pinned (a shadow says where it would have stepped), and
  every dropped frame (over 1.5 × the median) is listed. Chromium runs `--headless` (only the headless
  shell is installed); Safari needs "Allow remote automation" in its Developer settings once.
- **Captures** (`bun scripts/capture.ts [name] [--repro]`): what the user saw when something looked wrong, with the
  whole state to draw it again. Start from the capture, not a guess: read the summary and look at `marked.jpg`,
  `region.png` and the `without-<layer>.jpg` shots (`drawn` names the layers that draw in the region), then
  `--repro` (it must say the frame matches: mean ~0, nothing in the region off by more than 8; a ground the readers
  now read differently is said). Fix, run `--repro --out <dir>` again and compare the region before and after.
  `--steps 30,120` for what moves, `--hide` and `--eval` to take it apart. The capture ran on `git.commit` with its
  uncommitted `--diff`: a repro on other code shows that code. The `mycelium-capture` skill has the steps.
- **Sound**: nothing is heard in tests. Listen in the lab (`bun scripts/sound/lab.ts`, scripts/sound/README.md),
  measure levels offline, and ask the user.

## Assets

`assets/` is the forest library from `scripts/forest/samples/pack` as `matte/pack.py` wrote it, the plants' atlas
cleaned by `matte/clean.py` (a repack loses that: run clean.py again and set the atlas's bytes in the manifest);
oxfmt leaves it alone. New textures come from `scripts/forest/12-library.ts` + `matte/pack.py`; each tree page has a
`relief-trees-<n>` page (normal + depth, `matte/relief.py`). The mushrooms are packed at 4 texels a view unit.
