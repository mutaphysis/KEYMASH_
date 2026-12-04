# Mushroom lab (MYCELIUM_)

A playground for a new way of growing MYCELIUM_'s mushrooms. Today a mushroom's life is a flipbook: 8 whole grow
frames, then decay frames, each held and then crossed over into the next (`lifeAt` in
[src/modes/mycelium/undergrowth.ts](../../src/modes/mycelium/undergrowth.ts), drawn by
[layers/growth.ts](../../src/modes/mycelium/layers/growth.ts)). The jumps between frames make the growth choppy. The
rig splits a mushroom into two pieces cut from those frames: a **stem**, cut from the grown frame, that grows taller by
geometry and lifts a **cap**, which is one of a few of the life's frames cut above their stems (a button early, the
open cap late), scaled as it grows and crossfaded from one picture to the next. Fewer pictures, smoother growth, a
little more geometry (a strip for the stem, a quad for the cap).

```sh
bun scripts/mushroom/lab.ts     # http://localhost:5191/scripts/mushroom/lab/
```

The lab is a Vite server like the [sound lab](../sound/README.md): the page draws with WebGL2, the real atlas
(`src/modes/mycelium/assets/atlas-mushrooms-0.webp` and `-1`, stacked into one picture, decoded premultiplied and
uploaded by the mode's own `texture()`)
and manifest, and plays the flipbook with the mode's own `lifeAt`, `GROW` and `DECAY`, so the left side is what the
forest shows. Nothing under `src/` is changed. What you tune is saved to `rig.json` here as you change it.

## The page

- **Kinds**: one button per mushroom kind (`SHROOMS`); the ones left on the flipbook are in italics.
- **Clock**: play/pause (<kbd>Space</kbd>), from 0, the scrubber (seconds of the life: grow `GROW`, stand `hold`,
  decay `DECAY`, a second gone; <kbd>←</kbd>/<kbd>→</kbd> step 0.1 s), speed, loop (the whole life, the growth only,
  or play once), `hold` (the game holds a grown mushroom 25–45 s; here 2 by default), zoom (the game camera's, 0.5–4,
  on a view 800 px tall: the game's 720 view units at zoom 1), how far the moss in front covers the feet (the game's
  `SHROOM_COVER` is 12, ragged as growth.frag's), outlines (<kbd>O</kbd>: magenta the rig's stem strips and cap quad,
  cyan the flipbook's frame quad), and staggering the row of all kinds.
- **Comparison**: left the flipbook (its two frames and how far crossed over), right the rig (t, the cap pictures and
  their crossfade, the stem's height and width), the same kind at the same size (the middle of its `size`) and time.
- **Frames**: the kind's whole life. Click a grow frame to make it a cap key or drop it; <kbd>shift</kbd>-click a
  frame to cut the stem from it. Magenta: a cap's cut and the piece's rect; orange: the stem's cut; dotted: where the
  silhouette says the cap ends. Below, per cap key its moment (`at t`) and cut (auto, or by hand), and the stem's cut.
- **Parameters** (per kind):
  - `mode`: `rig`, or `flipbook` for a kind the cut doesn't fit. `pace`: t from the growth's seconds (`linear` as the
    flipbook steps). `auto cut at`: `rim` (just under the cap) or `neck` (lower, where the silhouette is as narrow as
    the stem: a ring, skirt or jaw goes with the cap).
  - stem `fill`: `stretch` (the whole stem picture squeezed into its height), `emerge` (its top part pushed up out of
    the moss, the foot coming last), `slice` (a fixed foot and top, `kept at foot` / `kept at top` of its length, the
    middle stretched), `tile` (the same, the middle repeated). `height and width by`: `keys` (through each cap key's
    own stem: its length and width in that frame at its moment, so the rig matches the frames there) or `curve` (eased
    from `curve from t` to `curve to t`); `width at t = 0` (a share of the grown stem's).
  - cap: `size at t = 0` (a share of the first key's), `crossfade` (its width, a share of the time between two keys;
    0 a hard switch), `switch where` (0 at the first key … 1 at the next), `squash in the switch` (flattens and widens
    mid-crossfade: a cap popping open), `overlap` (texels of the frame's own stem left under the cut, over the rig's
    stem), `turns with the stem`, `shape between keys`: `follow` (width and height both follow the keys' sizes, so a
    dome flattens as it widens and the switch changes the picture, not the shape) or `keep` (the picture keeps its own
    shape, scaled by width).
  - motion: `lean`, `sway` (shares of its height; the game's wind sways every mushroom anyway, growth.vert), `decay`:
    `flipbook` (today's decay frames from the moment it stands grown) or `droop` (the grown rig bends, its cap tips,
    then it sinks into the moss and fades as lifeAt's do).
- **All of them**: every kind on the same clock, the flipbook above, the rig below. Click a name to pick it.
- **Export**: save now, download, reset the kind to its defaults; the kind's JSON.

## What fits

The rig fits a cap over one stem: amanita, porcini, parasol, inkcap, amethyst, chanterelle (a funnel, so its cut is a
guess, but it grows well), eye, skull (cut at the neck, else its teeth ride under the early plain caps) and unicorn.
It doesn't fit, and these keep the flipbook: bonnets and ghost (clusters: several stems and caps in a frame), corkscrew
(no cap: a coil), jellyfish (tentacles hang beside the stem, a cut goes through them), pagoda (it grows by adding
tiers, not by lifting one cap).

## rig.json

Written by the lab (POST `/__mushroom/rig`), read back when it opens. `atlas`, `grow` and `decay` are what it was
tuned with; `lab` the page's own settings; `species.<kind>` per kind:

- the parameters above: `mode`, `pace`, `cutBy`, `caps` (`frame`, `at`: its moment in t, `cut`: a row of the frame
  or null for the automatic one), `stem` (`frame`, `cut`, `fill`, `base`, `crown`), `height` (`by`, `from`, `to`,
  `ease`, `width0`), `cap` (`from`, `fade`, `bias`, `squash`, `overlap`, `tilt`, `shape`), `lean`, `sway`, `decay`
  (`by`, `droop`);
- `pieces`, resolved from them, what the game would read without cutting anything itself:
  - `caps[]`: `frame`, `at`, `cut` (the row used), `auto`, `button` (no stem of its own: the whole frame is the cap),
    `rect` (x, y, w, h in atlas texels: the cap from the top of its drawing to `cut + overlap`), `anchor` (x, y within
    the rect: where it sits on the stem's top), `size` (view units at scale 1), `stem` (the frame's own stem: length
    and width, view units; the `keys` curves go through these);
  - `stem`: `frame`, `cut`, `auto`, `rect` (atlas texels, from the cut to the foot), `top` and `foot` (the stem's
    middle at either end, within the rect), `length` and `width` (view units at scale 1).

How growth.ts could take it over: per mushroom, t = its growth seconds / `GROW` eased by `pace`; the cap's width (and
with `follow` its height) and the stem's height and width are monotone cubics (Fritsch–Carlson) through the keys'
`size` and `stem` at their `at` (with a start at t = 0 from `cap.from` and `height.width0`, the grown stem at t = 1);
the cap pictures cross over between neighbouring keys as `capAt` in [lab/rig.ts](lab/rig.ts) does. The stem is a
column of rows like today's (the wind bends it in growth.vert as now), its texture rows mapped per `fill`; the cap a
quad on its top whose two uvs are the two keys' rects (growth.vert already carries a second uv and a mix).

## Assets it may need

The rig cuts its pieces out of today's life sheets, which were drawn as whole mushrooms: so the ring of an amanita or a
parasol rides on the stem's top from the start (under an egg it shouldn't have one yet), a squeezed stem stripes, and
a cap's underside carries the bit of stem the cut left. Pieces drawn for the rig would fix that: per kind a few caps
from closed to open (alone, their undersides whole), a clean stem (a tileable middle, a foot, a top with and without
its ring). The lives are packed at 4 texels per view unit now, as far as their 1K sheets go (the fly agaric,
parasol and pagoda have less); pieces drawn at that density need sheets generated at 2K (scripts/forest/12-library.ts;
the sources and the Replicate token are not in the repo). pack.py spreads the mushrooms over two pages, each life
whole on one; rig.json names a kind's page (`pieces.atlas`) and gives its rects in it.

## Files

- `lab.ts`: the server (Vite, port 5191, the rig.json endpoint).
- `lab/index.html`, `lab/lab.ts`: the page, its controls, the clock, saving.
- `lab/rig.ts`: the rig, pure: parameters and defaults per kind, `resolve` (pieces and curves from a kind's
  parameters and its frames' silhouettes), `pose` (the strips at t), `capAt`, `flipbook` (today's quad from a `Life`).
- `lab/cut.ts`: a frame's silhouette row by row and the automatic cut.
- `lab/paint.ts`: WebGL2: the floor, the strips (premultiplied, crossfading two uvs), the moss in front, outlines.
