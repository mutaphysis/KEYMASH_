# CLAUDE.md

KEYMASH_ is a live-coding toy: any text is a valid program (no syntax errors, ever). Four modes:
KEYMASH_ (lines → threads → visuals, music, speech), PETRI_ (lines → genomes → a cell culture),
COOKIE_ (the whole text → one recipe → cookies baked in 3D, eaten by tapping) and MYCELIUM_ (the whole text → a
photographic forest floor seen from the side, its mycelium growing, the forest moving on).
README.md is the user-facing doc (running, architecture, conventions); each mode's language reference
lives in `src/modes/<id>/README.md`. Read them before larger changes. Before working on a mode, read its
`src/modes/<id>/CLAUDE.md` (its files, its own conventions); this file holds only what modes share.

## Commands

```sh
bun run dev          # Vite dev server; tsc + oxlint + oxfmt problems show in terminal and in-page overlay (starts closed: click its badge)
bun run build        # tsc + vite build -> dist/: index.html, main chunk, a chunk per mode in BUILD_MODES (vite.config.ts: keymash, petri, mycelium; dev has all); needs http
bun test             # test/vm.test.ts (fuzz: the VM must never throw), test/petri.test.ts, test/cookie.test.ts, test/mycelium.test.ts, test/sound.test.ts, …
bun run typecheck    # tsc (TypeScript 7, strict, noUnusedLocals, noImplicitOverride)
bun run lint         # oxlint (scripts/ is ignored)
bun run format       # oxfmt: printWidth 140, single quotes; *.md and public/ are not formatted
bun scripts/sheet.ts # re-render cheat-sheet pictures + the picture table in src/modes/<id>/README.md
bun scripts/icons.ts # re-render public/ icons from scripts/icon.svg
bun scripts/tv-icon.ts # the Apple TV app's layered icon + top shelf from MYCELIUM_'s sunny glade (its Assets.xcassets)
bun scripts/perf.ts  # MYCELIUM_ GPU perf report: frame time, cost per layer, overdraw, shader cost per fragment (--help)
bun scripts/frames.ts # MYCELIUM_ in real time in Chromium, Firefox or Safari: every frame, the slow ones and why (--gl)
bun scripts/capture.ts # MYCELIUM_'s newest capture (C on its stage in dev): what it says; --repro restores and draws it
bun scripts/sound/lab.ts # MYCELIUM_ sound lab on :5190 (scripts/sound/README.md): listen, vote, compare the mix
```

The scripts use playwright-core (headless Chromium) under bun — no python. First run:
`bunx playwright-core install chromium-headless-shell`. tsc covers `scripts/` too; oxlint ignores it.

CI (`.github/workflows/check.yml`) runs lint, format:check, typecheck, test. Pushing to `main` deploys to GitHub Pages.
Git hooks (lefthook): pre-commit formats + lints staged files, pre-push runs tests.

Environment: macOS, zsh. A dev server stopped on purpose (killed after a check) exits with code 143 (SIGTERM):
that is a normal shutdown, not a crash; nothing to fix. Port 5173 is often taken, Vite then picks the next one (5174).

## Layout

- `index.html` — all markup: the edit section (header, editor, key bar, controls), the play section (stage, hud, log,
  boot, codeview), the program and cheat-sheet drawers, toast. Header buttons in `.hbtns`: cheat sheet, `#btn-view`
  (a mode's own view, hidden without one), mute; the status line is `.status`.
- `src/main.ts` — the app shell: layout (phone vs. split view ≥820px), run/edit, hot-swap, drawers, cheat sheet, mode
  switching. Holds `mode` (`ModeDef`) and `code` (its loaded `ModeCode`); `switchMode()` is async (the newest tap wins,
  a failed load toasts and stays); the first mode is awaited (top-level await) before the UI wires up. `?mode=<id>&code=<text>` picks the first mode and, with `code`, opens stage-only
  view waiting for RUN (sound and fullscreen need that tap); the parameters then leave the URL. `window.KEYMASH` is the
  debug/browser-test handle.
- `src/modes/types.ts` — `ModeDef` (eager: name, icon, tagline, theme, transition, `load()`) and `ModeCode` (lazy:
  demos, keys, sheet, backdrop, status, `player(audio, host)`, drawer, `runHint`, `view`, `loading`), `ModePlayer`,
  `PlayerHost` (what a player may ask of the shell), `Backdrop`, `Sheet` / `SheetCard` / `SheetCredit`. A `view`
  (`ModeView`) opens over the whole app from the header button: the shell stops a running program first and sets
  `#app.viewing`; `reopen()` opens it again at start unless a link brings code. `loading(listen)` reports a mode's
  downloads, drawn as a hairline under the header (`#loadbar`). `src/modes/index.ts` — the `MODES` registry.
- `src/modes/<id>/` — one folder per mode: `index.ts` (its `ModeDef`, in the main bundle) + `mode.ts` (its
  `ModeCode`, a dynamic `import()`, its own chunk) and what they use, described in its own `CLAUDE.md`:
  [keymash](src/modes/keymash/CLAUDE.md), [petri](src/modes/petri/CLAUDE.md), [cookie](src/modes/cookie/CLAUDE.md),
  [mycelium](src/modes/mycelium/CLAUDE.md). A new mode gets one too. `README.md` is its language reference.
- `src/modes/<id>/sheet.ts` — `SHEET`: a one-sentence intro, exactly 12 `SheetCard`s (the grid has 2/3/4/6 columns so
  rows stay full) with a one-line snippet, a short name (terse, no explanations), capture time `at`, camera `zoom`;
  optional `credits` (a line under the cards: what a licence asks to be credited). Pictures in `sheet/<card>.webp`,
  loaded lazily via `import.meta.glob` URLs.
- `src/lang/` — shared, pure and DOM-free: `lexer.ts` (syntax only: graphemes, words, numbers, runs, quotes, math;
  meaning is per mode), `keys.ts` (QWERTZ geometry), `rng.ts` (seeded hash + PRNG).
- `src/engine/` — knows no mode. `sound.ts` the `Sound` vocabulary; `audio.ts` the WebAudio engine (`play(Panned)`),
  speech, typing sounds, `registerBus` (a mode's own bus, so mute and stop reach it); `sampler.ts` a sampled
  instrument (velocity layers, the pedal as a timeline); `room.ts` a made room. Licensed samples (MYCELIUM_'s CC-BY
  piano) keep a `CREDITS.md` beside them, a line in README's License and the mode's `Sheet.credits`, so the credit
  ships in the app.
- `src/engine/worker.ts` — `WorkerCalls` (the page asks a worker, matched by id; where no worker loads, `here` answers
  on the main thread) and `serve` (the worker's side). Work that would cost frames goes there: MYCELIUM_'s grounds
  (`grounds.ts`), pictures (`decode.ts`: `decode(blob, options)` for `createImageBitmap`, which Safari runs on the
  page's thread, 16–25 ms a large picture). Make the worker with `new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })` written
  out, the form Vite bundles; what crosses must survive structuredClone.
- `src/engine/gl.ts` — WebGL2 programs (COOKIE_, MYCELIUM_): `Program` queues compile + link (`done()`, `link()`,
  `relink()`); a setter per active uniform by its GLSL type; `use(shared, own)` / `set(own)` by uniform name. Texture
  units are shared by every program, so a draw sets its textures right before it. A program keeps its uniforms:
  `use()` sets `shared` again only after `touched(shared)`, so a shared value a program overrides in `own` it must
  override at every use. A name in `own` the source doesn't declare throws; `ShaderError` maps the log to file:line.
  `firstVertex(gl)`: flat varyings from a primitive's first vertex (`WEBGL_provoking_vertex`), Metal's convention;
  without it ANGLE on Metal (Safari, Chromium on a Mac) rewrites every such draw's indices in a compute pass. A
  program with a `flat` varying keeps it the same on all of a primitive's vertices, so the convention changes nothing.
- `src/engine/shaders.ts` — `shaders({ mode, files, head, programs, hot, url })`: a mode's `shaders/index.ts` hands
  over its files (eager `import.meta.glob` of `?raw`), the lines ahead of every stage, its `PROGRAMS` table, its
  `import.meta.hot` / `url`, and gets `sources()` and `await programs(gl, onSwap)`. `#include "x.glsl"` (each piece
  once per stage), `#line` per file. All programs are queued at once and linked when the driver's threads are done,
  so compiling never stalls the page. In dev, saving a shader relinks what it changed in place (the index ends with
  `if (import.meta.hot) import.meta.hot.accept()`); a failing one keeps its old program and shows in Vite's overlay.
- `src/ui/budget.ts` — `PixelBudget`: steps a renderer down a ladder of pixel budgets (`LADDER`) as frames come
  slowly, never up on its own; hidden or unfocused frames don't count, nor one drawn with `dt` 0 (a start's), coming back returns to the last good rung.
  `frame()` is true when the budget changed. COOKIE_ and MYCELIUM_ size their scene target with it, KEYMASH_ and
  PETRI_ their canvas.
- `src/ui/pace.ts` — `FramePace`: a frame's `dt` on the display's rhythm. Firefox stamps frames when its tick ran,
  Safari to whole ms, so a raw `dt` jitters ±1 ms and a pan shimmers; `step(now)` snaps a `dt` near a whole number of
  display frames to it (a dropped frame counts as two), feeds the difference back so the clock keeps to real time,
  and learns the display again when it changes. `reset()` at a run's start. MYCELIUM_ moves by it.
- `src/ui/follow.ts` — `CodeFollow`: keeps `#codeview` on what is being read, scrolling only when no line being read
  is in sight. A mode with `codeview: false` (MYCELIUM_) has none: `#app.nocode` gives the stage the play pane.
- `src/ui/share.ts` — `shareUrl(mode, code)` and `shareLink()` (`navigator.share`, else the clipboard; call it
  straight from the click), behind the share button and `PlayerHost.share()`.
- `src/ui/icon.ts` — `iconEl(name)` / `setIcon(el, name)`, `iconFillClip`, `iconCursor`; each MingCute SVG drawn as a
  CSS mask over `currentColor` (1em, the text colour). `IconName` and the SVGs come from `bun scripts/ui-icons.ts`
  (its `ICONS` list; it also measures each icon's `INK`). `src/ui/storage.ts` — draft and save slots; `readJson` /
  `writeJson` for a mode's own data.
- `src/ui/components/` — light-DOM custom elements (`km-button`, `km-mute`, `km-mode-icon`, `km-item`, `km-select`,
  `km-toast`, `km-drawer`, `km-card`), each registered with `customElements.define` + `HTMLElementTagNameMap`
  (`km-button variant="tool"` with `active`: a lab tool). The
  cheat sheet is `<km-drawer id="sheet">` filled with `KmCard.intro()`, `KmCard.grid(cards, onPick)` and
  `KmCard.credits()`; a card's snippet becomes a new last line (`addLine()`, no focus, so no phone keyboard).
- Fullscreen: `#btn-full` in `#stageWrap`; `stageOnly()` toggles `#app.stageonly` (hides `#edit`, `#codeview`,
  `.playbtns`) and asks for real fullscreen where `document.fullscreenEnabled`; Esc clears it.
- `src/styles/theme.css.ts` — the theme contract (`vars`, `layout`, `rgba()`); `global.css.ts` — shell styles. Each
  mode's `theme.css.ts` fills the contract via `createTheme`.
- `scripts/sheet.ts` — a config-less Vite server and Chromium: `window.shots()` (`scripts/sheet/shoot.ts`) replays each
  card through the mode's real renderer in simulated time, `Math.random` seeded per card, writes the WebPs and the
  README table between `<!-- sheet:start … -->` / `<!-- sheet:end -->`. A new mode needs its capture function in
  `SHOOT`.
- `scripts/icons.ts` — `scripts/icon.svg` → the PNGs in `public/` (bytes differ between Chromium versions: don't
  commit re-renders of an unchanged icon). `scripts/ui-icons.ts` — the UI icons. `scripts/checker-lint.ts` — oxlint +
  oxfmt for the dev overlay.
- `scripts/capture.ts` — MYCELIUM_'s captures (C in dev, `debug/captures/`): reads one, `--repro` restores it;
  `scripts/capture/plugin.ts` is the dev server's `/__capture`. Workflow:
  [src/modes/mycelium/CLAUDE.md](src/modes/mycelium/CLAUDE.md), the `mycelium-capture` skill.
- `scripts/perf.ts` — MYCELIUM_'s perf harness on the real GPU; its workflow:
  [src/modes/mycelium/CLAUDE.md](src/modes/mycelium/CLAUDE.md).

## Conventions

- Styles: vanilla-extract only (`*.css.ts`), components keep their styles next to them. Colours via theme tokens (`vars.*`, `rgba(vars.rgb.fg, a)`), never hardcoded per mode in shared UI.
- Text: every string goes through `defineMessages(en, de)` — shared UI in `src/i18n.ts`, mode text in `src/modes/<id>/messages.ts`. `de` must mirror `en` exactly (tsc enforces). Markup uses `data-i18n`, `data-i18n-title`, `-aria-label`, `-placeholder`. `km-button` `label`/`title-key` are shared message ids. German is casual "du", short.
- Icons: buttons, drawer rows, selects and toasts show icons from `src/ui/icon.ts` (one set: MingCute, filled), never emoji or symbol characters (▶, ✖, ⛶). A new icon: add it to `ICONS` in `scripts/ui-icons.ts`, run `bun scripts/ui-icons.ts`, commit the SVG and `src/ui/icons/index.ts`. Emoji stay where they are program text: demos, the key bar's emoji keys, what a running program shows.
- Shared code (`src/lang/`, `src/engine/`, `src/ui/`, `src/main.ts`, `src/i18n.ts`) never imports from `src/modes/<id>/` (only the registry `src/modes/index.ts`); a mode's interpreter, events and effects live in its folder. Several more modes are planned — keep it that way.
- A mode's `index.ts` is in the main bundle: only light imports there (messages, theme). Anything heavy belongs behind `mode.ts`. Check the build output: each mode should be one `mode-*.js` chunk.
- The interpreter must stay total: any input (emoji, lone surrogates, NUL) must not throw — the fuzz test guards this.
- The stage canvas is shared by the 2D players; only the `active` one sizes it. A mode that needs WebGL brings its own canvas (see COOKIE_).
- Changing a card's snippet, name or timing in `sheet.ts`: re-run `bun scripts/sheet.ts` and look at the pictures (they must show something recognisable at ~170 px wide).
- Respect `prefers-reduced-motion` (`gentle` flag in both renderers).
- Comments explain *why*, in plain short sentences; keep the existing tone.
- Keep README in sync when behaviour, scripts or the language change.

## Commits

- Small and focused: one feature, fix or chore per commit, with its docs. Commit each step as soon as it works (checks green) instead of piling everything into one commit at the end.
- Message style: `Topic: what changed and why`, one line, e.g. `Mode transitions: clear every mode's animation class first, so KEYMASH_'s glitch plays after PETRI_ too`.
