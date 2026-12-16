# MYCELIUM_ in Rust

The forest moving from TypeScript + WebGL2 to Rust + wgpu: one codebase for the desktop (quick runs), the Apple TV
(Metal) and later the web again (wasm + WebGPU). So far the whole forest: the sky, the mossy hill, the
floor, the far woods, the trunks and canopy, the plants and mushrooms, the roots, the mycelium, the buried things, fog,
sun shafts, rain, snow (falling and lying), fireflies, falling leaves and post, drawn by the web's own shaders, in the
text's climate (season, time of day, weather), which runs on as on the web; the camera following each slice's story,
and the journeys on to the next slice or an edited text's forest (director.ts); the scene sized by the pixel budget
(a pixel per point at most, fewer as frames come slowly). And its sound (`forest-sound`, web-audio-api-rs): the composer's piano on the Salamander's samples (CC-BY 3.0,
src/modes/mycelium/sound/piano/CREDITS.md), the wind, the rain, the crickets; `cargo run -r -p forest-sound --example
levels -- 10 summer` measures what comes out, with no speakers.

```sh
cd native
cargo run -p shaders                                   # the web's GLSL → WGSL in target/shaders (run after a shader changes)
cargo run -p forest-desktop -- night winter            # a window; the director moves the camera and on; drag or arrows pan, wheel
                                                       # or + - zoom (the hand's until the next slice), Space moves on, . , an hour,
                                                       # y a season; its ms a frame, the shot and the slice every 2 s
cargo run -r -p forest-desktop -- --bench 60 --cam 0,1300,1400,790 --shot f.png  # GPU time a frame at 1920×1080
cargo run -p forest-desktop -- --shot out.png summer   # one frame headless into a PNG (--cam x,y,halfW,halfH, --at s,
                                                       # --age s: the slice's clock; --hide a,b / --only a,b: layers by the web's ids;
                                                       # --play s: the director runs that long first, --move-on: on at once;
                                                       # it waits for its threads, so a run's frames are the same every time)
cargo run -r -p forest-desktop -- --perf home,soil summer  # scripts/perf.ts's views measured the same way, to compare
                                                       # with the web: the frame, what each layer saves left out
                                                       # (--rounds n, --frames n, --out dir: each view's picture)
cargo test -p forest                                   # the port reads what the TS readers read
bun compare.ts summer                                  # the web's frame beside the port's (dev server running)
```

Needs Rust (rustup), and for the shaders bun, glslang and spirv-opt (`brew install glslang spirv-tools`).

## Crates

- `shaders` — the GLSL in `src/modes/mycelium/shaders/` stays the one source. `dump.ts` writes every program's stages as
  WebGL compiles them (`#include`s, `#define`s); glslang makes SPIR-V (`-R`: a stage's loose uniforms into one block);
  spirv-opt splits each `sampler2D` into a texture and a sampler; naga writes WGSL, its bindings numbered by name so both
  stages agree, and `<program>.json` with each uniform's offset. All 50 programs go through. WebGL keeps a target's
  rows bottom-up, wgpu top-down: every vertex stage's position is multiplied by an override `FLIP_Y`, −1 in a pass
  into a target (so it is stored, and its `gl_FragCoord` read, as in WebGL), 1 in post's onto the screen. Uniform
  constant tables indexed at run time become module constants (glslang copies them into a function's array per
  pixel: the canopy took 300 ms a frame), varyings get the vertex stage's locations by name (glslang numbers each stage alone, by what it uses). Uniform
  arrays of floats and vec2s are padded as std140 lays them out (WGSL keeps no array stride), and the WGSL is read back
  and validated, its block's offsets held to the reflection's.
- `forest` — the readers, ported line by line so the same text gives the same forest (`rng`, `world` streams,
  `ground`, the floor's mesh in `floor`, `lexicon`'s words, `trees`, `crown` and its flecks, `climate` with its
  simulation and air, `wind`, `roots`, `hyphae`, `buried`, `undergrowth`'s plants and mushrooms, `ribbon`'s meshes; and
  what runs on: `glints`, `fall`'s leaves); `assets` (pictures by the web's keys, measured as picture.ts does, each uploaded once and shared by the slices, gone once none stands it); `layers`, one module
  per layers/*.ts (`Lit`: a lit program and its WEATHER twin; `canopy`: slice.ts's crowns, painter's order and depth
  slots, a slot's depth set as the viewport's, WebGL's depthRange); `gpu` (a program's uniforms set by name, as `src/engine/gl.ts` does; programs and pipelines made once, in `Shaders`; every uniform block at a place of its own in a few shared buffers, bound once, each buffer's changed bytes written once before a submit; a layer with many draws of one program sets the shared values once a frame and copies them into each (`Draw::share`); pictures
  premultiplied and mipmapped as the web uploads them); `slice` (a forest's layers, canopy, shade map, clock, story and
  view: its background and its forest drawn apart while a journey moves it); `render` (the climate, the camera, the
  slices back to front, one fading drawn aside and laid over, the weather the shown forests no longer carry, post;
  what the director asks of the forest); `story` (story.ts's shots); `director` (director.ts: growing, rising, flying,
  landing; the next slice read and built on a thread while the net fills, from the climate when it was asked for: its shade baked for the sun then and caught up on every frame's since, its leaves fallen, so no frame waits for it, nor the journey's first, and it comes out the same however long the threads take); `budget` (src/ui/budget.ts); `composer`
  (sound/composer.ts, held to it note for note) and `mood` (what the sound hears of the forest).
- `forest-sound` — the forest's sound on web-audio-api-rs: the sampler and its room, the music and its bridges, wind,
  rain, crickets, the master chain; `listen` once a frame hears the forest and lights the net with the piano.
- `forest-desktop` — winit + wgpu on Metal.
- `forest-tv` — the Apple TV: the forest, director and sound behind a C API (`forest_start`, `forest_frame`, pan, zoom,
  move on, mute), a staticlib linked into `app/` (XcodeGen; a CAMetalLayer view, a display link, the Siri Remote:
  a swipe moves the camera (it follows the thumb on a spring and coasts on with friction once it lets go), up/down zoom (a spring with a soft overshoot), click moves on, play/pause mutes; the piano's credit shows at launch; its layered icon and top shelf, the sunny glade's penny buns, come from `bun scripts/tv-icon.ts`). `xcodegen generate`
  in `forest-tv/app`, then build for a device with `DEVELOPMENT_TEAM=<id> -allowProvisioningUpdates`; its build phase
  runs `cargo +nightly build -p forest-tv --target aarch64-apple-tvos`, and the pictures, `target/shaders` and the
  piano go into the bundle. Its text is the clock's (`forest::now`): the time of day and the season outside, christmas from the 24th to the 26th of December, the new words' forest coming next as the hour crosses into another part of the day; `-text "…"` as a launch argument picks one instead. On the A12 (Apple TV 4K, 2nd gen) the
  output is 1080p (tvOS scales it onto a 4K screen) and the pixel budget settles at 600k (1033 × 581), 20 ms a frame (the TV runs at 50 Hz).

## Holding it to the web

- `forest/fixtures/terrain.ts` writes what the TS readers read for a few texts (one with a lone surrogate and a NUL);
  `tests/terrain.rs` compares; the hill's mesh too. `world.ts` also writes the trunks' meshes. Run it again when a reader changes.
- `forest/fixtures/world.ts` does the same for the words, trees, crown, flecks, climate, roots, the net, plants,
  mushrooms and the ribbons' meshes of ten texts, and five
  minutes of the climate stepping (spells of weather, an edit halfway) with the air and light it gives, the story's
  shots over 160 s, and slice 1 standing on slice 0's front far row; `tests/world.rs`.
- `compare.ts` draws a web frame at a camera, the player frozen, the layers the port lacks hidden, and the port's
  beside it (`target/compare/compare.png`); `--cam`, `--age` and `--only` reach both sides. The web's climate is held
  from before its start (its rates zeroed), so its sun and weather are the port's. What moves on the slice's clock
  (rain, flakes, fireflies, leaves) stands where each side's clock left it.
- `forest/fixtures/common.ts` dumps a web frame's shared uniforms (`bun native/forest/fixtures/common.ts summer`, the
  dev server running), to compare with. What the ground measures in its pictures (`meanColor`) differs by browser, by
  up to a fifth: the port follows headless Chromium's.
