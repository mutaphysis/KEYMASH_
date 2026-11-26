# KEYMASH_ — notes for working on the mode

Lines → threads → visuals, music, speech. Language reference: `README.md` here. Shared conventions: the root
`CLAUDE.md`.

## Files

- `vm.ts` — the interpreter: `VM.tick()` returns timed `VMEvent`s.
- `types.ts` — the `VMEvent` union, ops, shapes.
- `powers.ts` — emoji → op.
- `player.ts` — `Player`: the VM on the audio clock, 0.12 s lookahead.
- `render.ts` — `Renderer`: canvas 2D, world coords ±hw/±hh with `s` px per unit, `handle(VMEvent)`,
  `frame(dt, level, bass)`.

## Conventions

- Adding an effect = a new `VMEvent` variant in `types.ts`; the compiler points at every handler. A new sound kind
  goes into `src/engine/sound.ts`.
- The interpreter must stay total (the root `CLAUDE.md`): `test/vm.test.ts` fuzzes it.
