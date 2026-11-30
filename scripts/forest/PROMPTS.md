# Prompts for hand-made sheets

Ready-to-paste prompts for making more library sheets by hand, for example with the free Nano Banana quota in the
Gemini app or AI Studio, instead of paying through Replicate. Each one is `12-library.ts`'s own building blocks
(`STYLE`, `INK`, `LIFE`, `TRUNK`, `CANOPY`, `GRID`, `NO_TEXT`…) written out in full, with a new subject, so the
sheets follow ASSETS.md and the existing cut pipeline handles them.

## How to use them

1. **A fresh chat for every prompt.** Earlier pictures in the chat act as a reference image, and a reference pulls
   everything amber (12-library.ts header).
2. **The aspect ratio is the first sentence.** The app has no aspect setting (or it hides it), so it is in the text.
   If the picture comes back square anyway, ask again; don't crop it, or the grid won't fit.
3. **Check the picture before you keep it** (ASSETS.md, Checks): no captions, no ground or moss under anything, nothing
   crossing a cell, no legs on bodies, 12 frames for a life sheet. Free pictures from the Gemini app may carry a small
   sparkle watermark in the bottom-right corner: it must sit on empty grey, not on a subject (AI Studio doesn't add
   one).
4. **Resolution.** The free tier gives about 1K. That is enough for mushrooms (a mature fly agaric packs to 150 px) and
   fine for leaf fills and strips. Trunks and trees want 1800 px of height (900 view units × 2 texels): a 1K trunk
   is packed at what it has, and the report shows a `density` warning. Spend the free quota on mushrooms and leaves
   first.
5. **Into the library**: save the PNG as `scripts/forest/samples/12-library/raw/<name>.png` (the name is in each
   heading), add the sheet to `LIBRARY` in `12-library.ts` (each section has the entry), and run
   `bun scripts/forest/12-library.ts --only <name>`. A sheet whose raw picture exists is never generated, so this
   costs nothing: it only cuts, mattes and writes the plan.

---

## Mushrooms: life cycles (ink and wash, 4:3, 4 × 3)

One species per sheet, 12 frames of the same mushroom: 1–8 grow, 8 is mature, 9–12 decay (ASSETS.md, mushroom).
The existing six: fly agaric, porcini, parasol, shaggy ink cap, pale bonnets, ghost. These six grow and decay
differently from those.

Library entry (the prompt is `LIFE(what, grow, decay)` with the three parts in quotes below):

```ts
'life-chanterelle': {
  why: '…',
  type: 'mushroom',
  prompt: LIFE('…what…', '…grow…', '…decay…'),
  aspect: '4:3',
  grid: [4, 3],
  sequences: life(cm(8)), // the mature height in cm
},
```

### life-chanterelle (8 cm): a funnel that opens out

- what: `chanterelle mushroom (Cantharellus cibarius), egg-yolk yellow with blunt false gills running down the stem`
- grow: `a tiny yellow knob, a small rounded button, the stem thickening into the cap, a small cap with a rolled-in edge, the cap flattening, the false gills running down the stem, the cap edge waving outward, a mature funnel-shaped golden chanterelle with a wavy rim`
- decay: `the wavy rim drying and darkening, the funnel sagging to one side, the flesh shrivelling and turning brown, a small dry shrivelled brown remnant`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single chanterelle mushroom (Cantharellus cibarius), egg-yolk yellow with blunt false gills running down the stem, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a tiny yellow knob, a small rounded button, the stem thickening into the cap, a small cap with a rolled-in edge, the cap flattening, the false gills running down the stem, the cap edge waving outward, a mature funnel-shaped golden chanterelle with a wavy rim; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the wavy rim drying and darkening, the funnel sagging to one side, the flesh shrivelling and turning brown, a small dry shrivelled brown remnant. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### life-deceiver (8 cm): violet, fades as it dries

- what: `amethyst deceiver mushroom (Laccaria amethystina), deep violet all over, with a thin fibrous stem and thick widely spaced gills`
- grow: `a tiny violet pin, a small round violet button, the thin stem stretching up, a small domed cap, the dome flattening, the cap opening with its thick gills showing, the cap edge lifting, a mature deep violet deceiver with a slightly dimpled cap`
- decay: `the cap fading to pale lilac-buff as it dries, the cap edge curling up and splitting, the stem twisting and bending over, a small pale withered remnant`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single amethyst deceiver mushroom (Laccaria amethystina), deep violet all over, with a thin fibrous stem and thick widely spaced gills, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a tiny violet pin, a small round violet button, the thin stem stretching up, a small domed cap, the dome flattening, the cap opening with its thick gills showing, the cap edge lifting, a mature deep violet deceiver with a slightly dimpled cap; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the cap fading to pale lilac-buff as it dries, the cap edge curling up and splitting, the stem twisting and bending over, a small pale withered remnant. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### life-earthstar (7 cm): a bulb that splits into a star and stands up on its arms

- what: `earthstar fungus (Geastrum triplex), pale brown`
- grow: `a round onion-shaped brown bulb with a pointed tip, the bulb swelling, the outer skin splitting at the top into pointed rays, the rays peeling back, the rays opening flat like a star, the rays bending down, the rays arching under so the star lifts itself up, the mature earthstar standing on its arched rays with a round spore sac sitting in a collar`
- decay: `the spore sac wrinkling with a small hole at its tip, the sac flattening, the rays drying papery and curling in, a small flat papery brown remnant`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single earthstar fungus (Geastrum triplex), pale brown, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a round onion-shaped brown bulb with a pointed tip, the bulb swelling, the outer skin splitting at the top into pointed rays, the rays peeling back, the rays opening flat like a star, the rays bending down, the rays arching under so the star lifts itself up, the mature earthstar standing on its arched rays with a round spore sac sitting in a collar; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the spore sac wrinkling with a small hole at its tip, the sac flattening, the rays drying papery and curling in, a small flat papery brown remnant. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### life-puffball (7 cm): a white ball that browns and deflates

- what: `common puffball (Lycoperdon perlatum), a pear-shaped white ball covered in tiny soft spines`
- grow: `a tiny white bead, a small round white ball, the ball swelling, the ball growing a short thick stem below, pear-shaped, the spines showing, the ball rounding out, a mature white pear-shaped puffball`
- decay: `the skin turning yellowish then brown and the spines rubbing off, a small hole opening at the top, the brown ball wrinkling and caving in, a small flat brown papery skin`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single common puffball (Lycoperdon perlatum), a pear-shaped white ball covered in tiny soft spines, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a tiny white bead, a small round white ball, the ball swelling, the ball growing a short thick stem below, pear-shaped, the spines showing, the ball rounding out, a mature white pear-shaped puffball; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the skin turning yellowish then brown and the spines rubbing off, a small hole opening at the top, the brown ball wrinkling and caving in, a small flat brown papery skin. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### life-morel (12 cm): a honeycomb cone

- what: `morel mushroom (Morchella esculenta) with a honeycomb cap of pits and ridges on a hollow pale stem`
- grow: `a tiny grey wrinkled pin, a small grey cone, the cone growing, the pits and ridges deepening, the pale stem lengthening, the cap turning from grey to honey-yellow, the cap swelling, a mature tall honeycomb morel`
- decay: `the ridges darkening and going soft, the cap shrinking and leaning, the stem splitting and buckling, a small dark wrinkled remnant`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single morel mushroom (Morchella esculenta) with a honeycomb cap of pits and ridges on a hollow pale stem, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a tiny grey wrinkled pin, a small grey cone, the cone growing, the pits and ridges deepening, the pale stem lengthening, the cap turning from grey to honey-yellow, the cap swelling, a mature tall honeycomb morel; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the ridges darkening and going soft, the cap shrinking and leaning, the stem splitting and buckling, a small dark wrinkled remnant. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### life-honey (15 cm): the mycelium's own cluster

Honey fungus is the mycelium that spreads furthest of all, so it fits the mode: a tight cluster from one base.

- what: `cluster of six honey fungus mushrooms (Armillaria mellea) growing from one base, honey-brown caps with dark scales and white rings on the stems`
- grow: `a few small brown knobs, the knobs lengthening into a bundle of stems, small round closed caps, the stems stretching and leaning apart, the caps opening with a white veil under them, the veils tearing into rings, the caps flattening, a mature tight cluster of six honey-brown caps`
- decay: `the caps darkening and dropping white spore dust on each other, the cap edges curling up and the stems bending outward, most of the cluster slumped and dark, a small dark tangle of stems`

```
Landscape image, aspect ratio 4:3. A vintage nature field-guide illustration: fine pen and ink outlines and hatching with loose transparent watercolour washes. Neutral even light, no colour cast, nothing glowing. Plain flat even light grey background. A 12-frame life cycle of one single cluster of six honey fungus mushrooms (Armillaria mellea) growing from one base, honey-brown caps with dark scales and white rings on the stems, the same individual in every frame, exact side view at eye level, standing on the same spot at the bottom centre of each cell, drawn at the same scale in every frame. Frames 1 to 8 grow: a few small brown knobs, the knobs lengthening into a bundle of stems, small round closed caps, the stems stretching and leaning apart, the caps opening with a white veil under them, the veils tearing into rings, the caps flattening, a mature tight cluster of six honey-brown caps; frame 8 is the mature mushroom at full size, filling most of the cell's height. Frames 9 to 12 decay: the caps darkening and dropping white spore dust on each other, the cap edges curling up and the stems bending outward, most of the cluster slumped and dark, a small dark tangle of stems. The stem base ends at the bottom edge of the cell. Nothing under any subject: no ground, no soil, no moss, no grass, no shadow; the plain grey continues down to the bottom edge of every cell. Arrange them as a sprite sheet: a strict grid of 4 columns and 3 rows of equal cells, one subject per cell, each complete and centred in its cell with empty space around it, nothing touching or crossing the cell borders, all on one perfectly plain flat even light grey background, no grid lines, no panels, no ground, no shadows. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

---

## Conifer trunks (photographic, 9:16, one per sheet)

`TRUNK(what)`: one slender living trunk leaving the top, roots ending at the bottom with nothing around them. Every
trunk in the library today is broadleaf; these give the `spruce hollow` demo its own forest. One per sheet, not
five in a row: five on a 1K sheet would be 768 px tall each.

Library entry: `'trunk-pine': trunk('A forest of trunks: …', '…what…'),`

### trunk-pine: Scots pine

- what: `a Scots pine whose bark is thick grey-brown plates deeply cracked at the foot and turns thin, flaking and orange-copper higher up, a few streaks of dried resin`

```
Portrait image, aspect ratio 9:16. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. One single tall slender living tree trunk seen from a few metres away, exact side view at eye level: a Scots pine whose bark is thick grey-brown plates deeply cracked at the foot and turns thin, flaking and orange-copper higher up, a few streaks of dried resin. About four metres of the trunk are in view: it is narrow, about a sixth as wide as the image is tall, with wide plain background on both sides. It rises from gently flaring, rounded living roots at the bottom edge of the image and continues straight out of the top edge of the image: no crown, no leaves, no side branches. The roots are whole and alive, not broken or splintered, and end at the bottom edge: no ground, no soil, no moss carpet, no lichen, no fallen leaves around them, the plain grey continues around them down to the bottom edge. Plain flat even light grey background, no shadow. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### trunk-spruce: Norway spruce

- what: `a Norway spruce with thin reddish-brown bark in small round scales, streaks of white resin running down from old wounds, patches of grey-green lichen`

```
Portrait image, aspect ratio 9:16. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. One single tall slender living tree trunk seen from a few metres away, exact side view at eye level: a Norway spruce with thin reddish-brown bark in small round scales, streaks of white resin running down from old wounds, patches of grey-green lichen. About four metres of the trunk are in view: it is narrow, about a sixth as wide as the image is tall, with wide plain background on both sides. It rises from gently flaring, rounded living roots at the bottom edge of the image and continues straight out of the top edge of the image: no crown, no leaves, no side branches. The roots are whole and alive, not broken or splintered, and end at the bottom edge: no ground, no soil, no moss carpet, no lichen, no fallen leaves around them, the plain grey continues around them down to the bottom edge. Plain flat even light grey background, no shadow. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### trunk-fir: silver fir

- what: `a silver fir with smooth pale silver-grey bark, small raised resin blisters, fine cracks only near its foot, a little green algae on one side`

```
Portrait image, aspect ratio 9:16. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. One single tall slender living tree trunk seen from a few metres away, exact side view at eye level: a silver fir with smooth pale silver-grey bark, small raised resin blisters, fine cracks only near its foot, a little green algae on one side. About four metres of the trunk are in view: it is narrow, about a sixth as wide as the image is tall, with wide plain background on both sides. It rises from gently flaring, rounded living roots at the bottom edge of the image and continues straight out of the top edge of the image: no crown, no leaves, no side branches. The roots are whole and alive, not broken or splintered, and end at the bottom edge: no ground, no soil, no moss carpet, no lichen, no fallen leaves around them, the plain grey continues around them down to the bottom edge. Plain flat even light grey background, no shadow. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### trunk-larch: European larch

- what: `a European larch with thick, deeply fissured reddish-brown bark in long vertical plates, pink-red in the cracks, tufts of pale beard lichen`

```
Portrait image, aspect ratio 9:16. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. One single tall slender living tree trunk seen from a few metres away, exact side view at eye level: a European larch with thick, deeply fissured reddish-brown bark in long vertical plates, pink-red in the cracks, tufts of pale beard lichen. About four metres of the trunk are in view: it is narrow, about a sixth as wide as the image is tall, with wide plain background on both sides. It rises from gently flaring, rounded living roots at the bottom edge of the image and continues straight out of the top edge of the image: no crown, no leaves, no side branches. The roots are whole and alive, not broken or splintered, and end at the bottom edge: no ground, no soil, no moss carpet, no lichen, no fallen leaves around them, the plain grey continues around them down to the bottom edge. Plain flat even light grey background, no shadow. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### trunk-pine-old: a pine with a resin wound

- what: `an old Scots pine with a long healed wound oozing amber resin down its grey-brown plated bark, a round woodpecker hole above it, the bark turning orange higher up`

```
Portrait image, aspect ratio 9:16. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. One single tall slender living tree trunk seen from a few metres away, exact side view at eye level: an old Scots pine with a long healed wound oozing amber resin down its grey-brown plated bark, a round woodpecker hole above it, the bark turning orange higher up. About four metres of the trunk are in view: it is narrow, about a sixth as wide as the image is tall, with wide plain background on both sides. It rises from gently flaring, rounded living roots at the bottom edge of the image and continues straight out of the top edge of the image: no crown, no leaves, no side branches. The roots are whole and alive, not broken or splintered, and end at the bottom edge: no ground, no soil, no moss carpet, no lichen, no fallen leaves around them, the plain grey continues around them down to the bottom edge. Plain flat even light grey background, no shadow. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

---

## Conifer canopy edges (photographic, 16:9, one strip)

`CANOPY(leaves)`: the leaf cover's lower edge, hanging from above, cut from the bottom up as a ribbon. The four
today are broadleaf (birch, oak, beech, maple). For `leaf`, measure a typical needle's length in source pixels by
eye, as was done for the leaves (`LEAF_CM` would gain pine 6, spruce 2, fir 2.5, larch 3).

Library entry:

```ts
'canopy-spruce': {
  why: 'The leaf cover over the tree tops: its lower edge, spruce.',
  type: 'canopy',
  prompt: CANOPY('…leaves…'),
  aspect: '16:9',
  grid: [1, 1],
  res: '2K',
  leaf: [{ cm: LEAF_CM.spruce, px: 0 /* measure */ }],
},
```

### canopy-spruce

- leaves: `dense dark green spruce sprays with short stiff needles all around the twigs, the side shoots hanging down in long fringes like curtains, a few long brown cones hanging from the tips`

```
Wide landscape image, aspect ratio 16:9. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. The lower edge of a dense canopy of tree foliage, seen from the side and a little from below, spanning the full width edge to edge: dense dark green spruce sprays with short stiff needles all around the twigs, the side shoots hanging down in long fringes like curtains, a few long brown cones hanging from the tips. The dense leaf mass fills the top edge of the image completely, with no gaps along the top; its lower edge hangs down irregularly in sprays of leaves on thin twigs and single dangling leaves, reaching about two thirds of the way down. No trunks, no thick branches, no sky, no light shining through. Seamlessly tileable left and right edges. Below the leaves and in every gap between them a perfectly plain flat even light grey background, down to the bottom edge. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### canopy-pine

- leaves: `tufts of long blue-green pine needles in pairs, bundled like brushes at the ends of thin twigs, loose clumps with gaps of grey between them, a few small grey-brown pine cones`

```
Wide landscape image, aspect ratio 16:9. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. The lower edge of a dense canopy of tree foliage, seen from the side and a little from below, spanning the full width edge to edge: tufts of long blue-green pine needles in pairs, bundled like brushes at the ends of thin twigs, loose clumps with gaps of grey between them, a few small grey-brown pine cones. The dense leaf mass fills the top edge of the image completely, with no gaps along the top; its lower edge hangs down irregularly in sprays of leaves on thin twigs and single dangling leaves, reaching about two thirds of the way down. No trunks, no thick branches, no sky, no light shining through. Seamlessly tileable left and right edges. Below the leaves and in every gap between them a perfectly plain flat even light grey background, down to the bottom edge. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### canopy-fir

- leaves: `flat sprays of soft glossy dark green fir needles in two neat rows along each twig, silvery white underneath, layered like overlapping fans`

```
Wide landscape image, aspect ratio 16:9. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. The lower edge of a dense canopy of tree foliage, seen from the side and a little from below, spanning the full width edge to edge: flat sprays of soft glossy dark green fir needles in two neat rows along each twig, silvery white underneath, layered like overlapping fans. The dense leaf mass fills the top edge of the image completely, with no gaps along the top; its lower edge hangs down irregularly in sprays of leaves on thin twigs and single dangling leaves, reaching about two thirds of the way down. No trunks, no thick branches, no sky, no light shining through. Seamlessly tileable left and right edges. Below the leaves and in every gap between them a perfectly plain flat even light grey background, down to the bottom edge. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

### canopy-larch

- leaves: `soft bright green larch needles in small rosette tufts along thin drooping twigs that hang down in long loose curtains, a few small upright cones on the twigs`

```
Wide landscape image, aspect ratio 16:9. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. The lower edge of a dense canopy of tree foliage, seen from the side and a little from below, spanning the full width edge to edge: soft bright green larch needles in small rosette tufts along thin drooping twigs that hang down in long loose curtains, a few small upright cones on the twigs. The dense leaf mass fills the top edge of the image completely, with no gaps along the top; its lower edge hangs down irregularly in sprays of leaves on thin twigs and single dangling leaves, reaching about two thirds of the way down. No trunks, no thick branches, no sky, no light shining through. Seamlessly tileable left and right edges. Below the leaves and in every gap between them a perfectly plain flat even light grey background, down to the bottom edge. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

## Conifer leaf fill (photographic, 1:1, 2 × 2 tiles)

The `leaves` sheet for conifers: the leaf cover's body above the edges, one tile per tree in the same order as the
strips (spruce, pine, fir, larch). Library entry like `leaves` (`type: 'leaf-fill'`, `grid: [2, 2]`, a `leaf` per
tile); name it `needles`.

```
Square image, aspect ratio 1:1. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. Four square textures of dense conifer foliage, looking up into the lower crown from below at a slant, as a 2 by 2 grid separated by thin pure white lines, each filling its square completely with overlapping needled twigs in several layers at different angles and depths, the deeper layers in darker shade, no sky, no trunks, no branches thicker than a thin twig, evenly lit, no light shining through the needles. The twigs scattered evenly at their real size, about 60 cm of foliage per square: no twig, cone or cluster in the centre stands out, nothing radiates from the middle. One kind of tree per square: short stiff dark green spruce needles all around the twigs, long blue-green pine needles in brush-like tufts, flat glossy fir sprays with silvery undersides, soft bright green larch needle rosettes. Each texture seamlessly tileable. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```

## Conifer ground strip (photographic, 16:9)

`STRIP(top)` on the same soil as the other strips: the floor of a spruce hollow. Library entry:
`'ground-strip-needles': { why: '…', type: 'ribbon', prompt: STRIP('…'), aspect: '16:9', grid: [1, 1] }`.

- top: `a carpet of fallen brown spruce and pine needles with low cushions of moss poking through, a few small cones and thin twigs`

```
Wide landscape image, aspect ratio 16:9. Photorealistic macro photographs with a slightly surreal storybook mood, a wild old forest: thick green moss, pale lichen. Soft even overcast daylight from above, neutral white balance, no colour cast, no warm or golden light, nothing glowing. A long horizontal slice of forest floor seen exactly from the side, spanning the full width edge to edge: on top a carpet of fallen brown spruce and pine needles with low cushions of moss poking through, a few small cones and thin twigs, below it an even band of dark brown crumbly forest humus with small grey and brown stones and tiny bits of leaf litter, no roots, no root hairs, no white threads, reaching down to the bottom edge of the image. Seamlessly tileable left and right edges. Above the moss a perfectly plain flat even light grey background. No captions, no names, no labels, no words, no numbers, no text of any kind anywhere.
```
