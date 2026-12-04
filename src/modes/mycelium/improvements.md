# MYCELIUM_ — improvements found in review

A read-only review of the mode (3 Dec), in five parts: the render core, the shaders, the layers,
the animation and time, the readers and the world. Findings marked *(checked)* were confirmed in the code after the
review; the rest are the reviewers' readings, each named by file and function so it can be found again. Nothing here
was measured unless it says so: run `bun scripts/perf.ts --label before`, change, `--compare before` first.

Fixed since: the far woods narrowing to 5–8 trunks for good; `far.frag` lighting rows
at rest, where none of it shows; derivatives after a discard in `roots.frag` and `flakes.frag`. Then the soil's
index (see Readers and world).

A second review (4 Dec) read what came after: the sound (composer, music, sampler, wind, rain,
crickets), the far trees on the forest's mesh, the soil bend, the space grid, the hyphae on the piano. Fixed then:
a note scheduled ahead choked by one struck before it; the old
piece's bar listed as sounding over a bridge; a new season kept the old song for three phrases; the answer's grating
ninth; the loading bar waiting on a manifest's exact size; the far trees' foot blend on every far pixel. What it found
still open is under Sound, and added to Bugs and Shaders.

Fixed after it (4 Dec): the far leaves on the wind's clock, rain's clock wrapped, `lifeAt` and
`lifeStarts` bounded and no longer walking every past life, `heard()` ahead of the audio
clock, `onsets` while muted, the voices disconnected, the loading bar's role.
"An edit reverted after its preview keeps its forest in front" was traced: it is the design, tested in
test/director.test.ts ("an edit back to the text shown is no edit"): the next forest is whatever the front row shows.
The leaf prewarm stalled every journey's start (Chromium, M4: 90 ms in an autumn storm, 56 in a gusty autumn, 13 at
home): it now runs a few ms a frame while the next forest is unseen.
Then: the falling leaves one instance each, filled and uploaded only when they move; the plants bent in growth.vert,
their columns rebuilt only when the season or the ground changes; the scene target cleared at its first draw and its
depth invalidated; `Slice.far` found once; the snow packs' plain programs, never drawn, gone. Then: shared uniforms
set again only after they were written (a stamp, `touched()`); readGround's allocations in space.ts, roots.ts and
hyphae.ts (bun 15.6 → 9.1 ms a text, Chromium 14.3 → 12.6, every ground identical).

## Where to start

1. post at the canvas' full size (below).
2. Split `Canopy` and `ShadeMap` out of `slice.ts`; collapse the depth slots to back / per step / front.
3. The journey as one timeline.

## Bugs

- **Times grow without bound**, past rain's (wrapped). The rest has no period a wrap would hide (noise in
  time, hashed cells, per-item frequencies) and float32 holds them for hours; what shows first, by the step float32
  rounds to at 12 h: the near flakes (1.5 view units), `env.glsl`'s flow on `uWindTime * 45` in a storm (0.5), the
  beads' `uRun` (0.5), the far leaves (0.2). A fix would be a time per layer restarted where nothing shows it, or
  the shaders taking a time relative to a slowly moved origin.
- **No sheath, every rise at 0.** If no root qualifies for a sheath, `spread([])` is all Infinity, `last` 0, and
  every mushroom comes at once (hyphae.ts). "Can't happen", but nothing guards or tests it.
- **The trunks' textures could leak.** `LayerKind` has no `dispose`, and each kind's `upload()` overwrites its
  textures without deleting the old (ridge, buried, growth, ground, trunks). player.ts guards with
  `this.uploaded !== assets`; free the old ones in `upload` anyway.
- **`release` of a trunk never held** stores NaN (layers/trunks.ts). `RootKind` uses `trunks.textures(i)!` without
  holding them, trusting the slice's trunks layer to.
- Debug only: `Slice.legend` and `Slice.wire` ignore `debug.hidden` (hidden layers still show edges); a hidden fog
  keeps outlining the bands of the last frame it drew (`bands` reset only in `drawVeil`); `far.ts` `wire` outlines rows
  `draw` skipped (mist ≥ 1).
- Small: rain's slant eases only while it rains, so rain comes back on a stale one; the debug wind scale is applied
  after `stepWind`, so the wind's clock ignores it; the leaf prewarm runs `windTime` at 1× even in a storm;
  `Story.follow` tracks frame-rate dependent; `depart()` sets `src`/`slice` before `addSlice` can fail. DrawCtx's doc
  comment sits over the `GROW_*` constants (layer.ts).

## Render engine

- **Depth slots are finer than needed.** Only the canopy writes depth, and the `ANCHORS` loop orders the draws: every
  anchor before the forest behaves the same against the canopy, and every one after it. Three regions do: one depth
  behind everything, one per step (piece, trunk), one in front. `assignSlots`, the `slot` map and "adding anchors
  never moves a depth" mostly go (slice.ts).
- **`slice.ts` holds three jobs** (877 lines). A `Canopy` (`Leaves`, `solidRows`, `placePieces`, `buildCrown`,
  `drawCanopy`, `leaves()`, its legend and wire) and a `ShadeMap` (`LeanPair`, `shadeBox`, `SHADE_*`, `bakeShade`, the
  lean in `frame()`) would leave the slice its orchestration. The shade bake reads `TrunkLayer.verts` through
  `Slice.trunks`: give the trunks layer a `bounds(tree)` instead.
- **Shared uniforms: the rest.** With the stamp (`touched()`) a program sets them again only after the renderer's
  frame or a slice's `look()` wrote them: about half of the walk is gone (M4: 0.05–0.09 ms a frame). The other half
  is each program's first use after a write, whose values did change; only a std140 uniform buffer (or a stamp per
  group) would save it, about 0.1 ms on the M4. The rule it brings: a shared value a program overrides in `own`, it
  overrides at every use.
- **post runs at the canvas' full size** whatever the pixel budget: 0.42–0.49 ms of a ~2.4 ms frame at the phone
  budget on the M4 (17–22 %), the one cost a lower budget never lowers. Measured once (perf.ts `--pixels 420000`);
  look at what it does per pixel, or run it at the scene target's size and let the upscale do the rest.
- **`draw()` mixes three paths** by `part`. `drawBack(ctx, tested)` + `drawFore(ctx)` (`'all'`: the canopy, the back
  tested, the rest; early-z under the leaves kept). The "bind target, viewport, depth off, premultiplied" block is
  written four times (slice.ts, render.ts): one `overlay(gl, target)`.
- **The sky's own target is never cleared.** It is drawn over whole, but a tiled GPU still loads it each frame: a
  clear (or an invalidate) after binding it in sky's `prepare`.
- **`follows` is fragile.** `last = l` is set even when a layer drew nothing, or with another program than its next
  call expects (rain and snow use several). Document it as "nothing else drew", or drop it unless perf.ts shows a
  gain.
- Shade is baked for slices at opacity 0 (`Slice.frame`). Per-frame allocations: render.ts `draws` tuples and the
  `Math.max(...map())`; slice.ts `drawCanopy`'s tuple array and uniform objects, `leaves()` an object per tree per
  pass, `forEach` in `frame`, `LeanPair.follow` a new array.

## Shaders

- **The `WEATHER` variants double the lit programs** (11, a twin each). Measured (M4): with the weather always
  compiled in, calm views kept their pictures (1 level on a few pixels) and the programs compiled about 30 ms faster,
  but the crown fringe paid 0.3–0.6 ms a frame in the canopy views (crowns 0.3); every other lit group within noise.
  So the twins stay. Open: twins only for `crown` / `crownFringe`, one weathered copy of the rest (measure first);
  buried's three unlit passes compile twice, only a split of `buried.frag` into a lit and an unlit program avoids it.
- **Derivatives in a per-pixel branch:** `fog.frag` calls `groundAt()` (dFdx inside `strip()`) under
  `if (vWorld.y < floorY + uLift)`. Its weight is 0 at that edge, so nothing shows; hoisting costs a texture lookup on
  every veil pixel. Left as is on purpose.
- **Written several times, one helper each:**
  - the night's key light `uTint`/`uLight * mix(vec3(1.0), uMoon, uNight)` six times (fallfar, far.glsl `farFloor`,
    flakes, fog, sky.glsl, env): a CPU uniform, as lit() has it by construction;
  - the strip over a fill (`k = under * heightMix(…)`, `c = s + (1 - s.a) * under * f`, mix) in ground, ridge, crown:
    `stripOver()` in blend.glsl;
  - the hex taps (hash offset, mirror, dFdx, `hexGrid`, `hexBlend`) in mossfill, leaves, soil: `hexUV()` in hex.glsl;
  - `luma(c.rgb / max(c.a, 1e-4))` about ten times: `lumaOf(vec4)`;
  - roots.frag and hyphae.frag re-implement `ribbonDist`;
  - the floor's look is shared now (`farFloor` in far.glsl), but far.frag still writes its own fog / mist / sunk
    chain beside it, the same as farFloor's but for `vDown`;
  - tree.vert and ridge.vert are the same but for comments: one `mesh.vert`.
- **Names:** `fall.ts` passes `uTime: c.windTime` where `uWindTime` is declared; rain calls the clock `uRainTime`,
  the others `uTime`. `uPart` 0/1/2 are literals in rain.ts, snow.ts, rain.frag, flakes.frag; buried's `PASS` lives
  only in TS (buried.frag compares 0–3); roots pass `uPass: 1/0` unnamed. `#define` them from TS.
- **The include dedupe ignores `#ifdef`.** Once per stage is textual, before the preprocessor: an include inside
  `#ifdef` (flakes, rain, fallfar) marks the file as included even where that block is dead, so a later plain include
  of it would be dropped in that variant only. Nothing triggers it today. Make `stage()` refuse an include inside
  `#if`, or emit guards. `air.glsl` includes `env.glsl`, so the sky, rain and flakes declare all of lit()'s uniforms:
  a small `climate.glsl` would decouple them. The include regex `"(.+)"` is greedy.
- ~~**`soilTap`'s bend per pixel.**~~ Done: `soilBend` baked once per slice on the GPU (soilbend.frag, a float's bits
  in RGBA8), read with one texelFetch a tap. Measured (perf.ts, M4, "under the spruces"): the ground draw 1.84 →
  0.95 ns a fragment at home, 1.78 → 0.80 in the soil view; the frame 5.50 → 4.63 ms at home, 4.02 → 2.51 ms in the
  soil view. The soil view's picture byte-identical; home off by at most 2 of 255 on one pixel (the bend summed before
  it is added).
- **Cheaper:** mossfill does the same as soilTap did, smaller: bake it too; tree.frag's four fbm a pixel: measured at the phone budget, 1–2 % of the frame (at most 4), not worth a bake. The six
  `wire*` programs compile for every user: compile them on first debug use. The head forces `highp` everywhere.
- Nits: `firefly.vert` uses a sin-based `rand`, against noise.glsl's own reason (use `hash12`); `tree.frag` detects
  mirroring per pixel with `dFdx(vUV.x)`, a per-tree uniform would do.

## Animation and time

All clocks come from one `dt` (player.ts caps it at 0.1 s: the director's springs stay stable), and none uses
`Math.random` or `Date.now`.

- **The journey as one timeline.** The director steps it frame by frame over about 17 fields (`handed` carried from
  flying into landing, `passed` deltas, `from` taken again). Every phase is a function of the time since departure:
  a pure `journeyAt(T, tempo)` → phase, camera, rows, both opacities, the mists, the year's share; the events
  (`addSlice`, `dropSlice`, `settle`, `grows`) fired as T crosses fixed thresholds; the journey's state one object made
  in `depart()`, dropped in `land()`. Testable without fakes.
- **Dead or roundabout code:** `ClimatePush` is never passed outside a test (about 50 lines with `FELT`, `felt()`,
  `PUSH_EASE`); `AIR_STAGES` is an array of closures for four fixed steps (and a stale "Phase 1 port" comment), its day
  stage looking itself up again through the module-level `SEG` scratch: four plain lines, `seek` returning its result.
- **One `damp()`.** The same exponential smoothing is written six times (climate.ts three, rain.ts, fall.ts' rotation
  frame-rate dependent as `Math.min(1, 6 * dt)`); undergrowth.ts inlines `1 - smoothstep(2.45, 2.75, s)`. A
  `damp(x, goal, tau, dt)` in ease.ts.
- **One reduced-motion time.** Each layer decides alone: rain, snow, fireflies send `gentle ? 0 : time` (seven times
  in all), hyphae `time` with `uPulse 0`, buried the raw time and skips its glints. A `Clock.motion` already 0 with
  reduced motion, read by every layer.

## Layers

No breach of the wind rule (rain `slantAt`, growth `swayAt`, fall `windTime`, fog in GLSL), every layer reads the
climate from `ctx.climate`, and only sky's `prepare` changes GL state, which the slice resets.

- **One mesh helper.** "vbo + triangle vao + wire vao over the same buffer, `freeMesh(gl, vbo, mesh, wireVao)`" in
  ridge, ground, trunks, far (twice), buried, fall, snow, growth; the quad indices (`a, a+2, a+1, a+1, a+2, a+3`)
  copied into buried (far now lays its trees with trunks.ts `treeIndices`, fall draws one instanced quad); two vertices a row into snow, growth; ridge and ground's `setup()` and their
  arc / u0 / `inward` / `STRIP_TILE` loop nearly the same. A `Mesh` (`mesh(gl, …)`, `freeMesh(gl, m)`),
  `quadIndices(n)`, `stripIndices(n, rows)` and a `stripAlong()` in curve.ts: about 150 lines.
- **Optional lifecycles.** 9 of 15 kinds have empty `setup()` and `upload()` (sky, rays, rain, fireflies, fog, hyphae,
  far, roots, snow), many layers empty `setup` / `build` / `dispose`; four use `frame()` only to reset a legend
  counter. The full-screen draw is written seven times, the `wireScreen` block four: `screen(ctx)` and
  `wireScreen(ctx, color)` in layer.ts.
- **Snow does two jobs.** The pack (a mesh at `ridge`, `floor.front`) and the flakes (full screen at `sky`, `air.back`,
  `air.front`, `journey`), the flakes half nearly rain.ts line for line (the `BACK` / `FRONT` / `JOURNEY` constants,
  far and near programs, the pass helper, the draw counter, the wire). A `SnowpackKind` and a `FlakesKind`, rain and
  flakes on one small screen-weather helper.
- **Kinds wired to kinds.** `FallKind(buried)` only borrows `atlasTex[GROUND_ATLAS]`; `SnowKind(ridge)` reads only
  `ridge.stripH`, a function of one picture's size; `layers/fall.ts` imports `placePieces` from `../slice`. A shared
  atlas cache on the stage, `stripH(a)` exported from ground.ts; roots `hold` / `release` their trunks as far does.
- **Per-frame allocations in draws:** `uGrade: [...t.tint, t.saturation]` per tree (trunks, roots), `uBark` per tree
  (roots), `rows.slice(-ROWS)` and a `{ uMist }` per row (far), `air()` with two `LEAVES.map(treeSeason)` and a spread
  (fall), `{ ...own, uPart }` (rain, snow). Work them out in `build()` or keep them as fields.
- **Repeated values:** snow's `BURY = 30` is ridge's `RIDGE_BURY`; the `moss-0..3` list is in ridge, trunks and ground;
  `g.drift[0] / 100` seeds both fog and fireflies.

## Readers and world

ribbon.ts holds up: its NaN and duplicate handling, mitre and diagonal flip are sound and tested. Within one engine the
readers are deterministic (no `Math.random`, Maps and Sets in insertion order).

- ~~**Claims indexed for nobody.**~~ Done: a grid per set of kinds asked for, made at its first query and caught up
  at the next, with a bit per cell; roots and hyphae are never indexed. Measured: a slice read 16.1 → 12.3 ms
  (28 texts, Bun on an M4), every forest read identical. The guess was half right: a query walked almost none of
  their pieces (0.09 pieces per query); the time went to map lookups on empty cells (5 a query, 133k a read) and to
  indexing pieces no one asks for. A grid per kind made it slower (two lookups a cell for two kinds).
- **readGround in V8:** after the allocations (see above) Chromium spends it spread out: the hyphae's main loop, the
  spread (about 12 %), `births.sort()` (5 %), the `Map` cell grids (8 %). Flat-array grids would be the next step.
- **The ground → world cycle** exists because `readGround` lives in ground.ts (which imports world.ts, which imports
  ground.ts, as do roots, space, far, ribbon). Move `readGround` and `Ground`'s assembly to world.ts: ground.ts becomes
  a leaf, and the "nothing of ground.ts at the top level" warnings and roots.ts' deferred `START` go.
- **The Feature machinery checks less than it looks.** Stage and array order fix the run order, so `after` only
  asserts that order; parts come back from a `Map<string, unknown>` through casts (`partOf`), and `Ground` repeats
  four of them as typed fields. A plain sequential `readWorld` returning a typed record would let tsc check what runs
  at runtime now; keep a `features` hook for tests, unless pluggable features are really planned.
- **Features coupled by assumption.** `CROWN` finds trunk feet by filtering surface claims and takes `feet[i]` for
  tree i: any other trunk claim misaligns them silently (let `TREES` return its claim ids). `CLIMATE` changes the
  `crown` part afterwards, so a flora feature reading `crown.season` sees the value before it.
- **Two conventions for one thing.** `span` is defined in seven readers; roots.ts `turn()` is hyphae.ts' inline
  formula; roots take +sin as deeper, hyphae as up, and flip the sign around `steer`. ribbon.ts promises "one array can
  claim the room and draw it", but `Shape.capsules` has no stride, so roots copy stride 4 → 3 and hyphae build a
  separate chain. A shared `span` / `turn`, one heading convention (depth down), a stride on `Shape.capsules`.
- `around`'s fallback compares its cell count with `claims.length`, not the pieces (space.ts): a few long chains with
  a big reach walk every piece.
- **Across engines:** measured (4 Dec, 94 texts and 14 journeys in bun's JavaScriptCore against Chromium's V8): of
  about 46 M values 6,968 differ, all in the last 1–2 bits (`Math.sin`/`exp` in `heightAt`, `Math.hypot` in buried.ts
  `reach()`); no branch, count or string differs. hyphae.ts compares `Math.hypot` against thresholds (`FUSE`, `< 80`),
  so a text could flip one; none did. Not pursued.
- **A worker** is blocked today: `Ground` holds class instances (`Soil`, `Floor`) and `Floor.raised` closures, which
  `structuredClone` can't copy. The allocations are done; flat grids next, then if still too slow, readers returning plain data.

## Sound

The second review's (4 Dec). Shared code imports nothing of the mode's, the composer is deterministic per seed, no NaN
reaches an AudioParam, and reduced motion stops the hyphae's beat.

- **A bridge into winter's vi°** gets a bare dominant: its root lies outside the new key and is kept, its fifth and
  ninth are filtered out, leaving root and fourth, still logged as "sus4" (composer.ts `bridge`; "C♯sus4 > F♯°").
- The wind's, rain's and crickets' gains never reach 0 (`setTargetAtTime` each frame), so Chrome's silence
  optimisation never applies: about 40 nodes run on a phone on a calm, dry day. Set a gain to 0 outright under a
  threshold, if it shows in a profile.
- In `loadPiano` and `fetchAssets`, a failed fetch sets `loaded = 0` while its siblings in the same `Promise.all` keep
  adding: a retry counts too much (clamped to the total).
- **The far trees' mesh**: a far tree is the forest's 17 × 3 mesh (64 triangles, 2 before). With the
  foot blend branched home is still 0.39 ms over before (perf.ts, M4: far 0.29 → 0.43 ms); wide is as
  before. Fewer columns for rows at rest (they never bend much at that size) if it matters.
- Tests worth adding: a bridge with Christmas on either side, a beat handover with a stretch, a vi° landing.
  `test/fakeaudio.ts` drives `Music` and the `Sampler` on a clock the test moves.

## Tests missing

- Soil readers fuzzed: the 200 random texts check only the terrain; roots and hyphae see 15 fixed texts, no lone
  surrogates or NUL, no check that `births`, `rises[].birth` or the hyphae's `pts` stay finite, no slice above 1.
- A net with no sheath or no spore.
- "the season decides how much fruits" (test/undergrowth.test.ts) takes about 6 s under load, over bun's 5 s default: it
  failed once in a full run (4 Dec). Fewer texts, or a timeout of its own.
- "readGround stays within its budget: 20 ms" took 33–92 ms while perf runs shared the machine (4 Dec): a wall-clock
  budget fails under load. The same for world.test and mycelium.test's 5 s timeouts.
- perf.ts takes the first draw into a framebuffer as the scene target (bench.ts `scenario()`), which is now the sky's
  (1/`SKY_DOWN`): the header shows its size, and the fragments, overdraw and ns/frag columns are 0 for every group.
  Only ablate is valid until it picks the right one.
- Journey chains beyond the trunks (`test/world.test.ts` chains 24 for them): timing, finite births.
