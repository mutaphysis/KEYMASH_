# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Takes the backdrop out of the plants' fine gaps, in a packed atlas, after pack.py.

The library's plants and bushes were generated on a plain flat light grey (12-library.ts) and cut out by a matting
model, which keeps some of that grey where the plant is fine: whole patches between a heather's sprigs or a fern's
fronds, and a faint grey veil between twigs. Per frame this

- finds the backdrop as grading left it: the median of its flat, light, colourless pixels;
- marks a pixel backdrop where its colour (straight) is close to that grey and its neighbourhood is flat (the backdrop
  was plain; lichen, bark, pale flowers and berries are textured or coloured);
- keeps only patches big enough or touching what is already clear (a holly's small shine on a dark leaf is enclosed
  and small), and never inside a frame's KEEP boxes (real white: an anemone's flower);
- takes the marked pixels out softly (their alpha by how close to the backdrop they are), and draws the colour of the
  pixels left at a cut edge back out of the grey, so no pale fringe stays.

Usage: uv run scripts/forest/matte/clean.py <atlas.webp> <manifest.json> [--preview <out.png>] [--dry]
Writes the atlas in place, as pack.py does (quality 86); with --preview a picture of each frame before and after
over magenta, and what was taken out in cyan.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

# which frames to clean: their names in the manifest start with these
PREFIXES = ("plants/", "bushes/")
# per frame: boxes (x, y, w, h in the frame) whose pixels stay whatever they look like: real white or pale grey
KEEP: dict[str, list[tuple[int, int, int, int]]] = {
    # the wood anemone's white flower
    "plants/11": [(25, 0, 60, 40)],
    # the blackberry's pale pink flowers, top right
    "bushes/01": [(215, 0, 75, 45)],
}
# frames left as they are: the holly's shine on its dark leaves is white too, and reaches their edges
SKIP = {"bushes/03"}
# per frame: if given, only these boxes are cleaned (the stump's lichen and bare wood are pale grey all over; its
# backdrop shows only between the fern's fronds, top right)
ONLY: dict[str, list[tuple[int, int, int, int]]] = {
    "bushes/06": [(160, 0, 133, 140)],
}
# what the backdrop looks like after grading and matting, shaded and mixed into the leaves round it: colourless (its
# saturation up to GREY, fully under GREY - GREY_SOFT) and light (from LIGHT on, fully LIGHT_SOFT above it)
GREY = 0.15
GREY_SOFT = 0.07
LIGHT = 0.45
LIGHT_SOFT = 0.2
# the backdrop was flat: a pixel's 3 × 3 neighbourhood may vary this much in brightness at most (the patches are
# slivers between dark leaves, so a wider window always reaches a leaf; lichen and bark vary more even so)
FLAT = 1.0
# a marked patch is taken out if it has this many pixels, or touches pixels already this clear
PATCH = 6
CLEAR = 0.5


def luma(rgb: np.ndarray) -> np.ndarray:
    return rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def clean(frame: np.ndarray, keep: list[tuple[int, int, int, int]], only: list[tuple[int, int, int, int]]) -> tuple[np.ndarray, np.ndarray]:
    """frame: RGBA float 0 … 1, straight. Returns the cleaned frame and how much alpha each pixel lost."""
    rgb, a = frame[..., :3], frame[..., 3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    lum = luma(rgb)
    # flatness: brightness's spread around each pixel
    mean = ndimage.uniform_filter(lum, 3)
    spread = np.sqrt(np.maximum(ndimage.uniform_filter(lum * lum, 3) - mean * mean, 0))
    flat = spread < FLAT
    # how much like the backdrop: colourless and light. Its colour, for unmixing the edges: its light end
    near = np.clip((GREY - sat) / GREY_SOFT, 0, 1) * np.clip((lum - LIGHT) / LIGHT_SOFT, 0, 1)
    seed = (a > 0.2) & (near > 0.9)
    if seed.sum() < 30:
        return frame, np.zeros_like(a)
    back = np.percentile(rgb[seed], 75, axis=0)
    marked = (near > 0.5) & flat & (a > 0.01)
    allowed = np.ones_like(marked)
    if only:
        allowed[:] = False
        for x, y, w, h in only:
            allowed[y : y + h, x : x + w] = True
    for x, y, w, h in keep:
        allowed[y : y + h, x : x + w] = False
    marked &= allowed
    # patches: big ones, or ones reaching what is already clear
    labels, n = ndimage.label(marked, structure=np.ones((3, 3)))
    if n:
        sizes = ndimage.sum(np.ones_like(a), labels, range(1, n + 1))
        clear = ndimage.binary_dilation(a < CLEAR, np.ones((3, 3)))
        touches = ndimage.maximum(clear.astype(np.float32), labels, range(1, n + 1))
        ok = np.zeros(n + 1, bool)
        ok[1:] = (sizes >= PATCH) | (touches > 0)
        marked &= ok[labels]
    # and their edges: a pixel beside one that is still near the backdrop's colour (the slivers' rims, mixed with it)
    marked |= ndimage.binary_dilation(marked, np.ones((3, 3))) & (near > 0) & allowed & (a > 0.01)
    lost = np.where(marked, a * near, 0)
    out = frame.copy()
    out[..., 3] = a - lost
    # a pixel left partly over the backdrop at a cut edge: its colour unmixed from the grey (C = k F + (1 - k) B, with
    # k how much of it stays), so no pale fringe stays round what was taken out
    edge = marked & (out[..., 3] > 0.02)
    k = np.clip(1 - near, 0.25, 1)[..., None]
    unmixed = np.clip((rgb - (1 - k) * back) / k, 0, 1)
    out[..., :3] = np.where(edge[..., None], unmixed, rgb)
    return out, lost


def main(argv: list[str]) -> None:
    if len(argv) < 2:
        sys.exit(__doc__)
    atlas_file, manifest_file = Path(argv[0]), Path(argv[1])
    preview = Path(argv[argv.index("--preview") + 1]) if "--preview" in argv else None
    dry = "--dry" in argv
    manifest = json.loads(manifest_file.read_text())
    name = atlas_file.stem.removeprefix("atlas-")
    img = np.asarray(Image.open(atlas_file).convert("RGBA")).astype(np.float32) / 255
    out = img.copy()
    tiles = []
    for key, f in manifest["frames"].items():
        if f.get("atlas") != name or not key.startswith(PREFIXES) or key in SKIP:
            continue
        x, y, w, h = f["x"], f["y"], f["w"], f["h"]
        frame = img[y : y + h, x : x + w]
        cleaned, lost = clean(frame, KEEP.get(key, []), ONLY.get(key, []))
        out[y : y + h, x : x + w] = cleaned
        there = (frame[..., 3] > 0.3).sum()
        print(f"{key:11s} took out {lost.sum():8.1f} px of alpha ({100 * lost.sum() / max(there, 1):4.1f} % of it)")
        if preview:
            tiles.append(tile(frame, cleaned, lost))
    if preview and tiles:
        sheet(tiles).save(preview)
    if not dry:
        arr = (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)
        # what is fully clear keeps no colour of its own (as pack.py leaves it): smaller, and no ghost in the mips
        arr[arr[..., 3] == 0, :3] = 0
        Image.fromarray(arr, "RGBA").save(atlas_file, quality=86, method=6, exact=False)
        print(f"wrote {atlas_file}")


def over(frame: np.ndarray, color=(1.0, 0.0, 0.8)) -> np.ndarray:
    a = frame[..., 3:4]
    return frame[..., :3] * a + np.array(color, np.float32) * (1 - a)


def tile(before: np.ndarray, after: np.ndarray, lost: np.ndarray) -> np.ndarray:
    marked = over(before)
    marked[lost > 0.02] = (0, 1, 1)
    return np.concatenate([over(before), np.full((before.shape[0], 4, 3), 0.15), marked, np.full((before.shape[0], 4, 3), 0.15), over(after)], 1)


def sheet(tiles: list[np.ndarray]) -> Image.Image:
    w = max(t.shape[1] for t in tiles)
    rows = [np.pad(t, ((0, 6), (0, w - t.shape[1]), (0, 0)), constant_values=0.15) for t in tiles]
    return Image.fromarray((np.concatenate(rows, 0) * 255).astype(np.uint8)).resize((w * 2, sum(r.shape[0] for r in rows) * 2), Image.NEAREST)


if __name__ == "__main__":
    main(sys.argv[1:])
