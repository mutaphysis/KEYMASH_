# MYCELIUM_ — notes for working on the mode

Under construction: the whole text → a photographic forest floor seen from the side. How it reads and draws:
`README.md` here; the plan for porting the feature branches and its working queue: `INTEGRATION.md`; what a review
found still to fix or simplify (bugs, render engine, shaders, animation, layers, readers): `improvements.md`. Shared
conventions: the root `CLAUDE.md`.

Its words are `lexicon.ts`'s (time of day, weather, season); the cheat sheet (`sheet.ts`, 12 cards rendered by
`bun scripts/sheet.ts`: `mycelium` in scripts/sheet/shoot.ts, one renderer for all cards, the text's climate held by
`RATES`, the camera a quarter of the view above RUN's) shows them, the key bar has their emoji (`KEYS` in mode.ts).
No code view while it plays (`codeview: false`): the text is read as a whole.

A slice shows one ground all its life: another text, or the forest moving on, is a journey to another slice
(`director.ts`: the camera rises, flies through a gap into the far woods, whose front row is the next forest, and
lands in it), never an easing between grounds. Dev builds: Space starts a journey.

A new feature: a file in `layers/` (kind + layer), one entry in `kinds`, its programs in `PROGRAMS`, its wire colour
in its legend; it reads the season and the weather from `ctx.climate`, never from the ground, and the wind from
wind.ts (CPU) or wind.glsl (GPU), never a wind of its own.

## Readers (pure)

- `ground.ts` — `readGround(src, { slice, ongoing })` → the curve's swells and mounds, soil horizon depths, noise
  drift, the moss hill behind (`ridgeAt`: big elliptic moss cushions every `RIDGE_SPACING`, each top `RIDGE_RISE`
  over the floor, one smaller, lower cushion in every gap, joined by a smooth maximum over a base sunk under the
  floor), what lies buried, the trees and their canopy; `heightAt`; `WORLD.top` reaches a little into the tallest
  trees' canopy.
- `trees.ts` — `readTrees()` → `TREES_MIN`–`TREES_MAX` trees across the world, one per slot, each a `TRUNKS` picture
  (none repeating within `UNIQUE` trees), mirrored, tilted, scaled, stretched taller (`STRETCH`), its bark graded, its
  noise seed and moss climb, its kind of `LEAVES` (never its left neighbour's) and their tint, its `pace` through the
  season, its `depth` (neighbours alternate front and back; further back smaller by `DEPTH_SHRINK`); `TREE_SCALE`.
- `crown.ts` — `readCrown(r, trees, x0, x1)` → per tree the six canopy pieces of `PLAN`, and in about half the
  crowns a lobe hanging low toward a neighbour (`LOBE_*`), over its trunk top in `TREE_SCALE` units (not the tree's
  own scale), in drawing order: tree by tree from the back, each crown's pieces `behind` its trunk first (layers 0–1,
  the lobe, and in `BEHIND_CHANCE` of crowns one of the lower pieces), then the rest, each group back to front by
  `layer` (`LAYERS`; at most `CROWN_PIECES`). Each is a U: a lopsided, wobbling superellipse underside with sides
  running up out of the world, back pieces wide enough to close the canopy (the end trees' reaching out of the
  world), the lower ones hiding the trunk's cut top; only undersides show since the view never goes above the trees.
  The forest's `season` 0 summer … 3 winter and per tree `seasons` (`treeSeason`: its kind's lag and its pace);
  `CROWN_OPAQUE`, where slice.ts cuts a piece's mesh. `readFlecks(r)` → `Flecks` (size, share of the canopy's
  gaps letting the sun through), `fleckShare(f, season)` the season's thinning leaves added (slice.ts: `uFlecks`), `fleckLight(rain)`
  their light, none in rain.
- `buried.ts` — `readBuried()` → treasures (the treasure and crystals sheets, gems as likely as any piece) and bare
  stones as manifest frames at x + depth below the floor, sized by the manifest's `s`, never overlapping (`reach`),
  `TREASURE_FEW`–`TREASURE_MAX` treasures, at most `BURIED_MAX` in all.
- `glints.ts` — `Glints`: when each treasure glints (user, 4 Dec), pure: `step(time, dt, view, accent)` per frame (a
  piece within `GLINT_MIDDLE` of the view's middle and at least `GLINT_SIZE` of it, in a view no wider than `GLINT_WIDEST`, held there `GLINT_SETTLE`; again
  at a chord of accent `GLINT_ACCENT`, never within `GLINT_GAP`), `write(time, out)` what the glint pass reads
  (`uGlint`: seconds since, how many). layers/buried.ts keeps one per slice, in its halo quads' order; buried.vert
  finds a treasure's index from `gl_VertexID` past `uFirst`.
- `far.ts` — `readFar(r, trees, x0, x1, terrainOf)` → `FarWoods`: `FAR_ROWS` depths back to front (6 … 2,
  `FAR_STEP` apart), each row a forest still to come: the row at depth 1 + k on slice k on's terrain (`FarRow.terrain`,
  `farFloorAt` its floor), its trees `readTrees` world-wide stretch by stretch across `farReach(depth)` (at most
  `FAR_MAX` in all), only the trunks the forest stands, the back row also `fresh` ones (`freshTrunks`: `FAR_FRESH` the
  forest doesn't, on the 'far.fresh' stream; without them the woods narrowed journey by journey to 5–8 trunks for
  good; `test/world.test.ts` chains 24 journeys). `frontOf` the front row's forest over the world (what the
  next slice stands on), `ahead` an edit's forest in front, `onward` the woods a step on (the next slice's back row
  behind), `settled` without the row that came to depth 1. `farBox` a far tree's picture span; `FAR_RAG`, `FAR_SOFT`
  the floor's moss top (tufts over its line, their soft edge), #defined into the shaders. In the row's own units: a row at depth d shows at
  cam + (p − cam) / d, the camera having no perspective.
- `lexicon.ts` — `readWords(src)` → the `Effect`s a text names and how often, one table of English and German words
  and emoji for every feature; which effect wins is readClimate's.
- `climate.ts` — the session's climate as a deterministic simulation.
  - A `Climate` is state (`year`, `day`, `weather`, `cold`, `seed`) and values derived from it (season, night, sun,
    wind (breeze, gust, `dir`: the text's own from its seed, `Weather.dir`, eased through 0 when it turns), rain,
    snow, fog, cloud: what features read).
  - `readClimate(w, season)` → the state a text starts in from its words (its doc lists the conflict rules; no
    climate word = `CALM` in the crown's season).
  - `settled` / `stepClimate(now, goal, dt, gentle, rates?, push?)`: an edit's different goal re-targets (eased
    forward in time, at once with reduced motion), otherwise it runs at `ClimateRates`: the renderer's
    `CLIMATE_RATES` (from `CLOCK`: a day in 5 min, a spell about every 40 s, wet/soak/pack building; the year 0),
    `RATES` all 0 a static forest (the perf harness, tests). The year moves with the journeys: `passYear` (the
    director, `JOURNEY_SEASON` half a season each, eight a year; with reduced motion too), `toYear` turning what
    falls at winter's edge. `ClimatePush` bends the weather a while over the sky's own (nothing pushes);
    `enterSlice` / `climateOf(now, seasons)` carry it to a new slice, read the season it arrives in.
  - `airOf` composes the air every frame from the live climate through `AIR_STAGES` (season → time of day → weather
    → fog): `SEASON_AIR` keyed around the year (09's summer green-gold, turning amber, autumn rust, winter cool grey;
    spring summer's a third back toward winter's, `SPRING_CHILL`); `FOG_AIR` (paler, softer, the soil's darkness
    kept) by the fog, `FOG_THICK` of the way at most; `DAY[].air` the time of day's (11's `NIGHT_AIR`, dawn, morning,
    late afternoon, dusk, the blue hour; noon and the afternoon mix none, so calm stays the season's to the bit; the
    night's tint neutral, lit() brings the moon); cloud, rain and snow by `overcast()` (`OVERCAST_AIR`: relative,
    its colours drained toward `OVERCAST_GREY` as bright as they are and scaled: rain dims, snow lights the sky,
    never past white; so a rainy or snowy night stays dark). A stage with nothing to do leaves the air alone.
  - `litOf` fills lit()'s uniforms, and the sky's `uSunDir` (`sunDir`: a unit vector toward the key light from its
    slant, the one sun) and `uFog`.
- `wind.ts` — the one wind field, the same formula as `shaders/wind.glsl`: `gustAt(now, x)` 0 … `wind.gust`,
  `windAt` (view units a second, + right), `swayAt(now, x, phase)` (a lean of about -1 … 1 rocking at its own phase),
  `slantAt(now, x, fall)`, `gustSpeed`. Gusts roll from upwind at `GUST_SPEED` on `ClimateNow.windTime` (02's shape,
  on a slow swell); `stepWind` steps that clock (faster in a stronger breeze) and `windDrift` (how far the breeze
  carried the air), called by stepClimate, never with reduced motion; `windOf` the uniforms; `WIND_DEFINES` its
  tuning as #defines; `test/wind.test.ts` reads wind.glsl's functions and holds them to wind.ts'.
- `fall.ts` — `Fall`: the falling leaves' simulation (02's, on the one wind: `windAt`, `gustAt` of a `FallAir`,
  the climate's wind, rain and season). `reset(spawns, seed, air, floor, still, later)` runs `PREWARM` s first (`still`: only
  lying leaves; `later`: as `warm(ms)` is called, `ready` once done), `step(dt, air, floor)` (what is left of a prewarm first); `Spawn` a crown piece's underside (slice.ts `placePieces`), `Leaf`; spawn rate
  by season (`RATE`), gust (`GUST_RATE`) and storm (`FLURRY`), none in snow (`SNOW_STOP` of `snow` or `pack`), rain drops them faster (`RAIN_DROP`, `RAIN_SWING`),
  `NEAR` close to the eye (fading over `NEAR_FADE`); landed leaves settle (`SETTLE`: `Leaf.settle`, `landed` → `lies`),
  lie `REST` then sink away; at most `FALL_MAX`, the oldest lying hastened within `ROOM` of it; `shed` counts.
  `showsOf(l)` how wide a leaf shows; `fallShare(air)` the share falling with no forest under them. `FALL_FRAMES` its
  sprites. `test/fall.test.ts`.
- `roots.ts` — `readRoots(r, trees, soil)` → `Root[]` (per root its tree, points x, depth, radius and the moss's
  depth there (`ROOT_STRIDE`), its `along0`): 6–9 main roots per tree from under its foot (`TREE_SINK` + `START`),
  wandering, drooping, forking, rootlets; `steer` around stones and treasure, kept under `mossDepth` + `CLEAR`; each
  claims a capsule chain ('root'). At most `ROOT_POINTS` in `ROOT_LINES`; whole from the start (no growth). Nothing
  of ground.ts at the top level (ground → world → roots cycle).
- `hyphae.ts` — `readHyphae(r, trees, roots, soil, x0, x1)` → `Hyphae`: 08's net (sheath threads on each tree's
  longest fine roots, none whose tip lies within `SIDE` of the world's sides, strands from their tips that wander, fork and fuse, a link of two cords between neighbouring
  trees, `SPORES` just under the moss (one per stretch of the world, from `SPORE_FIRST` every `SPORE_GAP`, best dig first, each
  `SPORE_DIG` from its nearest sheath: a strand guided down to it (`onto`) and `SPORE_LOOSE` loose ones, all at
  `SPORE_SPEED`), strands rising under the moss: `rises`, where F2's mushrooms go; 3–6 loose `deep` strands from the
  net's lower part down to `HYPHAE_DEEPEST`, steered down, never fusing, rarely forking; a free strand within `SIDE` of a side bends back in;
  a strand from every sheathed tip, then a piece of the net in sight joined to none a spore started (`piecesOf`) grows
  a guided strand from its point nearest the rest, within `JOIN_REACH`, up to `JOIN_ROUNDS` rounds, the pair found
  ring by ring over `JOIN_CELL` cells: no sheath lights up alone, user, 6 Dec).
  The shape is grown first with no time; every point's `birth` comes after, from `spreading()` (Dijkstra, a bucket queue in `SLOT`s) from the
  spores: along each strand at its pace, across its joins (forks, fusions, a link's meeting, a strand set out from a
  root tip and its sheath, a knot's wait), through a tree's roots (a node per tree, each sheath's start `ALONG` from
  it), from tree to tree at `CREEP` where nothing else gets there, every second of it `PACE` times as long (user, 2 Dec:
  more time before the mushrooms); a rise's birth from the spread again, seeded at the
  sheaths (fruiting only once joined to the roots); `pts` `HYPHA_STRIDE` floats (x, depth, radius, birth, arc, seed,
  link, moss, lead: how far its strand fades in, `LEAD_*`: 0 where it is joined, so the net has no holes),
  `strands`, `grown`, `births` sorted for `coverage(h, age)` (0 … 1, the slice trigger's metric). Band from
  `mossDepth` + `UNDER_MOSS` to `DEEP`; `steer` around what lies buried; corners sharper than `SHARP` cut by
  `soften()` (Chaikin, never at a `pinned` join point); each strand claims a capsule chain ('hypha'); `rises` (at most
  `RISES`, `RISE_EDGE` from the world's sides) where the net comes up under the moss, and when: the mushrooms' places (hyphae.frag lifts a rise's cord and knot up
  under the moss only if it fruits; otherwise its knot and the cord's top fade out `BARREN_TOP` under it). A rising strand swells to
  `RISE_CORD` over its last `RISE_SWELL`, and `KNOT` fine threads climb off its last `KNOT_FROM` up to where the moss
  begins (`up` tips: not bent back by the band, never fusing); their points carry their rise
  (float 9 of a point: 1 + index), the layer passes each rise's fruit time (`uFruit`, from the mushrooms' `rise`) and
  hyphae.frag builds the light up along them.
- `undergrowth.ts` (after 15) — `readPlants(r, trees, terrain, surface, x0, x1)` → `Plant[]`: `CLUMPS` of library
  plants along the floor (clear of trunks by `TRUNK_CLEAR`, each claiming its foot: 'plant'), a few smaller on the
  hill where it clears the floor by `HILL_CLEAR`; per plant its sway, phase, `turns` (how far it browns: `browned`
  of the live season) and `summer` (gone in winter: `summerShows`). `readShrooms(r, rises, season, surface, x0, x1)`
  → `Shroom[]`: per rise (by `FRUITS` of the season) a troop of one `SHROOMS` kind (weighed by its seasons; a made-up one, `rare`, `RARE` as likely; the library's
  frames that step back as it grows left out: `SKIP`), its
  first `FRUIT_LAG` after the rise's birth, clear of trunk feet and (its widest picture, `reach`, wandered `WANDER` aside) `SHROOM_EDGE` inside the world's sides, each claiming its foot ('mushroom'); `lifeAt(m, t,
  still)` its life on its slice's clock (`GROW`, hold, `DECAY`, gone, again `WANDER` aside), `lifeStarts(m, from, to)`
  when and where its lives come up (the piano answers them); lives differ in length, so each mushroom's starts are
  summed once and found by bisection (`lifeBy`), at most `LIVES` of them, none on a time that isn't finite; `fruited` the share
  whose first one is up. `PLANTS_MAX`, `SHROOMS_MAX` size the layer's buffer.
- `ribbon.ts` — `Ribbons`, the one builder for floor-relative polylines (roots, hyphae, tunnels, burrows).
  - Points x, depth, radius + the consumer's `extra` floats → a vertex pair per point at radius · `widen` + `pad`
    (`Reach`) along the line's world normal, mitred (`MITER_LIMIT`), the inner side of a tight bend held short of
    folding but never inside the radius, each quad split along the diagonal that keeps it unfolded.
  - World y baked on the CPU from `heightAt` (sampled every 2 units per ground), each vertex's own depth.
  - Layout `RIBBON_SIZES` (pos, offset, across, along, radius, depth); `caps` adds a pair past each end and
    `CAP_SIZES` (the line's ends); `world` takes world y instead of depth.
  - Preallocated, nothing allocated on a rebuild: `add` (reserves `room`, `along0` for a fork), `set` one line in
    place, `clear`, `trisOf`; dirty ranges for the upload.
  - `test/ribbon.test.ts` also times an 08-sized net and 18's worms.

## World and space (pure, DOM-free, no module-level state: two slices stand at once)

- `world.ts` — `readWorld(src, { slice, ongoing, features })` → `WorldRead`: `readTerrain()` (ground.ts) on the
  'terrain' stream, then every `Feature` (`id`, `stage` of `STAGES`, `after`, `read(w)`) by stage, checked
  (unknown/later/cyclic `after` throws before reading).
  - `w.get(F)` only an earlier stage or one in `after`, `w.climate` only after the climate stage.
  - `stream(name)` = mulberry32(hash(src) ^ `saltOf(name, slice)`): slice 0 keeps main's salts (terrain 0, buried,
    trees, crown), other names a hash of the name, slice n > 0 a hash of slice and name.
  - `FEATURES` = `TREES` (claims trunk feet, `FEET` measured per `TRUNKS` picture; `w.stand.trees` when given),
    `CROWN` (after trees; lays the front trunks' bark walks up to under its leaves), `FLECKS` (`readFlecks` on its own
    stream), `FAR` (after trees: `readFar` on the 'far' stream, `w.terrainOf`), `CLIMATE` (`readClimate` for slice 0,
    the session's `ongoing` climate after; the one place the crown's season may move), `BURIED` (soil; claims discs),
    `ROOTS` (soil, after buried), `HYPHAE` (soil, after roots), `PLANTS` (flora, after trees), `MUSHROOMS` (surface:
    `readShrooms` on the net's rises, the climate's season).
  - `Stand` (`WorldOptions.stand`): what a slice the forest flies on to stands on, the front far row's trees and
    terrain; the text gives the rest.
  - A feature reads where things stand; looks that depend on the climate are worked out at draw time from the live
    climate.
  - `readGround(src, options)` is a slice's ground (slice 0 by default): the terrain + `buried`/`trees`/`crown`/
    `climate` + `parts` (by feature id, `partOf(g, F)`), `soil`, `surface`. ground.ts also holds the strip's geometry
    render.ts lays (`STRIP_TILE`, `STRIP_LIFT`, `STRIP_MOSS`, `STRIP_H`, `SOIL_TILE`, `TREE_SINK`).
- `space.ts`
  - `createSoil(terrain)` → `SoilSpace`: claims (disc, capsule chain, hollow — an ellipse until pools bring theirs)
    in 16-unit hash grids over x and depth, one per set of kinds a query asks for (`Index`: made at its first query,
    caught up at the next, a bit per cell whether anything is there; claims of kinds nobody asks for, the roots' and
    the mycelium's, are never put in one); `nearest`, `free`, `steer` (the one avoidance rule: keep the heading if
    clear, else along a wall's tangent on the heading's side; a pocket: most room; inside: out), `horizonAt`
    (`soilHorizon`: soil.glsl's bent horizons at the hex vertex weighted most, `HORIZON` its constants — the test
    reads them off the shader), `mossDepth`, `wetAt` 0 for now.
  - `createSurface(terrain)` → `Surface`: interval claims, `height` over the floor raising `topAt`, `walk(on, pts)`
    a way up from a claim, `walks()` the floor cut where ways up start + the ways, joined.

## Assets

- `assets.ts` — `fetchAssets()`: the textures and atlases the scene uses, byte progress, decoded premultiplied,
  started when `mode.ts` loads; `fetchTrunks(ids)`: only the trunks a forest and its far woods stand (world.ts
  `trunksOf`; the player and the perf bench), each fetched once
  (`TREE_PAGES`, their reliefs); `CANOPY` / `LEAF_FILL` per kind of leaves, `s` per texel; `ATLASES` (buried),
  `GROWTH` (plants, the mushrooms' two pages: growth.frag picks one per sprite, a life whole on one).
- `assets/` — the forest library copied from `scripts/forest/samples/pack`, as pack.py wrote it and the plants' atlas cleaned by
  `matte/clean.py` (a repack loses that: run clean.py on the pack again, set the atlas's bytes in the manifest); ignored by oxfmt.
  New textures come from `scripts/forest/12-library.ts` + `matte/pack.py`; trees one per page, each with a
  `relief-trees-<n>` page beside it: normal + depth from Depth Anything V2 run locally by `matte/relief.py`.
  The mushrooms (4 Dec) were packed at 4 texels a view unit and only their pages and frames taken into the manifest
  (the plan in samples/ has a density of 4 for them; a full repack re-encodes the other atlases a few bytes apart).

## The picture

- `gl.ts` — meshes, target, textures; programs come from `src/engine/gl.ts`. `vertexBuffer()` +
  `vao(gl, vbo, sizes, indices, instanced)`: a mesh's interleaved float layout stated once (a wireframe is a second vao over the
  same buffer; `instanced`: the floats per instance, `indices` one instance's corners), `pointAt` its attributes at a
  later vertex or instance; `ribbonMesh(gl, ribbons, extra)` / `uploadRibbons` a `Ribbons`' buffer, triangle and edge vaos and
  what changed of them; the scene target carries a depth buffer; `clearTarget` the bound one's colour and depth.
- `render.ts` — `ForestRenderer`: what every slice shares.
  - 2D camera `cam` + `zoom`, `pan`, `zoomAt`, `homeY(x)`; the budget-sized scene target (and `aside`, for a forest
    with an opacity); `ready` and the programs (a hot relink re-bakes every slice's shade).
  - The kinds of layers (`kinds`: their pictures as textures; the trunks' kind counts who stands a trunk (each
    slice's trunks and far woods) and frees its textures with the last, so `addTrunks()` before `setGround()`).
  - The one `ClimateNow` (`settled`, `stepClimate` toward the text's climate (`text`: the first forest's or an edit's; a journey's forest is `carried`, its climate a snapshot of the one going on, never a goal; an edit's journey `travel`s there: `travelClimate` from a copy of the climate as it set out to its text's `settled`, by share of the flight, the text kept while the old forest still shows),
    `airOf`, `litOf` and `windOf` into `common`, the uniforms every program shares: `Shared` in layer.ts, one owner
    per group; written in `frame()` and a slice's `look()`, each ending with `touched(common)`, as a program sets
    them again only then); at `debug.rates ?? CLIMATE_RATES`; `ongoing(seasons)` the climate as a next slice reads it
    (`enterSlice`, `climateOf`: the player passes `JOURNEY_SEASON`), `passYear` the director's.
  - `slices` in drawing order, `current`, `setGround(g)` (shown alone: the start), `addSlice(g, from)` (far woods
    `onward`) / `dropSlice(s)`, `stand(s)` (the front row's forest, the same object while that row stands),
    `preview`, `mist`, `settle`, `forward` (→ `uForward`), `gapNear(x)` (the director's); post, `wire` /
    `wireLegend()`.
- `slice.ts` — `Slice`: everything built from one Ground, disposable: a layer of every kind.
  - The canopy (opaque, drawn first, front to back, writing depth: bodies, then the `crownFringe` cut-outs;
    `buildCrown`, `forestOrder()` → `order`); `placePieces(g)` where each piece hangs (the canopy's mesh and the
    falling leaves) and its shade map (`bakeShade()`, `SHADE_*`: RG8 tiles over the world,
    layer 0 the floor's, `SHADE_TRUNK + tree`, `SHADE_PIECE + piece`; leaning `shadeSlant(sun)`: half the sun's lean about
    the calm afternoon's, `uShadeSlant` in crown.glsl; `frame()` bakes the trunks' and pieces' again once the sun is
    `RESHADE` off it; the floor's and the sun shafts' (`SHADE_RAYS` and the one after, at the sun's own lean) are each
    a `LeanPair`: two tiles at leans either side of the live one, blended by where it lies (`uFloorShade` →
    shademap.glsl `floorShadeAt`, `uRays` → rays.frag), the tile the lean left baked `FLOOR_STEP` / `RAY_STEP` past it,
    so they move on instead of jumping: `bakeShade(all, floors, rays)`).
  - The depth slots (`assignSlots()` from the anchors: one per anchor a layer draws at, one per piece and trunk;
    `depth(slot)` through `depthRange`, every vertex shader puts z at 0).
  - Its `clock` (`age` while `grows`: all growth); `metrics` (named 0 … 1 values its layers report, e.g.
    `'hyphae.coverage'`, for whatever decides to move on); its forest's `view` (`SliceView`: scale about a focus,
    offset, opacity); `look()` turns it into `uCam`, the identity exactly the camera; `split` while a journey moves
    it; `far` its far woods' layer (`FarLayer`: `woods`, `set()`, `mist` by row depth; found once, in the
    constructor: `stand()` asks for it every frame).
  - `draw(base, climate, into, part, clear)`: `'all'` its layers' `prepare` first (their own targets), then it binds
    `into` (and with `clear` clears its colour and depth: render.ts passes it for a target's first draw of the frame,
    so a tiled GPU loads nothing of the last frame, and after the prepare, so the clear isn't a pass of its own);
    `'back'` the prepare and the `BACK` anchors only (as the camera is), `'fore'` the canopy and the rest. Each slice
    (or forest) is drawn after a depth clear, so slices never compare depths. render.ts draws whole slices, or while
    split the current slice's `back` then every `fore`, one with an opacity through its own target and `fade`, the
    far floors reaching to the view's bottom (`uReach`). Then, while split and no forest is whole, `drawJourney(…,
    share)`: each layer's `journey()` (the session's weather, which mustn't fade with the forest it fell on), through
    the camera as it is, over everything. Before post the targets' depth is invalidated (not stored).
- `layer.ts` — `ANCHORS`: sky, far, ridge, floor.back, ground, soil.voids/roots/fungi, air.back, the tree anchors per
  tree in the forest's order (behind / trunk / front, at the trunk's depth), floor.front, soil.front, air.front, each
  documented. `Clock`, `Shared`, `DrawCtx` (gl, programs, common, clock, climate, ground, view, `at(anchor, tree)`,
  `follows`, `leaves(on)`: draws kept to where a canopy piece stands, in front of it — the depth test turned round at
  the back, since only the canopy writes depth; the frame turns it off after each draw), `FrameCtx`, `LayerKind` (once per renderer: anchors, `setup`, `upload`, `slice()`), `Layer` (per
  slice: `setup`, `build`, `bind`, `prepare` (draws into targets of its own before the slice's pass: the sky),
  `frame`, `draw`, `journey` (what of its air keeps falling while a journey shows no forest whole: the rain, the snow),
  `legend`, `wire`, `dispose`), `edges()`, `freeMesh()`.
- `layers/`
  - `sky.ts` — the sky worked out at 1/`SKY_DOWN` of the canvas in `prepare` into a target of its own, `uSky` in
    `Shared`, shown full screen by `skyShow`.
  - `far.ts` — `FarKind`, given the trunks' kind: per slice a mesh per far tree (trunks.ts `treeGrid`, the forest's
    trees' own: its foot bent with its floor) and a mesh per row's floor
    (`FLOOR_COLS` columns, three vertices each: over the line, on it, its foot, which `farfloor.vert` lowers only to
    where the forest floor or the row in front covers it), laid out once per forest (`partOf(g, FAR)`); row by row
    from the back a draw per trunk group, then the row's floor, all opaque and fading into `uSky`; its trunks held
    in the trunks' kind; `wireFar` / `wireFarFloor` their edges.
  - `ridge.ts`; `ground.ts` (also owns the floor's shared uniforms: strip, soils, moss carpets; `uGroundAt` per
    slice; per slice the soil horizons' bend baked per hex vertex, `BEND` the vertices the mesh reaches, at its first
    draw (`soilBend`, soilbend.frag: a float's bits in RGBA8) and again after a relink); `trunks.ts` (`TrunkKind`: the trunks' pictures, counted textures; `treeAt()`, `HAZE`; `treeGrid()` a tree's mesh,
    its foot bent with the floor, and `treeIndices()`, the forest's trees' and the far ones'); `buried.ts`
    (`PASS`).
  - `fog.ts` — `FogKind`: the ground fog's three `VEILS` as thick as `climate.fog` (none without it), each a band
    across the view (fog.vert) at its anchor: `floor.back`, the first front tree's `tree.behind` (`FOG_BACK`; at
    `floor.front` without one), `floor.front`; banks `BANK` high by the fog; its noise seeded by the ground's drift;
    `wireFog` outlines the bands drawn.
  - `roots.ts` — `RootKind`, given the trunks' kind (the bark is each tree's trunk picture): one `Ribbons` of every
    root with caps (`aEnds`: roots.frag fades a fork in out of its parent), built at the shadow's reach; shadow pass
    whole, then the bark per tree from the back (`trisOf` its lines), narrowed in roots.vert.
  - `hyphae.ts` — `HyphaeKind`: one `Ribbons` of every strand, thread + `GLOW`; `frame()` reports
    `'hyphae.coverage'`. By night (hyphae.frag's `WEATHER` twin) the glow grows (`NIGHT_GLOW`) and spills onto the
    soil (`NIGHT_SPILL`).
  - `fall.ts` — `FallKind` (given the buried kind: the ground atlas is its texture; `luma` each sprite's mean
    brightness) at `air.back` (leaves behind the trunks) and `air.front` (the rest): per slice a `Fall` from the
    pieces of layer `SHEDDING` on, its prewarm run `WARM_MS` a frame while the slice is unseen and the rest at its first
    draw (a journey's next forest: no stall as the flight begins), then stepped in `frame()` with each tree's season now (`treeSeason`); one instance
    per leaf (`STRIDE` floats: its middle, its two half axes turned, its sprite's corners, its look), refilled after a
    reset, a warm or a step (nothing while still with reduced motion) and uploaded at the next draw; fall.vert builds
    the quad's corners from `gl_VertexID`, the front draw's attributes pointed past the back's (`pointAt`: WebGL2 has
    no base instance); `wireFall` their quads; `fall.frag` lit as `LEAVES`, eased into lying by `aLie`. At `far` too (`fallFar`) and
    in `journey()` (`fallJourney`): `fallfar.frag`'s cell grids of leaves with no forest under them (`FallKind.air()`:
    the sprites, each kind's season, `fallShare`; dropping on the slice's clock as the near ones do, swinging on the
    wind's), so leaves fall on through a journey.
  - `fireflies.ts` — `FireflyKind` at `air.front`: `fliesOut(climate)` (the night from `DUSK`, the season by the
    year (`SPRING` from once the crowns are green), a few in a drizzle, none from `RAIN_DOWN` of rain, in snow, or on
    snow lying (`PACK_DOWN`); the crickets sing by it too); `FLIES` quads from `gl_VertexID` (firefly.vert: homes across the world from the
    forest's seed, wandering over `floorAt`, flashing on their own beats), nothing drawn while none are out;
    `wireFly` their quads.
  - `snow.ts` — `SnowKind` (given the hill's kind: its tufts' lift) at `sky` (far flakes, `flakesFar`), `ridge`
    (the hill's pack, `snowHill`), `air.back`, `floor.front` (the floor's pack, `snowpack`) and `air.front`
    (flakes.frag, `uPart` the pass): flakes while `snow`, the packs while `pack` (`DEPTH`); a two-ribbon mesh (`UNDER`,
    `OVER` round each curve) built per forest; `journey()` the near flakes on no floor. Listed before the fog and the
    plants, so the veils and the mushrooms come over the floor's pack.
  - `rays.ts` — `RaysKind` at `air.back`: the sun shafts (rays.frag), full screen, `uRays` the shade map's two
    `SHADE_RAYS` tiles slice.ts bakes (`crownBeams` at the sun's own lean, a `LeanPair`) and their blend; and at `far`, over
    the far rows, the far beams (`raysFar`, rays.frag `FAR`: `RAY_FAR` deep, background, so on through a journey);
    not drawn without a sun. `rayLight(climate)` their share of the light (`uRayLight`): fainter from dusk on, none
    in rain, faint in snow.
  - `rain.ts` — `RainKind` at `sky` (far streaks, `rainFar`), `air.back` (streaks into the moss, drips, veil) and
    `air.front` (the nearest streaks, splashes): rain.frag, `uPart` the pass; the slant `slantAt` at `FALL`, eased
    once a frame; `journey()` draws the streaks and veil on no floor while a journey shows no forest whole. The drops'
    clock (`uRainTime`) wraps every `RAIN_WRAP` s so float32 keeps the fast streaks smooth (the wrap re-seeds them:
    reads as more rain); the curtains' slow noise keeps the whole clock (`uCurtainTime`).
  - `growth.ts` — `GrowthKind` (the `GROWTH` atlases): the plants at `floor.back`, the mushrooms at `floor.front`
    (each `deep` in the moss, cut below a ragged line `SHROOM_COVER` over its foot: `aCut`). A column of `ROWS` rows
    per plant and mushroom laid at rest on the CPU, bent in growth.vert (wind.glsl `swayAt`; `aSway` where it
    stands, its phase, its reach, its height; `aTilt`): the plants' (browning, `summerShows`) only when the ground,
    `browned` or `summerShows` changed (`plantsFor`), the mushrooms' (`lifeAt`) every `frame()`; uploaded at the
    first of its two draws, the plants only after a rebuild; reports `'growth.fruit'`.
  - `curve.ts` the strip-along-a-curve mesh helpers, `picture.ts` `meanColor` (each band of a picture measured once)
    and `gain`.
- `shaders/` — one GLSL piece per file, `#include`d and compiled by `src/engine/shaders.ts`.
  - `index.ts` `#define`s `CROWN_PIECES` and `CROWN_OPAQUE` from crown.ts, the far floors' `FAR_RAG`, `FAR_SOFT` and
    the furthest row's depth `FAR_BACK` from far.ts, and the wind's tuning (`WIND_DEFINES`)
    from wind.ts, and pairs the stages in `PROGRAMS` (a new program: one entry; one whose stage calls `lit()` goes
    into `LIT`, which also makes its `<name>Weather` variant with `WEATHER` defined: `withWeather(p)` swaps those in,
    and slice.ts draws with them while `weathered(climate)` (night, wet or snow), so a calm forest runs no weather
    code and its pictures stay byte-identical; the snow's packs, drawn only while a pack lies, have only the `WEATHER`
    one); `sources()` (the perf harness names draws by them),
    `await programs(gl, onSwap)`.
  - Pieces: `noise`, `camera`, `blend` (height blend), `hex` (hex tiling); `wind` (the wind's uniforms, filled once
    a frame by `windOf`, and `gustAt(x)`, `windAt(x)`, `swayAt(x, phase)`, `slantAt(x, fall)`: plain floats, any
    stage may include it).
  - `env` — the climate's uniforms every lit shader shares, filled once a frame from `airOf` and `litOf` (`uSunDir`
    and `uFog` too, for the sky), and `wind` included; and `lit(Surface)`, the one place a surface gets its light: a
    lit stage builds a `Surface` (its colour, kind LEAVES/BARK/SOIL/STONE, moss share, depth under the floor, `light`
    (the canopy's shade over it: set there, not multiplied after, so the flecks aren't dimmed by it), facing up,
    normal, tips, `fleck` (how much of a fleck lands on it, 0: none worked out), `squash`); the key light, and in a
    lit program's `WEATHER` variant night, wet (soak band, drops, bark sheen) and snow; then `flecks()`.
  - `fleck` (included by env: `fleckAt(p, squash, open)` two layers of `fleckLayer`, a 3 × 3 cell search on
    `uWindTime`, `FLECK_COARSE` (#defined by growth.frag) drops the fine one; `fleckLit` the screen-blended add,
    coloured by `uSunWarmth` and `uNight`; `uFlecks` per slice: size, share and light).
  - `air` (the air's colour at a height: sky and haze); `sky` (`skyAt(screen, world)`: the air toward a glow where
    `uSunDir` points, as strong as `uSunStrength`, the moon's by night; a mist band along the furthest far floor
    (`FAR_BACK`), its crest rounded (`MIST_CREST`) so its falloffs above and below meet without a crease, drifting
    with `uWindDrift`, thicker in `uFog`); `fog` (`fogBank`: the ground fog's banks at a point, its height over the
    level it settles to, on `uWindTime` and a drift the caller takes from `uWindDrift`; `fogReach` how high one
    shows; fog.frag lights it, far.glsl's `farMist` lays it over the far rows); `far` (what the far trunks and floors
    share: `skyBehind`, the sky's own texels from `uSky`; `farFloor`, a row's floor's look, also over its trees' feet; `farMist`, the ground fog's banks on a row's floor, rising
    over a row sinking in its `uMist`; `farSunk`, the last of the way gone evenly); `fardepth` (`farDepth`, a
    row's depth now, `uForward` closer; `farBlur`, `farFog` by depth, none at 1; `FAR_PACK`, how far a pack raises a row's floor).
  - `soil` (horizons; `soilBend` the borders' bend at a hex vertex, read baked by `bakedBend`: half the floor's cost
    when worked out per pixel), `mossfill` (hex-tiled moss carpets), `strip` (a ground strip in 1D Voronoi cells, no mirror
    axes; `uCellSeed` per layer; `stripUp`: how much it faces up at a row, for snow), `floorat` (the forest floor's
    curve at any x, from the ground mesh's columns as a float texture; any stage), `groundat` (that and the strip's
    texel and row at any world point; fragment stages).
  - `ribbon` — what ribbon.ts' meshes' shaders share, any stage: `ribbonTip` growth by path length with a tapered
    tip, `ribbonPos` a vertex moved in toward the line, `ribbonDist` the distance from a stretch of the line with
    round ends, `ribbonCover` the line antialiased (fwidth passed in), `ribbonMargin` its margin fading; the attribute
    block to declare in its comment; `roots` and `hyphae` use it.
  - `crown.vert` sways the tips of a piece's hanging leaves (past `CROWN_OPAQUE` of its dense band) on the one wind,
    half as far as 02 (`SWAY_*`); the body and the fringe's opaque edge never move.
  - `crown` (the pieces' shapes from `uPieces` / `uPieceShape` / `uPieceCount`, their column shade and occlusion,
    skipping pieces that can't reach a pixel; `crownBeams` the sun shafts' open sky and canopy above at `uRaySlant`: used by `shade.frag` to bake and by `crown.frag` for `pieceSd`),
    `shademap` (`shadeAt(p, layer)`), `leaves` (leaf fill), `season` (per-kind season palettes, `seasonColorOf`: the crowns' and the falling leaves'), then each stage's `main()`;
    `growth` the plants and mushrooms (two atlases by `aAtlas`, `textureGrad` outside the branch, lit as `LEAVES`);
    `fade` a part of a slice laid over the picture with its opacity; `wire.*` for the debug wireframe,
    `wireFar` / `wireFarFloor` the far trees' and floors' edges.
- `director.ts` — `Director`: moves the forest on (README "The forest moves on", "The director"): watches the current
  slice's `hyphae.coverage`, `growth.fruit` and age, reads the next slice at `PREFETCH` standing on the front far row
  (`forest.stand`), moves on when whole and fruited for `FULL_DWELL`, shown `STAY` and its story `done` (unless a hand has the camera), or at `moveOn()` (Space); an `edit()` is
  read on its own and takes the front row in the mist (`EDIT_MIST`, `preview`) first. While `growing` the camera
  follows the current slice's `story` (`Shown.story`, a `CameraStory`: story.ts) on two critically damped springs one
  after the other (`CAM_SPRING`: the shot eased, the camera following it: no cut, no kink at a turn), x, y and the
  zoom's logarithm (`ZOOM_SPRING`; a long pan zoomed out: the zoom aims no further in than keeps the shot within
  `PAN_REACH` of the view's shorter side, `PAN_OUT` at most, the pan held back by `PAN_HOLD` while the zoom is further
  in; the eased shot no faster than `PAN_MAX` / `ZOOM_MAX`; the world's edges its own: `bounds(z)`, `fits(x, y)` (the
  least zoom the view stays in the world at), the zoom never below `fits` where the camera is, the shot clamped to
  `bounds` at the zoom now, an axis the edge stops stopped with its springs; `Forest.aspect`), until `hand()` (the player, on a drag, wheel or pinch: the hand's until the next slice); none
  with reduced motion; `shot` names what the camera does (the debug menu). Phases `growing` → `rising`
  (`LIFT`, to `gapNear` inside `bounds`, zoom to `JOURNEY_ZOOM`, each over its own share of the rise: `RISE_LIFT`,
  `RISE_TURN`, `RISE_ZOOM`; the spring's velocity carried on (a Hermite start); `rise` seconds, longer than the tempo's
  to keep the corners under `RISE_MAX`) → `flying` (the forest's view 1 / (1 − z), fading over `Tempo.pass`; the far
  woods `forward` z; the year `passYear` on by `JOURNEY_SEASON` with the rows flown; an edit's journey `travel`s the climate to its text's start instead (render.ts `trip`, climate.ts `travelClimate`); at `HANDOVER` the next slice is current, `forward` z − 1, its forest fading in over `handFade`,
  on into the landing) → `landing` (down to `homeY`; the arrived row misted (`rowGo`) once the forest is wholly in
  and `settle`d, the new back row out of the mist; `grows` from then). Every duration of a journey is in its `Tempo`
  (`JOURNEY`, an edit's quicker `EDIT_JOURNEY`), picked once when it departs. `travelling`
  while not growing: the player ignores input then. Pure: `Forest` (the renderer) and `Load` (the player) are
  interfaces, `test/director.test.ts` drives it with fakes.
- `story.ts` — `Story`: the camera's story through one slice (user, 2 Dec, INTEGRATION.md A11), pure, from
  `sightsOf(g)` (the net, the mushrooms, the plants, the floor): `at(age)` → `Shot` (name, x, y, zoom, `lift` of the
  view's height over y), asked frame by frame. `follow` (`FOLLOW` s: from the net's first point, the newest threads
  within `FOLLOW_R` of where it looks, `FOLLOW_ZOOM`) → `net` (the grown net's middle, `NET_ZOOM`, `NET_DEEPEN`
  deeper; `NET_LEAST` s at least, `NET_HOLD` without a bloom) → `bloom` (a mushroom coming up from `BLOOM_FROM` to
  `BLOOM_TILL`, nearest the net's middle, else the latest after the follow shot; `BLOOM_LEAD` before it, through its
  `GROW`) → its `finale` of `FINALES` (picked by `Sights.pick`, world.ts `FINALE` on its own stream; one the forest has
  nothing for left out; `new Story(sights, finale)` forces one, for tests): `tour` (mushrooms up by then and the
  floor's plants, nearest next, `TOUR_APART` apart and `TOUR_EDGE` off the world's sides, back and forth from the
  bloom's, `TOUR_HOLD` each), `trees` (`TREES_ZOOM`, tree to tree), `treasure` (the `TREASURE_STOPS` biggest of at
  least `TREASURE_MIN` reach, only with `TREASURE_LEAST` of them, zoom `TREASURE_FIT` / reach within `TREASURE_ZOOM`, pushing in), `web` (`WEB_ZOOM` over
  the whole net's middle, drifting); stops back and forth by `backAndForth`, kept apart by `spaced`. `done(age)`: its
  `FINALE_LEAST` shown; the director's `CameraStory.done` holds the journey for it (not once a hand has the camera).
  `slice.ts` makes one per slice (`story`). `test/story.test.ts` (four forests).
- `ease.ts` — the one easing the mode's animations share: `smooth(k)`, `smoothstep(a, b, x)`, `ramp(t, start, dur)`
  (eased, clamped). The director's journey, a mushroom's frames (`lifeAt`) and a tree's season use it; a new
  animation does too, with its timings named, not inline.
- `player.ts` — drag pans, the wheel and pinch zoom (a sideways scroll pans), a run opens at `JOURNEY_ZOOM` (not while the director travels; one that moves the camera
  hands it over: `director.hand()`); starts the first slice
  once its trunks are here, then steps the director each frame and loads slices for it (`readGround` with the
  climate going on and the `stand`, `fetchTrunks`); in dev builds the debug menu (`debug.ts`, loaded by a dynamic import there only).

## Sound (`sound/`; README "Sound")

- `sound/composer.ts` — `Composer(seed, season, night, key?)`: `next()` → `Bar` (beats, bpm, stretch, notes in beats
  with hand and velocity, pedal events, `tones`: the chord's root, third, fifth, seventh, ninth), `peek()` (the next
  bar, worked out ahead). `MOODS` per `Style` (a season, or `christmas`: scale, progressions of `Chord`s — a degree,
  or one with steps altered while it sounds —, left-hand families, bpm, register, loudness, `energy`, `climb`;
  Christmas's `meters`, `bells`, `carols`), `NIGHT` over any season; a new season or night is taken at the next
  phrase (8 bars). `CAROLS`: public-domain carols as sung (meter, per bar its chord and tune in scale steps), a song's
  A quoting one; the seasons draw no random numbers for what only Christmas uses, so their music stays as it was.
  `bridge(old, next, sec, handover)` → `Bridge` (its `TimedNote`s, the chords it goes through, named): a journey's notes from the `Handover` (the old piece's beat, the
  chord it stopped on): a pivot (`pivot`: an old-key triad, not the one sounding, in both keys if it can, leading to
  the dominant) into the dominant sus4 add9 of the new piece's first chord (`next.peek()`), voices led (`led`). Pure,
  total.
- `sound/music.ts` — `loadPiano(onProgress)` (fetched and decoded once, on an OfflineAudioContext at 22.05 kHz, no
  context needed; `PIANO_BYTES` from piano.json for the loading bar), `Music`: a piece per seed (`play`: the same seed
  takes season and night, a new one ends the old (`end`: its scheduled notes cancelled, the sounding ones ring out)
  and bridges when the journey leaves time, handing over on the old piece's bar line or next beat: `handover`), `tick()` schedules bars `AHEAD` of the audio clock (the pedal before the
  notes), `swell(heard, out)` the notes as light per band, `accent(from, to)` the strongest chord struck between (its
  summed velocity over the chords' running mean: the treasure's glints), `answer(t)` a mushroom's chord rolled up high, `tempo`,
  `info()` (the sound lab's read-out: the bars scheduled, the last bridges as `BridgeLog`s; `ForestSound.musicInfo()`).
- `sound/mood.ts` — `moodOf(Listening)` → `SoundMood`: the season (`seasonOfYear`), the `style` (Christmas while a
  Christmas text's year is in winter: `Listening.christmas`, which the player reads from the text), night, the music's level (per
  shot, per phase, rain and storm, leaning in to a mushroom), the wind per side of the view (`windAt` at its edges),
  the rain, the crickets, `muffle` (the camera under the floor: y points up), `hush` (snow). Pure.
- `sound/sound.ts` — `ForestSound`: the chain (a bus registered with the engine; above-ground sound crossfaded
  between open and through the earth; snow's lowpass over everything), `start` / `frame(l, src, slice, landsIn)` /
  `stop`, `light(PianoLight)` (layer.ts: what the hyphae read, and `accent`, a chord struck since the last frame), `beadRate()`. The player owns it (`listen()`: also
  the growth's push per note and the beads' pace).
- `sound/wind.ts` — `WindVoice` (roar, rustle per side, whistles, creaks), `windTextures()` (made once, while the
  user types: mode.ts), `rustle` / `addTick` (textures of short resonant ticks, pure), `TICKS`, `rng`, `RATE`.
- `sound/rain.ts` — `RainVoice` (banded hiss on random walks, patter sparse/dense/far with clusters, thuds, drips,
  a lowpass ceiling and early reflections), `rainTextures()`, `patter`, `DROPS`, `RainNow`.
- `sound/crickets.ts` — `CricketVoice` (a field of `FIELD` crickets, each a loop of its own `song`, singing in bouts,
  slower and lower as `warm` falls, hushed by wind, an open-air room), `cricketTextures()`, `song` / `songOf` (pure),
  `CricketsNow` (mood.ts: `fliesOut`, the fireflies' nights, and the year's warmth).
- `sound/piano/` — the packed samples (`scripts/sound/pack.ts`), `piano.json`, `CREDITS.md` (CC-BY: keep it).
- Shared: `src/engine/sampler.ts` (`Sampler`: velocity layers, pitch by rate, the pedal as a timeline, `cancel`,
  `hush`), `src/engine/room.ts` (`roomImpulse`).
- `test/sound.test.ts`; the lab: `scripts/sound/` (its README). Nothing here is heard in tests: listen in the lab,
  measure levels offline (an OfflineAudioContext in headless Chromium) and ask the user.

## Perf harness (`bun scripts/perf.ts`)

- `debug.ts` (+ `debug.css.ts`) — `DebugMenu`, dev builds only: a corner button opening a popover (the browser's own:
  `popoverTargetElement`, no open/close code) with a weather select (`WEATHERS`: the simulation's `SPELLS`, a fall as
  rain or snow, pinning every weather slider but `dir`; the text's takes those pins away; `own` once a slider is moved
  by hand), the climate's sliders (live until moved, then pinned into
  `ForestRenderer.debug.climate`, a `ClimateChange` the frame applies over the text's with `climateWith`; `snapClimate()`
  for at once), the clock (`debug.rates`: null the forest's own `CLIMATE_RATES`; each part stopped, or the seasons on
  `CLOCK.season` too), the wind's scale (`debug.wind`), each layer kind and the canopy on or off
  (`debug.hidden`, which the slices skip by kind id), the wireframe and its legend, a journey, the live values read
  out. A new knob: one entry in its section; the renderer applies it in `frame()`.
- Headless Chromium on the real GPU (ANGLE Metal), a Vite server with COOP/COEP (5 µs timers), opens
  `scripts/perf/index.html`, calls `window.bench()` (`scripts/perf/bench.ts`: the real `ForestRenderer`, budget
  pinned to one rung, camera `VIEWS` home/wide/close/canopy/crowns/soil, one `GROWN` step of 30 simulated seconds
  first so the roots and the mycelium are drawn whole), writes `scripts/perf/out/<label>/`
  (gitignored: report.md, result.json, scene + overdraw pictures, `--trace` a Chrome trace).
- `scripts/perf/gltrace.ts` (`traced()`, `GLTrace`) patches the WebGL2 context the renderer gets: draws grouped by
  program (its name in `PROGRAMS` of `shaders/index.ts`, snake_case: `crown_fringe`; found by the fragment stage's
  source from `sources()`; buried by `PASS`; an instanced draw counts every instance's vertices), `skip`/`only` per group or `group#n`, uniform `overrides` (the `--set`
  variants), timer queries, and `counting` (each program's vertex shader with a counting fragment shader, additive:
  overdraw).
- On Apple GPUs timer queries split the render pass (their sum is many times the frame): trust ablate (`skip`) there.
- A new layer needs no harness change unless it adds a program that should split into several groups (then extend
  `group` in bench.ts).
- Workflow: `--label before`, change, `--compare before`; `--per-draw` for which draw costs, `--heatmaps` per group.
  The scene pictures are byte-identical between runs of the same code: `cmp` them to prove a refactor changes no
  pixel.
