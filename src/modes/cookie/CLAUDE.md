# COOKIE_ — notes for working on the mode

The whole text → one recipe → cookies baked in 3D, eaten by tapping. Language reference: `README.md` here. Shared
conventions: the root `CLAUDE.md`.

## Files

Pure and DOM-free:

- `recipe.ts` — `readRecipe`, `recipeKey`.
- `shapes.ts` — cutter SDFs, `anchors`, `Field`: one cookie's footprint/bites/piping as a 128² distance tile.
- `bakery.ts` — `Bakery`: stage timeline → `Look`, `swap`, `bite`, idle nibbling, crumbs, `again()` once `done`;
  emits `BakeEvent`s.

Drawing:

- `gl.ts` — one render target, 4×4 matrices; programs come from `src/engine/gl.ts`.
- `shaders/` — one file per stage, `#include "tone.glsl"` for the tone mapping and light the scene, crumbs and motes
  share. `index.ts` `#define`s `FIELD_EXT` / `FIELD_N` from shapes.ts and pairs the stages: scene (`full.vert` +
  `scene.frag`, the raymarched scene), crumb, mote, blit (heat haze, tilt-shift); compiled by
  `src/engine/shaders.ts`.
- `render.ts` — `CookieRenderer`: `ready` (the player awaits it behind the boot text; a ShaderError shows as
  `noOven`), `frame(dt, bakery, level)` (`sceneValues()` the scene's uniforms by name), `ray()` for taps, a scene
  target that steps down when frames are slow.
- `music.ts` — `Jingle`: a band per dough.
- `player.ts` — adds its own `<canvas class="stage3d">` after `#stage` (WebGL needs a canvas without a 2D context)
  and hides it in `stop()`.

## Shader tuning

Look at frames (`bun scripts/sheet.ts`; the cookie pictures come out byte-identical for unchanged code, so a refactor
that changes no pixel leaves `git status` clean there). Headless Chromium renders it with SwiftShader; for GPU timings
launch it with `--use-angle=metal --enable-gpu` (macOS: the real GPU).
