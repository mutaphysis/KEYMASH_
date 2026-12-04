# MYCELIUM_ — improvements found in review

A read-only review of the mode on `main` at 86c29d2 (3 Dec), in five parts: the render core, the shaders, the layers,
the animation and time, the readers and the world. Findings marked *(checked)* were confirmed in the code after the
review; the rest are the reviewers' readings, each named by file and function so it can be found again. Nothing here
was measured unless it says so: run `bun scripts/perf.ts --label before`, change, `--compare before` first.

Fixed since (cbf403f, c450310, 5202969): the far woods narrowing to 5–8 trunks for good; `far.frag` lighting rows
at rest, where none of it shows; derivatives after a discard in `roots.frag` and `flakes.frag`. Then the soil's
index (see Readers and world).

A second review (4 Dec) read what came after, up to a96c247: the sound (composer, music, sampler, wind, rain,
crickets), the far trees on the forest's mesh, the soil bend, the space grid, the hyphae on the piano. Fixed then
(d44707d, bc583f2, 916608f, 6279266, f867420, f1459e5): a note scheduled ahead choked by one struck before it; the old
piece's bar listed as sounding over a bridge; a new season kept the old song for three phrases; the answer's grating
ninth; the loading bar waiting on a manifest's exact size; the far trees' foot blend on every far pixel. What it found
still open is under Sound, and added to Bugs and Shaders.

## Where to start

1. The open bugs below: the far leaves' clock, times that grow without bound, an edit reverted after its preview.
2. Measure the two big unknowns: dropping the `WEATHER` program variants, and a uniform buffer (or a frame stamp) for
   `Shared`.
3. Split `Canopy` and `ShadeMap` out of `slice.ts`; collapse the depth slots to back / per step / front.
4. Falling leaves and plants built in the vertex shader; the journey as one timeline.

## Bugs

- **Far leaves fall on the wind's clock.** *(checked)* `layers/fall.ts` passes `uTime: c.windTime`, and
  `fallfar.frag` (`leaves()`) scales the fall by it: far leaves, and those falling through a journey, drop up to about
  3× faster in a storm, while the near ones (fall.ts) fall in real time. Fall on real time, swing on `uWindTime`
  (already declared there through air → env → wind).
- **Times grow without bound.** `clock.time` and `windTime` reach the shaders as float32. Rain's `speed * uRainTime`
  (`rain.frag`, about 3000 view units/s) stair-steps after an hour or so; flakes, `fallfar` and `env.glsl`'s
  `uWindTime * 45` later. Only the post seed wraps (`% 1000`, render.ts). Wrap each on the CPU at a period its shader
  tolerates (rain is chaotic: any period hides the jump). `piano.run` (render.ts, the beads' periods, `uRun` in
  hyphae.frag) too, slowly: about 1 a second.
- **An edit reverted after its preview keeps its forest in front.** *(plausible, not traced end to end)* Typed back
  after `preview` put the edit's forest in the front row but before departure: `wanted` goes back to null, nothing
  undoes the preview, and the text's next slice is read standing on the edit's trees (director.ts `grow`, render.ts
  `preview` / `stand`). Remember which `Next` was previewed; mist the row back when it no longer matches.
- **`lifeAt` can hang.** `undergrowth.ts` `lifeAt`'s `for (;;)` never ends on a NaN or infinite `t` or `delay`, and
  walks every past life each frame, so it slows as a slice ages. Return null on a non-finite step; jump whole cycles.
  `lifeStarts` (added for the piano's answers) walks them the same way, for every mushroom every frame (player.ts
  `blooms()`, which also makes an array, objects and id strings each frame).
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
  `Story.follow` tracks frame-rate dependent; `depart()` sets `src`/`slice` before `addSlice` can fail. Two doc
  comments lost their place: DrawCtx's sits over the `GROW_*` constants (layer.ts), `lifeAt`'s over `lifeStarts`
  (undergrowth.ts).

## Render engine

- **Depth slots are finer than needed.** Only the canopy writes depth, and the `ANCHORS` loop orders the draws: every
  anchor before the forest behaves the same against the canopy, and every one after it. Three regions do: one depth
  behind everything, one per step (piece, trunk), one in front. `assignSlots`, the `slot` map and "adding anchors
  never moves a depth" mostly go (slice.ts).
- **`slice.ts` holds three jobs** (877 lines). A `Canopy` (`Leaves`, `solidRows`, `placePieces`, `buildCrown`,
  `drawCanopy`, `leaves()`, its legend and wire) and a `ShadeMap` (`LeanPair`, `shadeBox`, `SHADE_*`, `bakeShade`, the
  lean in `frame()`) would leave the slice its orchestration. The shade bake reads `TrunkLayer.verts` through
  `Slice.trunks`: give the trunks layer a `bounds(tree)` instead.
- **Shared uniforms go up again on every program switch.** *(checked)* `Program.use` (src/engine/gl.ts) walks all ~45
  `Shared` keys, setting each the program declares (`bindTexture` for samplers) on every `use()`: per slice, per part,
  twice for the current slice in a journey. A std140 uniform buffer for env, wind, camera and shade, filled once per
  `look()`, or a frame stamp a program checks first. It would also make "one owner per group" the code's, not a
  comment's: today `GroundKind` gets `common` in its constructor, layers write through `bind`, the slice and the
  renderer directly, and render.ts' 45-entry default holds other owners' defaults.
- **The renderer reaches into layers.** *(checked)* `Slice.far` runs `find(instanceof FarLayer)` on every call, and
  the director calls `stand()` every frame past `PREFETCH`: cache it as `trunks` is.
- **`draw()` mixes three paths** by `part`. `drawBack(ctx, tested)` + `drawFore(ctx)` (`'all'`: the canopy, the back
  tested, the rest; early-z under the leaves kept). The "bind target, viewport, depth off, premultiplied" block is
  written four times (slice.ts, render.ts): one `overlay(gl, target)`.
- **The scene target's colour is never cleared**, only depth: a tiled GPU loads last frame's colour. Clear both at the
  pass's start, `invalidateFramebuffer` depth before post. A hidden sky (debug) then leaves nothing behind.
- **`follows` is fragile.** `last = l` is set even when a layer drew nothing, or with another program than its next
  call expects (rain and snow use several). Document it as "nothing else drew", or drop it unless perf.ts shows a
  gain.
- Shade is baked for slices at opacity 0 (`Slice.frame`). Per-frame allocations: render.ts `draws` tuples and the
  `Math.max(...map())`; slice.ts `drawCanopy`'s tuple array and uniform objects, `leaves()` an object per tree per
  pass, `forEach` in `frame`, `LeanPair.follow` a new array.

## Shaders

- **The `WEATHER` variants double the lit programs** (13 → 26 of 48). For them: a calm forest runs none of their code
  and stays byte-identical. Against: `weather()` already branches on `uWet`, `uPack`, `uNight`; it leaks into a layer
  (`hyphae.frag`); buried's three unlit passes compile twice; the plain `snowpack` and `snowHill` are never drawn
  (snow draws only while `pack > 0`, which makes `weathered()` true). Measure always-`WEATHER` against now on calm
  views; within noise, collapse them to uniform branches and re-baseline the pictures once. At least drop the dead
  ones.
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
- **Cheaper:** mossfill does the same as soilTap did, smaller: bake it too; tree.frag's four fbm a pixel on static trees could be baked per tree. The six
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
- **Falling leaves on the GPU.** Every frame each leaf's 4 vertices × 13 floats are rebuilt and uploaded (about
  230 KB at `FALL_MAX`), with a new 9-float `look` array per leaf *(checked)*, `floor` and `quad` closures, and the same
  with reduced motion, where nothing moves. One instance per leaf, its corners built in fall.vert from `gl_VertexID`;
  upload only after `step` or `reset`.
- **Plants bent on the GPU.** growth.ts rebuilds every plant's column each frame for the sway alone, which wind.glsl
  has (`swayAt`): pass sway and phase per plant, bend in growth.vert, rebuild on a season change only; keep the CPU
  path for the mushrooms. Its "reused frame to frame" comment holds for the array only: `look`, `sides` and a
  `standing` entry are new each frame.
- **The leaf prewarm may hitch a journey's start.** `Fall.reset` runs `PREWARM` (70 s at 1/15 s, about 1050 steps)
  over up to 1100 leaves, synchronously in the first `frame()` after `addSlice`, as the flight begins. Measure; a
  coarser step, or the lying leaves placed directly (as reduced motion does) and only the last ~10 s simulated.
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
  copied into buried, fall (far now lays its trees with trunks.ts `treeIndices`); two vertices a row into snow, growth; ridge and ground's `setup()` and their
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
- **Allocations in hot paths:** space.ts `steer` a `walls` array per call, a `[1, -1]` per wall, a closure in
  `around`, and pieces spanning cells pushed as duplicate walls; `nearest` a `Hit` per improvement; hyphae.ts makes
  every point an 8-float array before `soften`, which maps new ones again. Scratch buffers, a visit stamp, one flat
  stride-8 buffer.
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
- **Across engines** *(uncertain)*: roots and hyphae branch on accumulated `Math.sin` / `atan2` / `exp` / `pow`, which
  V8 and JavaScriptCore needn't round alike: a `?code=` link may grow another net in Safari. One cross-engine snapshot,
  or say so in the README.
- **A worker** is blocked today: `Ground` holds class instances (`Soil`, `Floor`) and `Floor.raised` closures, which
  `structuredClone` can't copy. Do the grid and the allocations first; if still too slow, readers returning plain data.

## Sound

The second review's (4 Dec). Shared code imports nothing of the mode's, the composer is deterministic per seed, no NaN
reaches an AudioParam, and reduced motion stops the hyphae's beat.

- **`heard()` can run ahead of the audio clock** *(plausible)*: sound.ts takes `getOutputTimestamp()`, which is
  `{0, 0}` before the first rendered block and stands still while the context is suspended (an iOS interruption),
  plus `performance.now()` since. `lastAnswer` is then set in a future the audio clock reaches only as late as the
  suspension lasted: no answers till then, and `swell()` reads the wrong time. Use it only while `running` and
  `performanceTime > 0`, or clamp it to `currentTime`.
- **`onsets` grows while muted**: only `swell()` trims it, and `ForestSound.light()` returns before calling it when
  muted, while `tick()` goes on scheduling (10–20 a second). Trim in `tick()` or `note()`.
- **The voices are never disconnected** *(plausible)*: wind, rain and crickets' `stop()` stop their sources only;
  panners, filters, twelve delays and the crickets' convolver (its `roomImpulse` made again) stay connected, a new set
  each RUN. Their gains never reach 0 either (`setTargetAtTime` each frame), so Chrome's silence optimisation never
  applies: about 40 nodes run on a phone on a calm, dry day. `disconnect()` in `stop()`; set a gain to 0 outright
  under a threshold.
- **A bridge into winter's vi°** gets a bare dominant: its root lies outside the new key and is kept, its fifth and
  ninth are filtered out, leaving root and fourth, still logged as "sus4" (composer.ts `bridge`; "C♯sus4 > F♯°").
- The loading bar keeps `role="progressbar"` at opacity 0: screen readers announce it after loading and in modes that
  load nothing. Toggle `hidden` with `.on`.
- In `loadPiano` and `fetchAssets`, a failed fetch sets `loaded = 0` while its siblings in the same `Promise.all` keep
  adding: a retry counts too much (clamped to the total).
- **The far trees' mesh**: since 7b18d33 a far tree is the forest's 17 × 3 mesh (64 triangles, 2 before). With the
  foot blend branched (f1459e5) home is still 0.39 ms over before (perf.ts, M4: far 0.29 → 0.43 ms); wide is as
  before. Fewer columns for rows at rest (they never bend much at that size) if it matters.
- Tests worth adding: a bridge with Christmas on either side, a beat handover with a stretch, a vi° landing.
  `test/fakeaudio.ts` drives `Music` and the `Sampler` on a clock the test moves.

## Tests missing

- Soil readers fuzzed: the 200 random texts check only the terrain; roots and hyphae see 15 fixed texts, no lone
  surrogates or NUL, no check that `births`, `rises[].birth` or the hyphae's `pts` stay finite, no slice above 1.
- A net with no sheath or no spore.
- `lifeAt` with a huge or non-finite `t`.
- "the season decides how much fruits" (test/undergrowth.test.ts) takes about 6 s under load, over bun's 5 s default: it
  failed once in a full run (4 Dec). Fewer texts, or a timeout of its own.
- Journey chains beyond the trunks (`test/world.test.ts` chains 24 for them): timing, finite births.
