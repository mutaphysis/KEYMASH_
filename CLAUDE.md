# CLAUDE.md

KEYMASH_ is a live-coding toy: any text is a valid program (no syntax errors, ever). Four modes:
KEYMASH_ (lines → threads → visuals, music, speech), PETRI_ (lines → genomes → a cell culture),
COOKIE_ (the whole text → one recipe → cookies baked in 3D, eaten by tapping) and MYCELIUM_ (under construction:
the whole text → a photographic forest floor seen from the side).
README.md is the user-facing doc (running, architecture, conventions); each mode's language reference
lives in `src/modes/<id>/README.md`. Read them before larger changes. Before working on a mode, read its
`src/modes/<id>/CLAUDE.md` (its files, its own conventions); this file holds only what modes share.

## Commands

```sh
bun run dev          # Vite dev server; tsc + oxlint + oxfmt problems show in terminal and in-page overlay (starts closed: click its badge)
bun run build        # tsc + vite build -> dist/ (index.html, main chunk, one chunk per mode in BUILD_MODES of vite.config.ts — now keymash, petri; dev has every mode; served by GitHub Pages, needs http)
bun test             # test/vm.test.ts (fuzz: the VM must never throw), test/petri.test.ts, test/cookie.test.ts, test/mycelium.test.ts
bun run typecheck    # tsc (TypeScript 7, strict, noUnusedLocals, noImplicitOverride)
bun run lint         # oxlint (scripts/ is ignored)
bun run format       # oxfmt: printWidth 140, single quotes; *.md and public/ are not formatted
bun scripts/sheet.ts # re-render cheat-sheet pictures + the picture table in src/modes/<id>/README.md
bun scripts/icons.ts # re-render public/ icons from scripts/icon.svg
bun scripts/perf.ts  # MYCELIUM_ GPU perf report: frame time, cost per layer, overdraw, shader cost per fragment (--help)
```

The scripts use playwright-core (headless Chromium) under bun — no python. First run:
`bunx playwright-core install chromium-headless-shell`. tsc covers `scripts/` too; oxlint ignores it.

CI (`.github/workflows/check.yml`) runs lint, format:check, typecheck, test. Pushing to `main` deploys to GitHub Pages.
Git hooks (lefthook): pre-commit formats + lints staged files, pre-push runs tests.

Environment: macOS, zsh. A dev server stopped on purpose (killed after a check) exits with code 143 (SIGTERM):
that is a normal shutdown, not a crash; nothing to fix. Port 5173 is often taken, Vite then picks the next one (5174).

## Layout

- `index.html` — all markup (edit section with header/editor/keybar/controls, play section with stage/hud/log/boot/codeview, the program drawer, the cheat-sheet drawer, toast). The header's buttons sit in `.hbtns`: the cheat sheet, `#btn-view` (a mode's own view, hidden when it has none; second from the right, where the view's own header has its way back), mute. The status line is `.status` (a view's header uses it too).
- `src/main.ts` — app shell: layout (phone vs. split view ≥820px), run/edit, hot-swap, drawer, cheat sheet, mode switching. Holds `mode` (the `ModeDef`) and `code` (its loaded `ModeCode`); `switchMode()` is async (awaits `load()`, newest tap wins via a ticket, a failed load toasts and stays). The first mode is awaited with top-level await before the UI wires up. Links: `?mode=<id>&code=<text>` picks the first mode, and with `code` opens stage-only view at the end of the file, waiting for RUN (sound and fullscreen need that tap; it does not autoplay); the parameters are then removed from the URL. `window.KEYMASH` is the debug/browser-test handle.
- `src/modes/types.ts` — `ModeDef` (eager: name, icon, tagline, theme, transition, `load()`), `ModeCode` (lazy: demos, keys, sheet, backdrop, status, `player(audio, host)`, drawer, `runHint` — the line under RUN in stage-only view, `view` — a `ModeView` the header button opens over the whole app: `open(ViewContext)` gets `root` (#app), `audio`, `wasPlaying`, `close()` and `next()` (the mode icon in the view's own header: the view closes itself, then the next mode comes); the shell stops a running program first and sets `#app.viewing`, which hides `#edit` and `#play` and turns the editor off; `reopen()` true → the shell opens it again at start, unless a link brings code), `loading(listen)` — what the mode downloads as it opens (bytes so far, of all), drawn by the shell as a hairline under the header (`#loadbar`) until it is all there, `ModePlayer`, `PlayerHost` (what a player may ask of the shell: `edit()`, back to the editor), `Backdrop`, `Sheet`/`SheetCard`. `src/modes/index.ts` — `MODES` registry. Each mode: `index.ts` (its `ModeDef`, in the main bundle) + `mode.ts` (its `ModeCode`, dynamic `import()` → own chunk).
- `src/modes/<id>/` — one folder per mode: `index.ts` (its `ModeDef`) + `mode.ts` (its `ModeCode`) and what they use. Each mode's files are described in its own `CLAUDE.md`: [keymash](src/modes/keymash/CLAUDE.md), [petri](src/modes/petri/CLAUDE.md), [cookie](src/modes/cookie/CLAUDE.md), [mycelium](src/modes/mycelium/CLAUDE.md). A new mode gets one too.
- `src/modes/<id>/sheet.ts` — `SHEET` (the cheat sheet behind the book button: a one-sentence intro + exactly 12 `SheetCard`s per mode — the grid in `card.css.ts` uses 2/3/4/6 columns so rows stay full, 6 × 2 on desktop — with snippet, short name — no explanations, the user wants it terse —, capture time `at`, camera `zoom`; one-line snippets only); pictures in `sheet/<card>.webp`, loaded via `import.meta.glob` (URLs; the files load lazily when the sheet opens). `src/modes/<id>/README.md` — the mode's language reference.
- `src/lang/` — shared by every mode, pure and DOM-free: `lexer.ts` (syntax only: graphemes, words, numbers, runs, quotes, math; meaning is per mode), `keys.ts` (QWERTZ geometry), `rng.ts` (seeded hash + PRNG).
- `src/engine/sound.ts` — the `Sound` vocabulary (`note`/`drum`/`sfx`/`dtmf`, instruments, sfx kinds); `src/engine/audio.ts` — the shared WebAudio engine (`play(Panned)`), speech, typing sounds. Neither knows any mode.
- `src/engine/gl.ts` — WebGL2 programs for the modes that draw with it (COOKIE_, MYCELIUM_): `Program` (the constructor queues compile + link, `done()` asks the driver without waiting (KHR_parallel_shader_compile), `link()` takes the outcome, `relink()` both at once); a setter per active uniform picked by its GLSL type (scalars, vectors, matrices, arrays), `use(shared, own)` / `set(own)` take values by uniform name, a texture for a sampler (each sampler has its own unit, setting it binds there; texture units are shared by every program, so a draw sets its textures right before it); a name in `own` the program's source doesn't declare throws, one the compiler dropped is skipped; `ShaderError` carries the log mapped to file:line. `src/engine/shaders.ts` — `shaders({ mode, files, head, programs, hot, url })`: a mode's shaders/index.ts hands over its files (eager `import.meta.glob` of `?raw`), the lines ahead of every stage, its `PROGRAMS` table (vertex, fragment, extra #defines) and its `import.meta.hot` / `import.meta.url`, and gets `sources()` and `await programs(gl, onSwap)`. A file pulls in what it uses with `#include "x.glsl"` (each piece once per stage), `#line` per file makes compile errors name file:line; all programs are queued at once and linked once the driver's threads are done (cold caches: MYCELIUM_ stalled the page ~570 ms, COOKIE_ ~150 ms; now at most 5 ms). In dev (the index ends with `if (import.meta.hot) import.meta.hot.accept()`) saving a shader file relinks the programs it changed in place, no page reload; a failing one keeps its old program and its error shows in Vite's overlay with the file's lines, grouped over the programs it broke; after a failed first build a save reloads the page.
- `src/ui/budget.ts` — `PixelBudget`: watches the frame pace and steps a renderer down a ladder of pixel budgets (`LADDER`), never up on its own. Frames while the page is hidden or unfocused don't count; coming back (focus, or a gap of 500 ms between frames) returns to the last rung whose frames came fast enough and skips the next 30 frames' timing. `frame()` returns true when the budget changed either way. COOKIE_ sizes its scene target with it, KEYMASH_ and PETRI_ their canvas (starting unlimited).
- `src/ui/follow.ts` — `CodeFollow`: keeps `#codeview` on what is being read. `show(span, by)` per highlight (`by` = line/thread); it only scrolls (native smooth scroll, once per move) when no line being read is in sight, so parallel lines don't pull the view back and forth. Every player uses it; `main.ts` empties `#codeview` when play stops or the mode changes.
- `src/ui/share.ts` — `shareUrl(mode, code)` (a `?mode=&code=` link) and `shareLink()` (`navigator.share`, else the clipboard; call it straight from the click). `main.ts` `shareProgram()` backs the share play button and `PlayerHost.share()` (COOKIE_'s done panel).
- `src/ui/icon.ts` — UI icons: `iconEl(name)` / `setIcon(el, name)`; `IconName` comes from `src/ui/icons/index.ts`, written by `bun scripts/ui-icons.ts` (the list of MingCute icons lives there; it downloads the SVGs from the Iconify API into `src/ui/icons/`, and measures each one's `INK` — the rows its drawing covers — in headless Chromium). Each SVG is imported with `?url` and drawn as a CSS `mask-image` over `currentColor` (`icon.css.ts`), so it is 1em and takes the text colour. `iconFillClip(name, fill)` clips an icon to the bottom `fill` of its drawing (the genome viewer's gauge). `km-button icon=`, `KmItem` `icon`, `KmSelect` `icon`, `toast(text, icon)`, the key bar's cursor keys use it. `iconCursor(name, color)` makes a CSS cursor of an icon (outlined, hotspot in the middle). `src/ui/storage.ts` — the shell's draft and save slots; `readJson` / `writeJson` for a mode's own data. `km-button variant="tool"` with an `active` attribute: a lab tool.
- `src/ui/components/` — light-DOM custom elements (`km-button`, `km-mute`, `km-mode-icon`, `km-item`, `km-select`, `km-toast`, `km-drawer`, `km-card`), each registered with `customElements.define` + `HTMLElementTagNameMap`, re-exported from `index.ts`. The cheat sheet is a second `<km-drawer id="sheet">` filled with `KmCard.intro()` + `KmCard.grid(cards, onPick)`; a card is a button, `main.ts` `addLine()` appends its snippet as a new last line (no focus, so no phone keyboard) and the sheet stays open.
- Fullscreen: `<km-button id="btn-full" variant="corner">` in `#stageWrap`; `stageOnly()` in `main.ts` toggles `#app.stageonly` (CSS in `global.css.ts` hides `#edit`, `#codeview`, `.playbtns`; the players refit via their ResizeObserver) and requests real fullscreen on `<html>` when `document.fullscreenEnabled`; `fullscreenchange` to none (Esc) clears the class.
- `src/styles/theme.css.ts` — theme contract (`vars`, `layout`, `rgba()`); `global.css.ts` — shell styles (header grid areas: icon, logo, ver, status, sheet, mute). Each mode's `theme.css.ts` fills the contract via `createTheme`.
- `scripts/sheet.ts` — starts a Vite dev server (config-less: vanilla-extract + version defines), opens `scripts/sheet/index.html` in Chromium, calls `window.shots()` (`scripts/sheet/shoot.ts`: replays each card through the real VM/`Renderer` or `Petri`/`MicroRenderer` in simulated time, `Math.random` seeded per card), writes the WebPs and rewrites the README table between `<!-- sheet:start … -->` / `<!-- sheet:end -->`. A new mode needs its own capture function in `SHOOT`.
- `scripts/icons.ts` — renders `scripts/icon.svg` to the PNGs in `public/` (byte output differs between Chromium versions; don't commit re-renders of an unchanged icon). `scripts/ui-icons.ts` — the UI icon list + downloader (see `src/ui/icon.ts`). `scripts/checker-lint.ts` — oxlint + oxfmt report for the dev overlay.
- `scripts/perf.ts` — MYCELIUM_ perf harness (real GPU, frame time, per-draw cost, overdraw, byte-identical scene pictures for `cmp`); how it works and its workflow: [src/modes/mycelium/CLAUDE.md](src/modes/mycelium/CLAUDE.md).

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
