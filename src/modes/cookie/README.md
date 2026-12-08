# COOKIE_ — the language

[← back to the README](../../../README.md) · [← PETRI_](../petri/README.md) · [MYCELIUM_ →](../mycelium/README.md)

COOKIE_ is the warm one: the whole text is one recipe. RUN drops the dough, rolls it, cuts it,
bakes it and decorates it; then the cookies are yours to eat, one tap a bite.

## Cheat sheet

The book button in the header shows these cards in the app; tap one to add its snippet as a new line. The pictures are real frames of the snippets, rendered by `bun scripts/sheet.ts`.

<!-- sheet:start (bun scripts/sheet.ts writes this table) -->
<table>
<tr>
<td width="33%"><img src="sheet/man.webp" alt=""><br><b>gingerbread man</b> <code>ginger man :) 1</code></td>
<td width="33%"><img src="sheet/star.webp" alt=""><br><b>star</b> <code>ginger ⭐ 3</code></td>
<td width="33%"><img src="sheet/heart.webp" alt=""><br><b>heart</b> <code>❤️ !! pink 1</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/tree.webp" alt=""><br><b>tree</b> <code>🎄 matcha ! green *** 1</code></td>
<td width="33%"><img src="sheet/bear.webp" alt=""><br><b>bear</b> <code>🐻 cocoa :) 1</code></td>
<td width="33%"><img src="sheet/bell.webp" alt=""><br><b>bell</b> <code>🔔 🍫 °°° 1</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/chips.webp" alt=""><br><b>chips</b> <code>oat round plain .... 1</code></td>
<td width="33%"><img src="sheet/drips.webp" alt=""><br><b>runny icing</b> <code>round !!! blue 1</code></td>
<td width="33%"><img src="sheet/stripes.webp" alt=""><br><b>stripes</b> <code>round 🍫 = white 1</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/sugar.webp" alt=""><br><b>sugar &amp; glitter</b> <code>round ! +++ ✨ 1</code></td>
<td width="33%"><img src="sheet/letters.webp" alt=""><br><b>letters</b> <code>[JOY] 3 ! red round</code></td>
<td width="33%"><img src="sheet/burnt.webp" alt=""><br><b>burnt</b> <code>round plain 250 30 2</code></td>
</tr>
</table>
<!-- sheet:end -->

## The recipe

Words, symbols, emoji and numbers can stand anywhere, on any line. Whatever the text leaves
open is decided by the text itself (its hash), so the same text always bakes the same batch
and any keysmash is a recipe.

| | you write | otherwise |
|---|---|---|
| how many | `1` `2` `3`, `one` `two` `three` | 1–3 from the text |
| dough | `butter` `ginger` `cocoa` `oat` `matcha` | from the first word |
| thickness | `thin` `thick` | more CAPITALS, thicker |
| rise | `flat` `puffy` | held keys (`aaa`) puff it up |
| chocolate chips | `.` (three each), `chips` | none |
| cutter | `round` 🍪, `star` ⭐, `heart` ❤️, `tree` 🎄, `bear` 🐻, `bell` 🔔, `man` 🧍 🕺 (gingerbread man) | from the longest word; gingerbread that would come out round is cut into men |
| turned | `/` and `\` (15° each) | a little |
| size | `tiny` `small` `big` `huge` | longer text, bigger cookies |
| oven | a number from 100: degrees; 4–99: minutes; 🔥 ❄️ ±20° | 160–200°, 9–14 min |
| coating | `icing` 🥛 or any `!`, `chocolate` 🍫, `glaze` 🍯, `plain` | from the text |
| how it flows | `!` thick, `!!` smooth, `!!!` runny; `matte` `glossy` `runny` | from the text |
| colour | `white red pink orange yellow green mint blue purple`, 🍓 🍋 🍊 🥝 🫐 🍇; the second colour named pipes the pattern | from the text |
| pattern | `=` stripes, `~` zigzag, `@` swirl, `%` half dipped, `#` border | plain |
| toppings | `*` sprinkles, `+` sugar, `-` chocolate strands, `°` pearls, 🥥 `coconut`, 🍬 🍭 `candy` (crushed candy cane), `,` ☁️ `powder` (powdered sugar); more symbols, more of it | usually one, now and then two |
| glitter | `^` ✨ | none |
| face | `:` 👀 eyes, `)` smile, `(` frown | none |
| letters | `[JOY]`: up to three, piped on | none |
| on top | 🍒 `cherry`, 🥜 `almond` | nothing |
| message | `"in quotes"` | Season's Greetings |

Hot and long burns: `250 30` comes out black. Up to four toppings at once, three of them
pieces (powdered sugar dusts over the rest); three kinds of pieces, a face or letters thin
them out so the cookie never gets crowded. Chocolate takes `white` (white chocolate) and
`pink` (ruby); every other colour makes it milk chocolate. An uncoated cookie gets its pattern
piped straight on.

## The sequence

The dough ball drops and is rolled out in three passes, the cutters come down, the scrap goes,
chips land, the oven glows while the timer runs (the HUD shows it), the cookies rise and brown,
then the coating pours down from above and spreads, pattern, toppings and the finishing
touches, each only if the recipe has them. A coated cookie gets its chips after the coating,
on top of it, instead of baked in. A swirl is piped from its middle out.
Each stage is announced in big round letters at the top of the stage, and the code view lights up
the words that decide it. At the end the message appears under the cookies: big round letters in
the cookie's colours, hopping a little, with "tap to bite!" under it until the first bite.

The cookies of a batch differ a little in outline and turn, and each bakes up with lumps of its
own; a burnt one is dark all the way through. Flour and dust drift in the light over the tray, and
hot air ripples over the picture while the oven is on. With `prefers-reduced-motion` the camera
stands still, the dough does not bounce, the motes hang still and the oven air does not ripple.

Editing while it runs (split view): a changed recipe sweeps the tray and bakes again from the
start.

## Eating

Tap a cookie to bite a piece off. Bites come from the edge, each one a little different in size
and shape; a tap in the middle bites the nearest edge. Crumbs fall, bounce and stay, on the
cookie or on the tray.
A cookie that is almost gone crumbles. Left alone for ten seconds, the cookies get nibbled away
on their own (a tap puts that off again). When the tray is empty it is swept and three buttons
come up: **make your own** goes back to an empty editor (UNDO brings the recipe back for a few
seconds), **bake again** bakes the same recipe once more, **share** shares a link to it (the play
buttons hide meanwhile: the panel covers them).

## Sound

A small band follows the stages: a tune while the dough is worked, a pad while the oven hums, more
of it for the decoration, a lead joins when it is served. The dough picks the band:

| dough | band |
|---|---|
| butter | music box: plucks, bells, piano |
| ginger | sleigh ride: chiptune, bells, sleigh bells, a little faster |
| cocoa | piano bar: swung piano over a walking bass, chords with sevenths |
| oat | barn dance: plucks and an organ, a light swing |
| matcha | rainy afternoon: slow, piano and chiptune, sevenths |

Hearts and bells waltz (3/4), stars, trees and gingerbread men march (4/4), round cookies and bears
do either.
Key, tempo, chords and tune come from the text, so every recipe hums its own song (the boot text
says which). Every thud, cut, chip, oven tick, sprinkle, bite and crumb has its own sound, and a
burnt batch comes out of the oven to a sad trombone.

## How it is drawn

One raymarched distance field in hand-written WebGL2 (`render.ts`, `shaders/`): soft shadows,
ambient occlusion and procedural materials, no textures. Each cookie's outline, its bites and
its piped letters live in a small distance texture (`shapes.ts`, `Field`). Crumbs and the motes in
the air are instanced on top of it. The scene renders into a smaller target (up to 1.4 million
pixels on a desktop, 300 000 on a touch screen) that steps down by itself when frames take too
long; stretching it over the canvas adds the heat haze and a tilt-shift blur: the band the cookies
sit in stays sharp, the tray beyond blurs like a miniature's.
