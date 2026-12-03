# MYCELIUM_ — integrating the 20 feature branches

Analysis of every `mycelium/*` branch against `main` (5a1e4f0): what each adds, where they collide, what the code base
lacks to let them build on each other, and a plan for a shared foundation. Facts come from the branch diffs and the
soil scout's report; inferences are marked *(inference)*.

## 1. What the branches are, structurally

Every branch follows the same recipe, independently:

1. a pure reader `readX(r, …)` in a new `x.ts`, called at the end of `readGround`, its result appended to `Ground` and
   swapped at k ≥ 0.5 in `mixGround`;
2. a few new programs in `shaders/index.ts` `PROGRAMS`;
3. a private build step, a private `drawX()` and private per-frame state (a clock, an eased value) in `ForestRenderer`;
4. its own entry in a local copy of the `SLOT` table, or `this.slots - 1/2`;
5. sometimes edits to shared shaders (`ground.frag`, `tree.frag`, `ridge.frag`, `crown.frag`, `soil.glsl`, `sky.frag`).

| branch | reader (input) | Ground field | programs | slot | shared shaders edited | per-frame CPU |
| --- | --- | --- | --- | --- | --- | --- |
| 01 hyphae | `readHyphae(r, trees, buried)` | `hyphae` | hyphae, mushroom | none (inherits ground) / slots-1 | – | – |
| 02 falling leaves | `Fall` (renderer) | – | fall | `fallBack:3`, slots-1 | crown.vert, leaves.glsl (+wind.glsl, season.glsl) | particle sim |
| 03 god rays | inline in readGround | `sun` (slant, bright, warmth) | rays | ground | – | – |
| 04 roots | `readRoots(trees, buried)` in render | – | roots | `roots:3` | – | – |
| 05 far woods | – | – | – (in sky) | – | sky.frag | – |
| 06 snails | `readSnails(r, trees)` | `snails` | snail, trail | tree step / slots-1 | – | path + trail rebuild |
| 07 groundwater (on 04) | inline | `pools`; filters `buried` | – (in ground) | `roots:3` | ground.frag, soil.glsl (`soil()`→`soilGrad()`), roots.frag | – |
| 08 mycorrhiza (04+01) | `readRoots`, `readHyphae(…, roots, …)` | `roots`, `hyphae` | roots, hyphae, mushroom | `roots:3, hyphae:4` | – | – |
| 09 far woods v2 (on 05) | – | – | far, wireFar | `far:1` (shifts ridge, ground) | sky.frag, new sky.glsl | air by season |
| 10 moles | `readMole(r, buried, trees)` | `mole` | tunnel, molehill, mole | `mole:3` | – | buffer every frame |
| 11 night (on 08) | `readNight(src)` | `roots`, `hyphae`, `night` | +firefly, wireFly | `roots:3, hyphae:4` | buried, crown, ground, ridge, tree, hyphae, mushroom, roots, groundat.glsl | eased night |
| 12 rain | `readRain(src)` | `rain` (amount, slant) | rainFar, rain | ground | crown, ground, ridge, tree (+wet.glsl) | rain/wet/soak easing |
| 13 beetles | `readCritters(r, trees)` | `critters` | critter | tree step / slots-1 | – | IK rig per critter |
| 14 dew web | `readWebs(r, trees)` | `webs` | web, webSheet | `webs:3` | – | – |
| 15 undergrowth | `readUndergrowth(r, trees, season, shows)` | `undergrowth` | growth | `growth:2` (before ground!) | – | mesh every frame |
| 16 deadwood | `readDeadwood(r, trees)` | `deadwood` | deadwood | slots-2 | – | – |
| 17 snow | `readSnow(src, crown, trees)` **mutates `crown.season`** | `snow` (amount, wind) | snowpack, snowHill, flakesFar, flakes | ground | tree.frag | snow/pack easing |
| 18 earthworms | `readWorms(r, bands, buried, trees)` | `worms` | burrow, cast, worm | slots-1 | – | ~2.5k verts per frame |
| 19 sunflecks | `readSun(src, season)` | `sun` (bright, size, share) | – | – | ground, ridge, tree (+fleck.glsl) | leaf clock |
| 20 ground fog | `readFog(src)` | `fog` | fog, wireFog | `fog:2` (shifts ground) | – | drift |

`render.ts` on main is 1379 lines. The branches add 11–353 lines each to it; merged naively that is about
**+3,000 lines in one class**, ~25 private draw methods, ~30 state fields, and a `frame()` that interleaves all of them
by hand. `ground.ts` would grow from 146 lines to ~450, most of it unrelated text parsing.

## 2. Hard conflicts found

### Identity collisions (would silently break when merged)

- **RNG salts reused.** Each reader seeds `mulberry32(hash(src) ^ SALT)`. Same salt ⇒ identical random sequence ⇒
  correlated features:
  - `0xc2b2ae35`: 06 snails, 10 moles, 14 webs, 16 deadwood, 19 sunflecks (five features drawing the same numbers);
  - `0x165667b1`: 03 god rays, 15 undergrowth, 18 earthworms.
  - 07's pools draw from **the main stream** after the ridge, so anything appended to the main stream later changes
    the pools, and vice versa.
- **`Ground.sun`** means two different things: 03 `[slant, brightness, warmth]`, 19 `[brightness, size, share]`.
- **`SLOT` table**: 04/07 `roots:3`, 10 `mole:3`, 14 `webs:3`, 02 `fallBack:3`, 08/11 `roots:3, hyphae:4`, 09 `far:1`
  (moves ridge and ground), 15 `growth:2` (moves ground), 20 `fog:2` (moves ground). Plus `this.slots` grows by +2
  (02, 16) or +3 (20) in separate branches.
- **Shader function removed**: 07 replaces `soil()` with `soilGrad()`; 10 `tunnel.frag`/`molehill.frag` and 18
  `burrow.frag` call `soil()`.
- **Uniform names with different meanings**: `uGrow` (path units in roots, seconds in hyphae/mushroom), `uDark`
  (buried.frag and roots.frag each declare one; 11 hit this and renamed its own to `uSoilDark`), `uTime` (each
  program gets a different clock: world time, snail time, worm time, mole time), `uLight` (passed per program as
  `AIR.light` by 05/14/20, as season air by 09, as night air by 11, overcast by 12, snowy by 17), `uDim/uEarth/uPass`
  (roots and buried).
- **`common.uTint` / `uSkyHigh` / `uSkyLow` written by five owners**: 09 (season air), 11 (night), 12 (overcast), 17
  (snowy), 20 (fog paler). Each overwrites the others; the last writer in `frame()` wins.
- **`groundat.glsl`**: 11 rewrites it (–18 lines, new `floorat.glsl`), while `tree.frag` (and 19's fleck use) depend on
  it.

### Semantic conflicts

- **Season is mutated by weather**: 17 sets `crown.season` to winter when a text snows — after `readCrown`, so
  anything that read the season earlier (15's undergrowth browning, 19's leaf share) disagrees with what is drawn.
- **Two mushroom systems**: 01/08 procedural glowing mycena from the hyphae (`Fruit`), 15 painted troops from the
  library (`Shroom`, growth frames). Neither knows the other; they can stand on top of each other.
- **Two far-woods**: 05 (procedural) and 09 (built on 05, replaces `farwood.glsl` with trunk cut-outs). 05 is
  superseded.
- **Five wind models**: 02 `fall.ts`/`wind.glsl` (gusts rolling at `GUST_SPEED`), 15 `wind(x, t, phase)` (own swell),
  19 its own `wind`/`gust` from `this.time` for `leafClock`, 12 rain `slant`, 17 snow `wind`, 20 `fog.wind`. A gust
  that shakes leaves loose in 02 doesn't bend 15's ferns or speed 19's flecks.
- **Several suns**: 03 rays lean by `uRaySlant` (0.2–0.52) from its own stream; the baked shade map assumes a
  steeper light; 19 flecks follow the shade map's direction; 14's web glints assume light from the upper left;
  09/11 sky glow from the upper left. 03 and 19 each note the misalignment.
- **Air colour by five owners** (see above): 09 by season, 11 by night, 12 by rain, 17 by snow, 20 by fog. They need
  to compose (snowy night, rainy autumn dusk), not overwrite.
- **Wetness twice**: 07 `water.glsl` (private wet halo, seep, water table under ground), 12 `wet.glsl` (surface wetting
  + soil soak band from above). Nothing else can ask "how wet is it here".

### Text words (each branch has its own regex, case handling differs)

| word / emoji | claimed by | conflict |
| --- | --- | --- |
| night, nacht, moon, mond, dark, dunkel, star, owl, 🌙 ⭐ 🦉 | 11 night | 19 also dims the sun on night/nacht/🌙; 03's rays still shine at night |
| dusk, evening, twilight, abend, dämmer, 🌆 | 11 dusk | 03's warmth is random, not dusk |
| morning | 20 thick fog | not a time of day anywhere |
| fog, nebel, mist, 🌫 | 20 fog | 19 cloudy (sun off) — consistent, but by two lists |
| clear, klar, sunny, ☀ | 20 removes fog, 19 sunny | consistent by accident |
| rain, regen, storm, wet, drip, 💧 … | 12 rain | 19 cloudy on rain/regen/🌧 only |
| winter, cold, kalt, white, weiß, ice, frost, christmas, 🎄 | 17 snow (and forces season to winter) | season is otherwise random per text, never by word; "white birch" snows |
| summer, sommer, noon, mittag | 19 sunny | season stays random: "summer" can give an autumn forest |
| hell (DE bright) | 19 sunny | matches "hello", "shell" |
| sun, sonn | 19 sunny | matches "sunday", "Sonntag" |

`/i` flag (12, 17) vs `toLowerCase()` (11, 19); word boundaries only in 11. "winter storm" makes rain **and** snow;
nothing resolves the two.

## 3. Collisions in space (nothing checks these today)

### Soil

Every soil feature is stored floor-relative `(x, depth below floor)`, which is good and should stay. But:

- **Only stones are obstacles.** Buried things are generated first and know nothing; every later reader avoids
  them in its own way (five avoidance rules: roots slide `reach+rad+4`, hyphae turn `reach*0.72+4`, moles push down
  `reach+32`, worms turn 0.5 rad `reach+rad+4`, pools filter `reach+25`).
- **Pools** exist in TS only as an ellipse for filtering stones; the actual hollow (`poolCeil`, `poolBottom` with fbm)
  is GLSL-only. Roots draw across the air pocket; worms' deep burrow 0 (x ∈ ±380, down to ~540) overlaps pool 0
  (x ∈ ±320, air pocket from ~375) *(inference from the ranges)*; tunnels and burrows painted over a pool hide the
  water.
- **Tunnels and burrows are overlays** re-sampling plain soil; they don't cut `ground.frag`, don't sever roots,
  hyphae or each other.
- **Horizons**: TS uses the straight `bands`, GLSL bends them by up to ~±300 units; worms are the only reader using
  `bands`, so a "stony horizon" worm in TS can be drawn in humus.
- **Moss ceiling**: six different constants (roots 48/90, hyphae 75, worms 70, mole ≥96, buried 150) and four GLSL
  fade curves; only worms read `mossAt`.
- **Clearance from trunks**: moles 260, worms 170, mushrooms 130, undergrowth 45·scale, deadwood a share of the
  picture's width.

### Floor surface

- Claimants of floor x-intervals: trunk feet, deadwood (clears trunks and each other), undergrowth plants (clear
  trunks) and troops (90 apart), mycena fruits (130 from trunks), molehills (clear trunks), worm cast heaps (clear
  trunks), sheet webs (tree gaps), snail and critter paths. **None of them check each other**: a molehill can grow
  through a log, a fern, a mushroom troop and a sheet web at once.
- **Molehills and cast heaps don't change `heightAt`**; they are painted over the moss. So snails and beetles walk
  through them, fallen leaves (02) and snow (17) lie under them, fog doesn't pool around them.
- **Walkable surfaces**: snails and critters get `Floor { height(x), trees }` and walk the floor curve plus trunk
  bark. They cross logs, stumps, molehills and plants as if absent; 13 notes ants cross a trunk's foot picture.
- **Depth order on the floor**: every surface feature picks its own slot: snails/critters at a tree step or slots-1,
  deadwood slots-2, undergrowth before the ground, webs at 3, fall back/front, fog three veils. There is no "in front
  of/behind trunk N" concept usable by everyone except `forestOrder`'s steps.

### Air

- Rain (12) and snow (17) are both full-screen, drawn behind the canopy; rays (03) too. All three note that nothing
  falls/shines in front of the lowest leaves. Fog (20) has its own three veils. They'd stack four screen passes with
  no shared notion of "what's in the air here".

## 4. What's missing (the foundation)

1. **A staged world model with queries**, instead of `Ground` as a flat bag filled in one function. Readers need to
   see what earlier readers placed, through a typed API, not by being handed `trees` and `buried` arrays.
2. **Spatial registries** — soil space and floor surface — with claim / free / distance / steer queries, one avoidance
   rule, and a matching GLSL side (a baked soil map) so drawing agrees with generation.
3. **One environment (climate) state**: time of day, sun, sky/air, season, wind field, precipitation, wetness, snow
   cover, fog — read from the text in one place, eased in one place, exposed to every shader as one uniform set and to
   TS as one object. Features *react* to it; they don't own it.
4. **One lexicon** for text words: one tokenizer (lower-case, Unicode word starts), one table of word → effect, with
   priorities and conflict resolution ("winter storm" → snow, not rain).
5. **Named RNG streams**: `stream('moles')` derives its salt from the name, so streams never collide and adding a
   feature never shifts another's numbers.
6. **A feature/layer interface for the renderer**: build, frame, draw at a declared place in painter's order, wire
   legend, assets, disposal — so `render.ts` stops being the place every feature edits.
7. **Named draw anchors instead of slot numbers**, with each feature declaring where it goes relative to anchors
   ("after ground, before roots", "per tree step, behind its trunk", "front of everything but canopy").
8. **One clock**: world time, forest birth time (growth clocks start there), per-feature phase offsets, reduced motion
   applied once.
9. **Shared GLSL pieces**: `env.glsl` (the climate uniforms + `lit(rgb, normal, world)`), `soil()` kept as the sampling
   entry, `underground(rgb, depth)` (the one darkening), `submerged()`, `wetAt()`, `voidAt()`, `floorDepth()`,
   `tube.glsl` (tunnel/burrow interior), `wind.glsl` (one gust field).
10. **Shared TS geometry**: one floor-relative polyline → ribbon builder (four copies today), one `Floor`/`Surface`
    walk API with normals and slope.
11. **Runtime interaction**, the dynamic part static claims don't cover: the mole's tunnel grows over time, worms flee
    it, snails graze mushrooms, rain brings worms up, a gust drops leaves that land on snow. Needs a small per-frame
    world state that features can read (not a general event bus).
12. **Invariant tests** across features: no burrow through a pool, no tunnel through an air pocket, no mushroom on a
    molehill, no plant inside a log, walkers never inside an obstacle, every stream distinct, `readGround` CPU budget.
13. **Budget**: `readGround` is already ~35 ms with roots + hyphae (08 raised a fuzz-test timeout to 30 s); five
    features rebuild meshes on the CPU every frame. Needs a budget per stage and lazy/visible-only work.

## 5. Proposed foundation

### 5.1 Generation: a staged world

```mermaid
flowchart LR
  T[text] --> L[lexicon: words → effects]
  T --> R[streams: named rng]
  L --> C[climate: season, time of day, weather, sun, wind, fog]
  R --> TR[terrain: floor, moss, horizons, hill]
  TR --> SO[soil: pools → buried → roots → tunnels → burrows → hyphae]
  TR --> FL[flora: trees → crown → deadwood → undergrowth]
  C --> FL
  SO --> SU[surface: trunk feet, logs, plants, mushrooms, molehills, casts, webs]
  FL --> SU
  SU --> FA[fauna: snails, beetles, ants, worms' heads, the mole]
  C --> FA
```

```ts
// world.ts — pure, DOM-free. One context threaded through the stages in a fixed order.
interface World {
  readonly src: string;
  readonly words: Words;               // lexicon.ts: the text's effects, resolved once
  stream(name: string): () => number;  // salt = hash(name): no collisions, order independent
  readonly terrain: Terrain;           // heightAt, slopeAt, mossDepth(x), ridgeAt, bands, horizonAt(x, depth)
  readonly climate: Climate;           // the targets the renderer eases toward (5.3)
  readonly soil: SoilSpace;            // 5.2
  readonly surface: Surface;           // 5.2
  readonly parts: Map<string, unknown>; // each feature's own data, by feature id
}

interface Feature<D> {
  id: string;
  stage: 'climate' | 'terrain' | 'soil' | 'flora' | 'surface' | 'fauna';
  after?: string[];                    // e.g. hyphae after roots, tunnels after roots
  read(w: World): D;                   // claims space in w.soil / w.surface while it builds
}
```

`readGround(src)` becomes `readWorld(src, FEATURES)`; `Ground` stays as the terrain part. `mixGround` keeps easing the
terrain only; everything else is rebuilt per text (CLAUDE.md: a new text needn't transition, the forest will be
recreated per text).

### 5.2 Space: soil and surface registries

```ts
type SoilKind = 'stone' | 'treasure' | 'pool' | 'air' | 'root' | 'tunnel' | 'burrow' | 'hypha';
type Shape = { disc: [x: number, d: number, r: number] } | { capsules: Float32Array /* x,d,r per point */ } | { pool: PoolHollow };

interface SoilSpace {
  claim(kind: SoilKind, owner: string, shape: Shape): number;          // id
  dist(x: number, d: number, kinds?: SoilKind[]): Hit;                  // nearest claim, its normal, its kind/owner
  free(x: number, d: number, r: number, kinds?: SoilKind[]): boolean;
  steer(x: number, d: number, heading: number, r: number, kinds?: SoilKind[]): number; // the one avoidance rule
  wetAt(x: number, d: number): number;                                  // pools' halo/table (+ rain soak, from climate)
  horizonAt(x: number, d: number): 0 | 1 | 2 | 3;                       // TS twin of soil.glsl's bent horizons
  cut(kind: SoilKind, by: number): void;                                // a later tunnel severs strands/burrows it crosses
}

interface Surface {
  claim(owner: string, x0: number, x1: number, opts: { height?: (x: number) => number; walk?: boolean; front?: boolean }): number;
  free(x0: number, x1: number, kinds?: string[]): boolean;
  topAt(x: number): number;            // floor + whatever lies on it (log, molehill, cast heap, snow pack)
  walks(): WalkPath[];                 // floor segments, bark, log tops, joined: what critters and snails walk on
  depthOf(x: number, owner: string): Anchor; // which tree step it stands in front of / behind
}
```

- Hash grid (cell 16) over (x, depth); capsules for polylines; pool hollows with a TS port of `poolCeil`/`poolBottom`
  (same fbm, same seed) so TS and GLSL agree.
- **GLSL twin**: a soil map baked per forest like the shade map, ~4 units per texel over depth 0–1200 (≈ 940×300):
  R void (tunnels, burrows, pool air), G wetness, B disturbed earth (treasure halo, pressed rims). `ground.frag`
  reads it, so a tunnel is a real hole in the soil and the water stays visible; overlays keep their own ribbons for
  detail.

### 5.3 Climate: one state, eased, one uniform set

```ts
interface Climate {          // targets from the text (lexicon + streams); the renderer eases `now` toward them
  season: number;            // 0 summer … 3 winter; weather may push it, in one place (snow → winter)
  dayTime: number;           // 0 noon … 1 dusk … 2 night; 'morning' gets a value too
  sun: { dir: [number, number]; strength: number; warmth: number; flecks: { size: number; share: number } };
  wind: { breeze: number; gust: number; dir: number };   // one gust field, rolling at GUST_SPEED (02's model)
  precip: { kind: 'none' | 'rain' | 'snow'; amount: number };
  fog: { amount: number; height: number };
}
interface ClimateNow extends Climate { wet: number; soak: number; snowPack: number; windTime: number; }
```

```glsl
// env.glsl — every lit shader includes it; render.ts fills it once per frame into `common`
uniform vec3 uSkyHigh, uSkyLow, uLight, uTint;  // composed: season air → time of day → weather → fog
uniform vec3 uSunDir; uniform float uSunStrength;
uniform float uNight, uWet, uSnow, uFog, uWindTime;
vec3 lit(vec3 albedo, vec3 n, vec2 world);       // key light, night, wet darkening + sheen, snow on up-facing, flecks
float gustAt(float x);                           // 02's gusts: crowns, plants, fall, flecks, fog drift, rain slant
```

- **Composition, not overwrite**: air = season table (09) → mixed toward dusk/night (11) → toward overcast (12) or
  snowy (17) by precipitation → paler by fog (20). One function, one owner.
- **One sun**: the shade map bake, rays (03), flecks (19), web glints (14), sky glow (09) all take `uSunDir`; the
  night sets strength to the moon's.
- **Wetness** = max(rain wetting, pool halo) with soak depth from rain; snow covers what faces up; both from `lit()`.

### 5.4 Renderer: layers and anchors

```ts
interface Layer {
  id: string;
  programs: Record<string, ProgramDef>;          // merged into PROGRAMS
  assets?: AssetRef[];                           // fetched with the mode, or lazily when present
  place: Placement[];                            // where its draws go, see anchors
  wire?: { colour: RGBA; label: string };
  build(gl: WebGL2RenderingContext, w: World): void;   // on a new forest
  frame(t: Clock, env: ClimateNow, w: WorldNow): void; // CPU simulation
  draw(at: Anchor, ctx: DrawCtx): void;           // called at each of its placements
  dispose(): void;
}
type Anchor = 'sky' | 'far' | 'ridge' | 'soil.back' | 'ground' | 'soil.voids' | 'soil.roots' | 'soil.fungi'
  | 'soil.front' | 'floor.back' | { tree: number; side: 'behind' | 'front' } | 'floor.front' | 'air.front' | 'post';
```

- `render.ts` keeps: canopy (it writes depth first), the shade map, the frame loop, the anchor sequence, wire, budget.
  Everything else becomes a layer file (`layers/roots.ts`, …). Slots are assigned from the anchor sequence, so no two
  features fight over a number.
- **Clock**: `{ time, dt, forestAge, gentle }`; layers never read `matchMedia` or keep their own `+= dt` clocks
  unless they simulate.
- **WorldNow**: the per-frame dynamic facts others read: `moleAt`, `dugUpTo`, worm heads, which mushrooms stand,
  `topAt(x)` including the growing molehill and the snow pack.

## 6. Interactions to support

| A | B | rule | where |
| --- | --- | --- | --- |
| pools | stones/treasure | none inside a hollow (claim instead of 07's post-filter) | soil claims |
| pools | roots | roots may enter water (tint via `submerged`, already in 07) but not the air pocket; hydrotropism: steer toward | `steer` with kinds |
| pools | tunnels, burrows | avoid hollow + air; water stays visible (soil map void ≠ pool) | soil claims + map |
| roots | tunnels | tunnel steers under thick roots (radius > tunnel/3), may cut fine ones (`cut`) | soil |
| roots | hyphae | sheath tips, link trees (08) | soil (exists in 08) |
| tunnels | hyphae, burrows | later tunnel severs strands/burrows it crosses; worms flee a dug section (`WorldNow.dugUpTo`) | `cut` + runtime |
| worms | rain | rain soak brings shallow worms up, cast heaps appear | climate → fauna |
| hyphae fruits | surface | one mushroom system: fruits from hyphae claim floor; 15's troops become the library look of the same claims | surface |
| molehill, cast heap | surface | claim and raise `topAt`; plants/mushrooms/webs avoid; walkers climb over; snow/leaves lie on top | surface |
| deadwood | walkers | log tops and stumps join the walk graph; snails climb logs | surface `walks()` |
| deadwood | undergrowth | plants avoid logs, ferns allowed at a log's ends | surface `free` |
| webs | gaps | sheet webs need free floor; orb anchors on bark and plants | surface |
| falling leaves | surface, snow, water | land on `topAt` (log, molehill, snow) | surface |
| snails | mushrooms | graze: slow down at a fruit, it shrinks | runtime |
| night | glow | fireflies, foxfire glow lights soil (11) | climate |
| sun/night | rays, flecks, glints | all from `uSunDir/uSunStrength`; none at night | climate |
| rain/snow | surfaces | `lit()` wet/snow; precipitation one at a time | climate |
| wind | crowns, fall, plants, flecks, fog, rain/snow slant | one `gustAt(x)` | env.glsl + TS twin |
| fog | floor relief | pools in hollows already; also around molehills/logs via `topAt` | surface |

## 7. Branch verdicts

| branch | verdict |
| --- | --- |
| 05 far woods | **drop** (superseded by 09) |
| 09 far woods v2 | port: its season air table becomes the climate's base air |
| 11 night | port **without** the 08 part (it's based on 08); its `light.glsl` becomes `env.glsl` |
| 03 rays, 19 flecks | port onto one sun; drop 03's random warmth in favour of time of day |
| 12 rain, 17 snow, 20 fog | port onto climate; `lit()` replaces their four shared-shader edits |
| 02 falling leaves | port; its wind becomes the one wind |
| 07 groundwater | rework: pools as soil claims with a TS hollow; keep `soil()` as the entry point |
| 04 roots → 08 mycorrhiza | merge 08 (it contains 04 + 01 + the NaN fix); port roots/hyphae onto soil claims |
| 01 hyphae | contained in 08 |
| 10 moles, 18 worms | port onto soil claims + soil map voids; share `tube.glsl` |
| 16 deadwood, 15 undergrowth | port onto surface claims; unify 15's troops with 08's fruits |
| 14 webs | port onto surface + sun |
| 06 snails, 13 critters | port onto `Surface.walks()`; one walker core (13's IK) for both |

Budget rules for every item: `readWorld` ≤ 20 ms for the demos (measured in the test), per-frame CPU per layer
≤ 0.3 ms, no frame-time regression in `bun scripts/perf.ts` beyond what the feature costs on its own.

## 8. Decisions (user, 26 Nov)

- **Words set the starting state; the climate is a simulation.** World, precipitation, day/night and season come from
  the words; afterwards day/night, weather and the seasons evolve on their own. Nothing climate-dependent is baked
  into a feature's read-time data; it is drawn from the live climate (per-tree season from `ClimateNow.season`).
- **Mushrooms: the library troops only** (15's), placed where the mycelium reaches the surface; 08's procedural
  mycena go.
- **Rain, snow and sun shafts also in front of the lowest leaves**: anchors behind and in front of the canopy.
- **Everything stays on `mycelium/integration`** until reviewed; nothing merges into `main`.
- **Architecture first, no feature ports yet**: priorities by effort and effect, then ask before building.
- Still open: soil map resolution vs analytic ribbons for tunnels and burrows.

## 9. Slices: the forest moves on

The plan: the simulation runs on the current forest until **it is full of hyphae**; then the camera zooms (in or
out) to another, newly generated slice of forest. The current layers fall away, a travel through the fog, and a new
slice comes out of it, where new mushrooms grow. A text edit goes the same way (`mixGround` easing becomes obsolete).

```mermaid
stateDiagram-v2
  [*] --> Growing: slice n (words → world, climate)
  Growing --> Leaving: hyphae coverage ≥ full (or a text edit)
  Leaving --> Fog: old slice zooms past and fades, fog thickens
  Fog --> Arriving: slice n+1 read and uploaded behind the fog
  Arriving --> Growing: fog clears, new mushrooms start growing
```

What the architecture needs for it (Phase 0 builds the API, not the transition):

- **A world is one slice**: `readWorld(src, …, slice)`; slice 0 is today's forest, slice n salts every stream with n.
  No module-level mutable state anywhere in the readers or registries: two slices exist at once.
- **The climate is the session's**, not a slice's: it keeps running across slices; a new slice takes the live state
  as input. Slice-bound accumulations (surface wetness, snow pack, soil soak) reset or carry over by a documented rule
  (`enterSlice`). A director can push the climate for a while (fog rising while travelling) through an override that
  leaves the words' goal alone.
- **The renderer holds slices**: everything built from a ground (layer instances, buffers, shade map, trunk textures
  in use, slots, the growth clock) lives in a per-slice object; the core keeps the GL context, programs, shared asset
  textures, budget, post and the live climate. A slice draws with a view transform (camera, scale about a focus
  point, offset, opacity/fog veil), so the old one can zoom past while the new one comes out of the fog.
- **Slices report progress**: layers publish named metrics each frame (`hyphae.coverage` 0 … 1, from the slice's own
  growth clock); a session-level **director** watches them and runs the transition. Coverage is a pure function of the
  hyphae data and the slice's age (each point has a birth time), so it is cheap and deterministic.
- **Assets**: the next slice's trunks are fetched while the current one is still growing (the trigger is predictable
  from the coverage curve), so the fog never waits on the network.

## 10. Items (effort × effect)

Phase 0 (the foundation: lexicon, world, space, climate, layers, slices, `env.glsl`) is done, pixels identical to
`main`. Effort: S ≤ ½ day, M about a day, L more. Effect: how much the picture or the experience gains, judged from
the demos and the feedback so far. Each item is described here once; §11 only orders them.

### Architecture (no visible feature on its own)

| # | item | effort | unblocks | state |
| --- | --- | --- | --- | --- |
| A1 | **`lit()` in `env.glsl`**: one lighting function every lit shader calls (key light; night, wet, snow in `*Weather` program twins; sun flecks hook), fed from `ClimateNow` | M | climate ports | done |
| A2 | **One wind**: `wind.ts` + `wind.glsl`, the same field on `ClimateNow.windTime` | S | 02 leaves, sway, 15 plants, 19 flecks, 20 fog, slant | done |
| A3 | **Ribbon builder** (`ribbon.ts` + `ribbon.glsl`: floor-relative polylines → mesh, growth by path length) | S | 08 roots/hyphae, 10 tunnels, 18 burrows | done |
| A4 | **Soil map**: the soil space baked to a texture (voids, wetness, disturbed earth) that `ground.frag` reads | M | 07 water, 10 tunnels, 18 burrows cutting real holes; roots/hyphae under water | |
| A5 | **Director + transition** to slice n+1 when the hyphae fill the soil; text edits the same way | M | the forest moving on; replaces `mixGround` easing | done, reworked twice after review (user: the far woods kept in sight, no fog over the forest, no swap of a background or a row that shows, no blend seam; zoom may be the director's): every far row is a forest still to come (`far.ts`: rows a step apart at depths 6 … 2, each on its slice's terrain, its trees read by the forest's own rules, denser than the old far woods); `director.ts` growing → rising (out of the soil, to the widest gap, zoom 1, input ignored) → flying (through the gap one row forward: the forest grows past and fades, the far rows come closer and clear, `uForward`; the front row arrives at depth 1 and the next slice, standing on it (`Stand`: its trees and terrain), fades in over it) → landing (down into its soil; only then its mycelium grows); edits: the edited text's own forest takes the front row in a quick mist, then the same flight; Space starts a journey in dev builds; `mixGround`, `Slice.ease`, `refloor`, the fog veil removed; timing first-pass |
| A6 | **Front air pass**: rain, snow, shafts in front of the lowest leaves, masked | M | 12, 17, 03 look complete | done, reviewed (user, 30 Nov): `DrawCtx.leaves(on)` (slice.ts `onLeaves`): the canopy is the only thing in the depth buffer, so drawing at a depth behind every slot with the test turned round (`GREATER`) keeps a draw to the leaves' pixels, in front of them, for free (every target carries depth; the fade path too); the frame turns it off after each draw. A layer's air: all of it at `air.back` (behind the trunks and every leaf), what lies in front of the trunks at a later anchor, and over the leaves at `air.front` with `leaves(true)` (or, what is near the eye, at `air.front` unmasked: in front of everything once). Checked with a probe layer (red at `air.front` masked, blue at `air.back`: red exactly on the leaves, their cut-out fringe included; nothing outside them while a forest fades in). Found: a layer's air fades with its forest on a journey (fireflies, the probe), so F7/F8's rain and snow, the session's weather, must not vanish mid-flight: draw them in every slice shown, or from the renderer |
| A7 | **Walker core** on `Surface.walks()` (13's IK legs, one gait engine for beetles, ants, snails) | M–L | 13, 06 | |
| A8 | **Per-layer assets**, fetched with the slice that needs them | S | 15, 16, 13, 06 atlases off the first download | |
| A9 | **The climate runs** (user, 2 Dec: the debug clock's speeds for now, to be tuned; the seasons by the journeys) | S | the forest changes while you watch, and through the year as it moves on | done, up for review: `CLIMATE_RATES` from `CLOCK` (a day in 5 min, a spell about every 40 s, wet/soak/pack building), the year 0 in real time; each journey moves it `JOURNEY_SEASON` (half a season, eight journeys a year) eased with the rows flown (`passYear`, reduced motion too), none on an edit's journey; the next slice read half a season on (`climateOf(now, seasons)`), so its mushrooms are the arriving season's; the debug clock starts on, each part to stop, the seasons on `CLOCK.season` as an extra; the perf harness pins `RATES`. Review media in `a9-climate/` |
| A10 | **Canopy shade re-bake steps** (user, 2 Dec, with A9's day running) | S–M | the canopy's shade jumps visibly as the sun leans (seen in the left corner) | | done, reviewed (user, 2 Dec: looks good). Found: at dusk ("dusk in woods" ~20:50, the world's left side) the sun shafts' tile, baked every 0.005 of the sun's lean, moved the wedge of sun coming in past the world's edge (cast from high up) ~25 units at once twice a second; then the floor's layer (the fog, hill, floor, plants, falling leaves), baked with the whole map every 0.01 of the shade's lean, its edges through the fog every two seconds. Options weighed with the user: bake every frame (~0.25 ms a frame), a crossfade between two bakes, a lookup shifted by the lean's change (needs each spot's casting height), bands spread over frames (tears); picked: crossfade + finer steps. `LeanPair` (slice.ts): two tiles at leans either side of the live one, blended by where it lies (`uRays`, `uFloorShade` → `floorShadeAt`), the tile the lean left baked `RAY_STEP` / `FLOOR_STEP` (0.002) past it; the trunks' and pieces' layers still at `RESHADE` (not seen to jump). Measured per frame at fixed 60 fps: the shafts' edge 0.24 units a frame (≤ 0.30; one tile alone up to 6.9), the floor's 0.09 (≤ 0.14; up to 5.1). Perf (M4, 2560×1440): calm and dusk scene pictures byte-identical (32/32); the extra texel per pixel within noise (interleaved runs +0.0–0.2 ms a frame); a tile bake ~0.25 ms, ~5 a second at dusk, fewer by day |
| A11 | **The director's camera tells the story** (user, 2 Dec: the next step for the director) | M–L | high: the forest shows itself instead of waiting to be looked around | | open. Until the camera is moved by hand, the director follows the mushrooms' growth in the forest, and the story repeats each slice: start at one of the spores (`Hyphae` `SPORES`) and follow the hyphae as they spread (each point's `birth`, the spread from the spores); zoom out to reveal more of the net, the mushrooms' net reaching and connecting with the trees (the sheaths on the roots, the links between trees), slowly panning deeper; then move up again and zoom in to watch a mushroom bloom (a rise's fruit time, `lifeAt`); stay above ground, zoom out and pan over to more mushrooms or the undergrowth; until the journey to the next slice starts (from wherever the camera is: `depart` reads it), then again. Done, up for review: `story.ts` (pure, `at(age)` → shot: follow 12 s from the net's first point along its newest threads, zoom 3 → 2; the net's middle at 0.85, panning 160 deeper; a mushroom coming up from 21 to 40 s, nearest the net's middle (else the latest after the follow), from 3 s before it through its growing; a tour above ground, mushrooms and the floor's plants 240 apart at least, 6 s each, zoom 1.4, 560 off the world's sides and back and forth (review, 2 Dec: it drifted to one end and stuck against the side, then went round the whole world)); the director follows it on two critically damped springs in a row (`CAM_SPRING` 2: a single one kinked at a turn, user, 2 Dec), x, y, log zoom. Defaults picked (user said go for it): a hand (drag, scroll, pinch that moves) takes the camera until the next slice; reduced motion keeps it still; the debug menu reads out the shot. Retimed with it (user, 2 Dec): the net's spread `PACE` 1.35 slower (first mushrooms ~13–14 s, was ~10; whole 34–48 s), `STAY` 20 → 30 s. Tests: story (four forests: order, spore start, bloom before its mushroom, in the world, deterministic), director (follows, no cut, the hand, reduced motion, a turn without a jerk). Review media in `a11-story/` |

### Feature ports

| # | feature | effort | effect | needs | state |
| --- | --- | --- | --- | --- | --- |
| F1 | **08 roots + hyphae**: one mycorrhizal net, the mode's namesake; the slice trigger reads its coverage | L | high | A3; A4 for water | done (soil features on the soil space, under `mossDepth`, claims per root and strand; layers on the ribbon builder, lit by `lit()`; `hyphae.coverage` 0 → 1 over ~15–20 s; `rises` for F2; readGround 13 ms; +0.25 ms a frame grown; 08's mycena dropped; water waits for A4). Retimed, reviewed (user, 2 Dec: a few spores dig down, join the roots, then it fruits): the net starts from 2–4 spores under the moss, each digging a slow strand to a sheathed root; every point's birth is the spread from them (`spreading()`: along strands, joins, a tree's roots, the links, `CREEP` through the soil as a last resort), and a rise fruits only once joined to the roots: first mushrooms ~8–12 s (were 4–6), the net whole in ~25–35 s (was ~20); readGround +2.5 ms (a bucket queue: a binary heap took it past 20). A rise that doesn't fruit fades out well under the moss, knot and all (user: it read as a bud that never opened) |
| F2 | **15 undergrowth + library mushrooms** where the hyphae surface (08's procedural mycena go) | M | high | F1, A2 | done, reviewed (user, 30 Nov): `undergrowth.ts` (15's clumps as `PLANTS`, flora, claiming the floor; mushrooms as `MUSHROOMS`, surface stage, troops only at `hyphae.rises` (none within `RISE_EDGE` of the world's sides, none reaching past them: user, 29 Nov), each coming up a moment after its strand reaches the moss, the season choosing how many and which kinds); `layers/growth.ts` at `floor.back` (the one wind's `swayAt`, live season browning, summer plants gone in winter, `lit()`); `growth.fruit` metric: the director moves on once the net is whole and fruited; about 0.2 ms GPU, ≤ 0.3 ms CPU a frame; readGround 18.7 ms (budget 20). Plants come in with the hand-over fade (the far rows carry none; revisit if it reads as a swap) More kinds (user, 2 Dec), up for review: the library synced from main's pack (eight new lives at the same 0.5 view units a texel; the mushroom, plant and critter atlases repacked, every frame's size and scale kept; mushroom atlas 277 → 462 KB), amethyst deceivers and chanterelles as the wood's own, six made-up kinds (corkscrew, eye, jellyfish, pagoda, skull, unicorn) at `RARE` 0.04 in troops of 1–2 (one forest in six over 160); growth frames that step back left out (`SKIP`: the inkcap's 04 flaring open then closing, user; the amethyst's 06, the corkscrew's 04, the bonnets' 01). Review media in `f2-kinds/` |
| F3 | **09 far woods v2 + season air** | S–M | high | A1 | done (a floor per far row; until F4/F7/F8/F9 fill their air, dusk, night and storm keep the season's sky; the shade map's light is fixed until F6) |
| F4 | **11 night + fireflies** (the `DAY` air, foxfire glow) | M | high | A1, F1 for the glow | done, reviewed (user, 29 Nov): `DAY[].air` filled (11's night: deep blue sky lighter high up, the soil's deep colour a dark blue-grey and `NIGHT_SOIL` 0.15 (user, 29 Nov: 11's left the soil black), neutral tint since lit() brings `MOON`; dawn, morning, late afternoon, dusk, blue hour between; noon and afternoon mix 0, so calm stays the season's to the bit); the net's glow ×1.44 by night (11's ×1.6 a tenth less: user) and spilling onto the soil (hyphae.frag's `WEATHER` twin only); `layers/fireflies.ts` at `air.front` (52 across the world, `fliesOut`: night from 0.4, late spring through summer, less in rain, none in snow); the far trunks' close term lit through `lit()` (far now in `LIT`), so a row arriving on a journey is moonlit, wet or tinted as its forest will be (user, 29 Nov: it was bright, then went dark as the slice took over). Library mushrooms take the moonlight, no glow of their own. Fireflies drop out mid-flight (they belong to a slice; the far rows have none). Perf: calm demos' pictures byte-identical (15/15); back to back calm and night within ±0.06 ms, fireflies ~0 (at most 0.1 ms). Review media in `f4-night/` |
| F5 | **16 deadwood** (logs, stumps on the surface registry; walkable) | S–M | medium–high | — | |
| F6 | **03 rays + 19 flecks** as one sun | M | high | A1, A6 | done, reviewed (user, 2 Dec): the canopy's shade leans with the sun, half as far (user: follow, softened), rebaked as it moves; sunflecks through lit() on the moss, hill, bark, plants and mushrooms (coarse only) and snow pack, per forest only their size and share (user), gold toward evening; god rays at `air.back` (not over the leaves: even bands), their gaps baked into a shade-map tile (03's loop 0.9–1.8 ms → 0.26); by night faint, cool moon flecks and shafts (user). Calmed after review (user, 2 Dec): flecks softer, fewer, half the contrast, a quarter the pace; fewer, wider near beams, dust in world units; far beams over the far rows with parallax, on through a journey; shafts a quarter fainter from dusk on, none in rain, faint in snow; no flecks in rain. +0.9 ms at home on an M4 |
| F7 | **12 rain** | M | high | A1, A2, A6 | done, reviewed (user, 30 Nov): `layers/rain.ts` + `rain.frag` (12's streaks, drips, splashes, veil, ported onto the climate's `rain`, the one wind's slant (`slantAt` at `FALL` 500, eased) and drift, `uSkyLow` for the drops' light so a rainy night stays dark): far streaks at `sky` (the background: drawn on through a journey), streaks into the moss, drips and veil at `air.back`, the nearest streaks and splashes at `air.front` unmasked (A6's mask not needed: what is near the eye lies in front of everything); the streaks sink into the moss's top third rather than stopping on the strip's top (user, 30 Nov). `Layer.journey` + `Slice.drawJourney`: while no forest is whole on a journey the renderer draws `1 - max opacity` of the rain over everything, so it never stops mid-flight (A6's finding). The overcast: `OVERCAST_AIR` cloud and rain, relative (drained toward `OVERCAST_GREY`, dimmed: the glow most), not 12's daylight grey mixed in, which would light up a rainy night or dusk; `WEATHER_AIR` keeps snow only. Wetting, soak, drops, sheen were A1's (lit()). Fireflies stay down from `RAIN_DOWN` 0.3 of rain. Perf (M4, 1.4 MP): calm demos' scene pictures byte-identical (6/6: 3 demos × home, close); rain ablates to 1.5–1.8 ms of a 6.4–7.3 ms rainy frame (the two near passes 0.55–0.63 ns/frag, the far one 0.15), about what fog costs. Review media in `f7-rain/` |
| F8 | **17 snow** (pack on `topAt`) | M–L | high | A1, A2, A6 | done, reviewed (user, 2 Dec): `layers/snow.ts` (17's flakes and pack on the climate's `snow` and `pack`): far flakes at `sky` (background, drawn on through a journey), small ones at `air.back`, big ones at `air.front`, none over the soil's cut face; `journey()` like the rain's. The pack (`snowpack.frag`, lit through `lit()` now, so moonlit by night): a ribbon over the floor at `floor.front` (17's layered cut face, moss tips through its bottom) and one over the hill's tufts at `ridge`, the hill covered whole (user, 30 Nov: the background fully snowed; 17 capped only its tops). `lit()`'s snow covers the moss at a trunk's foot whichever way it faces, so the pack goes over into the bark through snow (user, 30 Nov). The air: `OVERCAST_AIR.snow`, relative like rain's but lighting the sky (17's pale low cloud), never past white; `WEATHER_AIR` gone. The far rows carry the pack (user, 30 Nov: the slice's pack faded in see-through over a bare row): their floors' line rises by it and the whole floor is snow (a band of it over the dark floor read as wobbly stripes floating in the mist: user, 30 Nov), their trunks' feet in a drift (far.frag sets `moss`), so a row arrives snowed in and the forest takes over white on white. Wet, soak and pack now get there (`approach`: eased exponentially alone a melted pack stayed a hair over 0 and drew a white line all summer, user, 30 Nov), and the pack fades out over its last 15 %. A simulated year (user, 30 Nov: snow must fade fast enough after winter): a snowfall begun late in winter went on deep into spring, the pack full on green crowns; now the year crossing winter's edge turns what falls (`run()`), and the last flakes no longer hold the pack (`HOLD`): out of sight within 27 s of winter's end, gone in 77 s (tested over 18 years); snow falls in winter only, a text's chill bringing winter rather than snowing in summer (user, 30 Nov; the debug menu's cold slider went, it did nothing else). Not ported: 17's `readSnow` forcing winter on a snowy text (the climate's words already make it winter unless a season is named). The pack lies on the floor's curve, not yet on `topAt` (nothing raises it until F5). Perf (M4, 1.4 MP): calm demos' scene pictures byte-identical (6/6; rain's change a little: the far trunks' feet count as moss, so they wet too); snow about 1.3 ms a frame at home (flakes 0.6 over three passes, the hill's pack 0.34 once its ribbon stops under the floor's top, `BURY`: reaching all the way down it covered 82–100 % of the screen for 0.8–1.1 ms; the floor's 0.38). Review media in `f8-snow/` |
| F9 | **20 ground fog** (also the transition's medium) | S–M | medium–high; 1.4 ms | A1; feeds A5 | done, reviewed (user, 29 Nov): `layers/fog.ts` (20's three veils on the climate's `fog`: `floor.back`, the first front tree's `tree.behind`, `floor.front`; banks by the fog, on the one wind's drift and clock, lit by the shade map, `uSunStrength`, `uSunDir`, the sky's glow; nothing without fog); `fog.glsl` the banks, one look with the far rows' mist (user, 29 Nov: the handover's mist is drawn with F9's banks, no extra fog over the forest on a journey): `farMist` on coarse banks (no churn, no streaks: +0.1 ms calm), a row sinking (`uMist`) sinks into banks rising over it; `FOG_AIR` a full Air (user: light and tint too), `FOG_THICK` 0.35. Fog texts +1.2–1.5 ms a frame (the veils 1.0–1.4 ms), calm within noise |
| F10 | **02 falling leaves + crown sway** | M | medium–high | A2 | falling leaves done and reviewed (user, 2 Dec: great); crown sway reviewed after a fix (user, 2 Dec): its rock's speed rose with the gust and multiplied the wind's whole clock, so a gust coming or going swept the tips' phase by the clock's age (about 5 Hz a minute in, worse later: a vibration between the trees after a journey); now the gust weighs a slow and a quick rock (`ROCK_LULL`, `ROCK_GUST`). `fall.ts` (02's sim on the one wind: rate by season × gusts × a storm's flurry, rain drops them faster and swinging less, one in 25 near the eye, landed leaves settle over `SETTLE`, lie 20–45 s, sink away; at most 1100, the oldest lying hastened near it, none ever vanishing) and `layers/fall.ts` (`air.back` / `air.front`, lit through lit(): night, wet; recoloured by `season.glsl`, split from leaves.glsl; spawns from `placePieces`, shared with the canopy mesh). Far leaves at `far` (`fallFar`: 1.7 and 1.3 deep, faded into the sky behind by `farFog`, more in fog) and `journey()` (`fallJourney`), so leaves fall on through a journey (user, 2 Dec: no hole at the hand-over, far ones as big as the back leaves, coloured by the fog). Crown sway: tips only, half 02's (`SWAY_BREEZE` 1.25, `SWAY_GUST` 7 at calm wind), more in a storm, still with reduced motion. Decisions (user, 2 Dec): lie then sink; storm flurry; lit at night; rain drops faster; snow nothing special; near leaves rarer; sway gentler. Perf: each draw within noise (ablate) on an M4 |
| F11 | **07 groundwater** | M–L | medium | A4 | |
| F12 | **14 dew webs** | S–M | low–medium (a find) | — | |
| F13 | **13 beetles/ants + 06 snails** | L | medium (zoomed in) | A7 | |
| F14 | **10 moles** (needs a photographic mole) | M | low–medium | A3, A4 | |
| F15 | **18 earthworms** | M | low–medium | A3, A4 | |
| F16 | **Leaf fall and bare winter crowns** (user question, 26 Nov). Today winter only recolours a full, opaque canopy. Real winter: birch and maple bare, beech holds dry leaves (most on young trees and low boughs), oak some. Needs leaf density per tree as a live function of season and kind (thinning as F10's leaves fall, filling in spring), crowns that open (cut-out density in `crown.frag`, body/fringe split and shade map following it), and bare branches behind the leaves: the library has none, so new library pictures (`scripts/forest/12-library.ts`) or procedural branching | L | high in winter | F10, F3; assets or procedural branches  | first step (user, 2 Dec): no leaves fall while it snows or snow lies (fall.ts `SNOW_STOP`, near and far); the crowns themselves stay full |
| S1 | **Sound** (user, 3 Dec: calm piano and the forest's weather, like Apple Music's Piano Chill) | L | high: the forest is heard | — | done, on `main` (3 Dec, branch `mycelium/22-sound` fast-forwarded): the Salamander's three soft layers played by a seeded composer (seasons, night, A A B A songs, a bridge on journeys), its levels by the camera's story, mushrooms answered, the hyphae's beads and tips pulsing with the notes; wind and rain synthesized on the forest's own wind and weather, muffled in the soil; the sound lab (`scripts/sound/`); `test/sound.test.ts`; crickets on warm nights (with the fireflies). Later: birds, thunder (with lightning), the debug menu's Sound section |

05 far woods is dropped (superseded by 09); 01 and 08's procedural mycena fold into F1/F2.

## 11. Working state (keep this current: it is what a restart resumes from)

**Process (user, 26–27 Nov):** one item at a time, in the queue's order. The integrator builds each item itself
(no subagents) directly on `mycelium/integration` in `/Users/mutaphysis/Code/KEYMASH_-wt/integration`, a commit per
working step: history stays linear, no item branches, worktrees or merge commits. Each item ends with the checks, a
look at the real picture, review media in `KEYMASH_-mycelium-demos/<item>/` (+ a short `meta.json`, `bun build.ts`),
and **a stop for the user's review before the next item**. Nothing merges into `main`.

**Checks:** `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun test`. Items that must not change
calm pixels: `bun scripts/perf.ts --label base` before, `--label after --compare base` after, `cmp` every picture in
`scripts/perf/out/{base,after}/`. Items that change the picture: the same compare for frame cost. Browser captures
with `KEYMASH_-mycelium-demos/capture.ts` (copied to `scripts/capture-demo.ts`, never committed).

**Queue (picked by the user):** A1, A2, A3, F3 (with its polish), F1, A5, F9 done and reviewed (F1's and
the director's timing may be retuned for a dramatic story); F4, F2, A6, F7, F8 done and reviewed; F1 retimed from
spores (reviewed, 2 Dec); F6 done and reviewed (2 Dec); F10 done and reviewed (2 Dec, the crown sway after a fix); A9 the climate runs, done → **up for review**; A10 (the shade's re-bake steps) done and reviewed (2 Dec); A11 (the director's camera story, with the net retimed and `STAY` 30; the tour kept off the world's sides) done and liked (user, 2 Dec: the camera work works really well); F2's new mushroom kinds → **up for review**; then the user's pick (open: F5 deadwood, F11 groundwater, F12 dew webs, F16 bare winter crowns). Animals (A7, F13–F15) postponed (user, 2 Dec). S1, the sound, done and on `main` (3 Dec).
Besides the queue: the dev builds' debug menu (`debug.ts`, user, 30 Nov: every climate knob, the clock's rates, wind,
layers, wireframe, in a popover).

**Branches:** `mycelium/integration`; `mycelium/01…20-*`, the original feature branches, reference only (ported item
by item; their worktrees and demos stay until their item is done).
