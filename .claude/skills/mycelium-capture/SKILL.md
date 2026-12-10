---
name: mycelium-capture
description: Reproduce and fix what the user captured in MYCELIUM_ (C on the stage in the dev server writes debug/captures/<when>-<note>/ with a frame.png carrying the whole state). Use when the user points at a capture, says "look at the capture / the latest capture", or names a folder under debug/captures.
---

# Working from a MYCELIUM_ capture

The user pressed **C** on MYCELIUM_'s stage in the dev server, marked a region and wrote a note. The capture is
`debug/captures/<when>-<note>/` (`debug/captures/LATEST` names the newest):

- `frame.png` — the whole frame as drawn, full size, lossless. Its iTXt chunk `mycelium-capture` holds the notes and
  the forest's whole state (`src/modes/mycelium/capture/`).
- `marked.jpg` — the frame with the region outlined in magenta (at most 1280 wide).
- `region.png` — the region at full size (no region: the whole frame, at most 1280 wide).
- `without-<layer>.jpg` — region.png with that layer left out, one per layer that draws there.

## Steps

1. **Read it**: `bun scripts/capture.ts [name]` (no name: the newest). It prints the note, the region, the text, the
   director's phase and the camera's shot, the slices, the climate, the last frames' timing, the page's errors, the
   commit it was taken on (and whether there were uncommitted changes: `--diff` prints them), and `drawn`: which
   layers draw in the region. `--json` gives everything.
2. **Look**: read `marked.jpg`, `region.png` and the `without-*.jpg` of the layers in `drawn`: what disappears when
   a layer is left out tells you who draws the problem. Say what you see before guessing at causes.
3. **Reproduce**: `bun scripts/capture.ts [name] --repro` (headless Chromium on the real GPU, the stage at the
   capture's size and pixel ratio). It writes `repro.png`, `repro-region.png`, `repro-diff.png` into the capture's
   folder and prints how far the frame is from `frame.png`. It should match (mean about 0, nothing in the region off
   by more than 8). If it says a ground "reads differently now", the readers changed since the capture: the repro
   shows today's code. If HEAD is not the capture's commit, or the capture had uncommitted changes, decide with the
   user whether to reproduce on its commit (`git stash`, `git checkout <commit>`, `git apply` the `--diff`) first.
4. **Take it apart**: `--hide fog,rain` leaves layers out; `--eval '<js>'` runs in the page before the shots
   (`KEYMASH.player.r` is the renderer: `r.cam`, `r.zoom`, `r.slices`, `r.debug`); `--steps 30,120` plays on that many
   frames (no sound: the same every time) and shoots each. Diagnostic colours in a shader find a cause fast (the dev
   server isn't needed: the script starts its own).
5. **Fix and verify**: keep the first `repro-region.png` as the before; after the fix run
   `--repro --out <scratch dir>` and compare its `repro-region.png` with it (and `--steps` if the problem moves). Show
   the user before and after crops of their region. Don't call it fixed from a generic view: the capture is the case.

A capture that restores a different frame (the diff is not about 0) means some state isn't saved: a class that keeps
something from frame to frame its ground, clock and climate don't give needs `save` / `load`
(src/modes/mycelium/CLAUDE.md, "A new feature").
