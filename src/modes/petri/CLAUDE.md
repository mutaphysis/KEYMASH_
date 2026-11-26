# PETRI_ — notes for working on the mode

Lines → genomes → a cell culture. Language reference and the gene table: `README.md` here. Shared conventions: the
root `CLAUDE.md`. The simulation costs microseconds per frame; drawing pixels is what costs.

## Files

- `genome.ts` — `readCulture`, `kindOf()`. A genome is `GENES`, 20 genes with a few states each, written as bases
  ACGT (`encodeGenome` / `decodeGenome`; new genes only ever go at the end, a shorter sequence reads with fallbacks).
  `readGenome` rounds a line's traits to gene states, `express(g, seed, line)` makes the `Species`, `nameOf(g)` its
  name; `specimen`, `typeGenome`, `mutateGenome` for the lab.
- `hybrid.ts` — `hybridise()`: a meal's gene transfer on gene states into a new genome with `parents`;
  `genomeDistance()`.
- `culture.ts` — `Petri`: feeder + `World`, fixed 30 Hz steps.
- `sim.ts` — `World`, `DISH_R = 420`.
  - `takeUp()` on engulfing and on eating debris, which keeps its cell's `sp`.
  - `SPECIATION` switches how hybrids arise: `'meal'` (on) founds a species per transfer; `'drift'` keeps the genome
    a variant (`Species.variantOf`) until `SPLIT_DRIFT`. Identity — counts, census, kin, extinction — goes through
    `kindOf(sp)`, traits through `sp`.
  - The lab's hands: `held`, `cellAt`, `foodAt`, `poke`, `kill`, `remove`, `forceDivide`, `retype` (→ `mutant`
    event), `clear`/`restore`; what they emit outside a step is taken with `events()` — `step()` drops it.
  - `save()` / `load()`: the dish as JSON (`WorldSave`: a species table by genome sequence, cells/food/spores point
    into it; targets are dropped, counts and `seen` rebuilt; a new field on `Cell`/`Food`/`Spore`/`Zone` is saved as
    it is, one holding a reference needs handling there).
- `render.ts` — `MicroRenderer`: `cx/cy/R/k` camera, `frame(dt, world, activity)`.
  - The water is a small canvas stretched over the dish, vignette + rim are cached per dish size, repeated strokes
    go into one path.
  - Every gene shows on every body (the table in the README): `lookOf(sp)` reads a species' gene states once,
    `body()` → `enter()` (its clock sped up by the speed gene, the mutation flicker on `h2`), `shape()` (each body's
    outline `fA/fB` and inside `ia/ib`, bent by `yAt()`: `spot()` / `edge()` place what it carries), `sheath()`
    (colony), the body itself, `carried()` (diet, skulls, spore sac, buds, partners); `armour()` strokes the wall
    path from `skin()`; a new look reaching out of the body needs `reach()`.
  - For the lab: `hover`/`hoverDna` (reticle + glow), `held`/`heldOut`, `aim`, `jiggle()`, `portrait()` — one
    specimen on any canvas, fitted by its drawn `reach()`.
- `ambient.ts` — the music.
- `lab/` — the lab, `ModeCode.view`:
  - `lab.ts` `Lab` — its own DOM over #app (its header is a shell `<header>`: the PETRI_ mode icon, the logo,
    version, `.status` with cells and species, `.hbtns` with the way back where the flask is, so it lines up with the
    editor's; both left columns of the split view are 42 %), own `MicroRenderer` and `Ambient`, takes over the play
    mode's `Petri` (`swap('')` stops the feeder), else the last lab dish, else a fresh one; the tools' pointer
    handling in the dish, `keep()` for the viewer's edits. It keeps itself in `keymash.lab.petri.state.v1` (open or
    not, tool, speed, auto feed, bench, dish) every 5 s, on close and on pagehide/hidden; `labWasOpen()` is the
    view's `reopen`.
  - `tools.ts` — the toolbar (`TOOLS`, `SPEEDS`).
  - `shelf.ts` `Shelf` — the drawer tiles, the bench (split view only; replace or cross), the drag ghost,
    `targetAt()` / `land()` for drops.
  - `specimens.ts` — the drawer's contents, built-ins + kept sequences in `keymash.lab.petri.v1`.
  - `viewer.ts` `Viewer` — the genome viewer, `show(target, sp)` for a cell, debris (read only), a drawer entry or
    the bench, edits a copy of the genome.
  - `helix.ts` — its flat double helix (`drawHelix`, `pairAt`, `GENE_OF_BASE`).
  - `lab.css.ts` / `viewer.css.ts` — phone: dish, tools, drawer stacked; split: left column top/bench/drawer, a
    column of tools, the dish.
