# MYCELIUM_ — the forest floor

[← back to the README](../../../README.md) · [← KEYMASH_](../keymash/README.md) · [← PETRI_](../petri/README.md) · [← COOKIE_](../cookie/README.md)

MYCELIUM_ is the forest floor seen from the side, drawn from photographs: moss on top, the soil below it cut open
like a trench wall, and through it the trees' roots and the mycelium living on them. The whole text is read at once:
it seeds the forest (the same text always grows the same forest, and any text grows one), and its words and emoji,
English or German, set the time of day, the weather and the season. Then the forest lives on by itself: the
mycelium grows, mushrooms come up, the camera tells the story, and the forest moves on to the next.

## Cheat sheet

The book button in the header shows these cards in the app; tap one to add its snippet as a new line. The pictures
are real frames of the snippets, rendered by `bun scripts/sheet.ts`. The key bar has their emoji: 🌙 🌅 🌇 ☀️ ☁️ 🌫️ 🌧️ ⛈️
❄️ 🌸 🍂 🎄.

<!-- sheet:start (bun scripts/sheet.ts writes this table) -->
<table>
<tr>
<td width="33%"><img src="sheet/night.webp" alt=""><br><b>Night</b> <code>moonlit night 🌙</code></td>
<td width="33%"><img src="sheet/dusk.webp" alt=""><br><b>Dusk</b> <code>dusk 🌇</code></td>
<td width="33%"><img src="sheet/morning.webp" alt=""><br><b>Morning</b> <code>morning 🌅</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/sun.webp" alt=""><br><b>Sun</b> <code>sunny glade ☀️</code></td>
<td width="33%"><img src="sheet/cloud.webp" alt=""><br><b>Clouds</b> <code>grey clouds ☁️</code></td>
<td width="33%"><img src="sheet/fog.webp" alt=""><br><b>Fog</b> <code>fog 🌫️</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/rain.webp" alt=""><br><b>Rain</b> <code>rain 🌧️</code></td>
<td width="33%"><img src="sheet/storm.webp" alt=""><br><b>Storm</b> <code>thunderstorm ⛈️</code></td>
<td width="33%"><img src="sheet/snow.webp" alt=""><br><b>Snow</b> <code>snow ❄️</code></td>
</tr>
<tr>
<td width="33%"><img src="sheet/spring.webp" alt=""><br><b>Spring</b> <code>spring 🌸</code></td>
<td width="33%"><img src="sheet/autumn.webp" alt=""><br><b>Autumn</b> <code>autumn 🍂</code></td>
<td width="33%"><img src="sheet/christmas.webp" alt=""><br><b>Christmas</b> <code>snowy christmas 🎄</code></td>
</tr>
</table>
<!-- sheet:end -->

## The words

`lexicon.ts` finds them, English and German, anywhere in the text; `readClimate` settles conflicts.

- **Time of day**: night, dusk, morning or noon, the one named most often (a tie goes to the darker); otherwise an
  afternoon. By night the light is the moon's, and sun words only keep the sky clear.
- **Season**: a season word picks it (the most named; a tie goes to the later one in the year). Spring is fresh
  summer green. Otherwise snow, cold or Christmas bring winter, else the forest's own season: summer about half
  the time, autumn four times in ten, otherwise winter's dry leaves.
- **Weather**: rain, snow or a storm, one kind at a time, the harder the more it is named. Snow when snow is named
  or it is winter (a cold summer rains; a winter storm snows). A storm falls hardest and gusts. Any weather word
  clouds the sky ("sunny with showers" is a showery day). Fog words lie fog, even with "clear" named. The morning
  brings mist unless clear, sun or noon is named.
- **Christmas** (Christmas, Xmas, Yule, Weihnachten, Advent, Nikolaus, Santa, Tannenbaum, 🎄 🎅 🤶 🎁): winter, and
  while the year is in winter the piano plays carols.

A text naming none of these is a calm, dry afternoon in the forest's season.

## The forest

- **The floor**: a curve of three swells and four mounds or hollows, its moss 0.6–1.45 times as thick as photographed,
  the soil below it in horizons (leafy humus, dark humus, plain soil, stones) whose borders rise and dip in tongues
  and pockets. Behind it a mossy hill of rounded cushions, big and small, nestling into each other.
- **The trees**: 5–8 trunks across the 10 m world, from fourteen photographed ones (beeches, hornbeams, an oak, a
  chestnut, a sycamore, an ash, a lime, a cherry, an alder), none repeating within seven trees. Each is mirrored,
  leaning, scaled, stretched, its bark graded and patched, its moss climbing in cushions of its own. Every other
  tree stands further back, smaller and fading into the air.
- **The canopy**: over each trunk six hanging pieces and in half the crowns a lobe low toward a neighbour, only their
  undersides showing (the view never goes above the trees); lopsided, wobbling, some in front of the trunk and some
  behind it. Each tree wears its own kind of leaves (birch, oak, beech or maple, never its left neighbour's) in a shade
  of its own, turning with the season each kind its own way and time (birch yellow to gold, oak olive to russet, beech
  yellow-orange to copper, maple orange to red), each tree a little ahead of or behind its kind. The tips of the
  hanging leaves sway in the wind.
- **The far woods**: behind the hill five rows of trees, further and further back, panning slower, blurred and fading
  into the sky, mist lying on their floors. Each row is a forest still to come: the nearest is the next one the
  forest moves on to, standing on the floor it will stand on.
- **What lies buried**: 7–11 treasures (a chest of coins, pots, an amphora, a sword, a helmet, a crown, a lantern;
  raw gems: an amethyst geode, a ruby, an emerald, quartz, opal, lapis…) and about 150 stones and pebbles, at their
  real sizes, stained with soil in a halo of disturbed earth, none overlapping. Now and then a gem glints; any
  treasure glints when the camera comes to rest on it, and again with the piano's strong chords.
- **The roots**: six to nine main roots from each trunk's foot, the outer ones flaring out level, the middle ones
  diving; wandering, drooping, forking into rootlets, sliding around stones and treasure, down to about 3 m. Each is
  drawn in its own tree's bark, there whole from the start.
- **The mycelium**: a mycorrhizal net living on the roots, and the forest's story. Two to four spores land one after
  another just under the moss, each digging a slow strand down to the nearest root. From there the fungus runs along
  the tree's roots, through the trunk, out along the others and over to the neighbours; it sheathes the tips of each
  tree's fine roots in pale threads, and from each tip a strand wanders into the soil, forking and fusing into a net.
  Between neighbouring trees two thicker cords grow toward each other and meet: a link carrying sap-gold beads from
  the bigger tree to the smaller. A few loose strands wander down to about 4 m. Every point grows at the second the
  spread reaches it, so the net grows out from where the spores landed, its tips round, glowing a cold foxfire, beads
  of light running along it with the music. The net grows for about 34–48 s.
- **Mushrooms**: where the net comes up under the moss, light builds up along its cord, beads running up ever faster,
  and a troop of one kind pushes up through the moss: fly agaric, porcini, parasol, shaggy ink caps, bonnets, white
  mycena, amethyst deceivers, chanterelles, and now and then, in a few forests, a made-up one (a corkscrew that uncoils,
  one whose eye opens, a jellyfish trailing threads, a pagoda, a skull, a unicorn's horn). Most fruit in autumn, half
  in summer, a few in winter, and every forest has two troops at least. Each mushroom grows over 9 s, stands
  25–45 s, rots over 7 s and sinks into the moss; a while later the next comes up beside it. They are painted rather than photographed, and left so.
- **The undergrowth**: clumps out of the moss every 75–170 cm, each of one kind (ferns, grasses and rushes, bilberry,
  bramble, heather, holly, a young spruce, a mossy stump, a seedling, wood sorrel, anemone…), a few smaller on the
  hill. They sway as their kind does, brown with the season (berries and flowers keep their colour), and the summer
  ones are gone in winter.
- **Falling leaves**: now and then a leaf lets go of a crown's lower pieces and comes down on the wind, swinging like
  a pendulum or tumbling; under a maple a seed spins. A few in summer, a flurry in autumn, the last dry ones in winter,
  none in snow; a gust shakes more loose, rain knocks them down faster. Some pass close to the eye, big and out of
  focus. They settle into the moss, lie a while and sink away. Over the far woods leaves fall too, on through a
  journey.

The weather as it shows:

- **Night**: a deep blue sky with the crowns against it, the moon's dim blue-grey light draining the colours, the
  soil's cut face in shadow, so the mycelium shines: its foxfire brightens and spills onto the soil. On warm nights
  (late spring through summer, none in rain or snow) about fifty fireflies drift between the trunks, each flashing
  on its own beat. Dusk, morning and dawn have their own light.
- **Rain**: the sky clouds over grey and cool, the light dims and softens. Streaks fall far off between the trunks,
  behind the trees into the moss, and the nearest in front of everything, in curtains slanted by the wind, fewer under
  the crowns. Drops drip from the leaves and splash on the moss. Everything is wet: darker, deeper in colour, the bark
  glistening where the water runs, drops twinkling, the soil soaked from the top down.
- **Snow**: a pale, flat, bluish light. Flakes drift at several distances, from hazy specks behind the trees to soft
  blurs in front of the eye. The snow piles up: a pack about 13 cm deep on the floor, cut by the trench like the soil
  (its layers, crusts and depth hoar showing), the moss's tips poking up through its bottom; the hill snowed over;
  drifts at the trunks' feet; snow on what faces up. The far woods lie in snow too.
- **Fog**: three veils lying on the floor, pouring into its hollows, 35–55 cm high banks billowing at their tops,
  carried by the wind, lit by what the canopy lets through; the air itself pales. The far rows sink into the same
  mist.
- **Sun**: shafts slanting through the canopy's gaps, dust twinkling in them, and flecks of sunlight on the moss, the
  bark and the plants, swaying slowly as the leaves stir; white at noon, golden toward evening, none in rain.

With reduced motion nothing moves: the mushrooms stand grown, leaves only lie, rain and snow hang still, fireflies
glow evenly, and the camera stays where it is.

## The camera and the journey

**The story** (`story.ts`). While a forest grows, the camera follows it: close up on a spore, along the hyphae as they
grow, zoomed out over the net as it joins the trees' roots, then up above ground to a mushroom just before it comes
up, staying while it grows. Then one of four finales, picked per forest (the same forest always ends the same way):

- **tour**: from mushroom to mushroom and the plants, each held 6 s, back and forth;
- **trees**: zoomed out wide, from tree to tree;
- **treasure**: under the floor, from one big buried piece to the next, pushing in (only with three to visit);
- **web**: zoomed out over the whole net, drifting, watching its threads answer the piano.

The camera glides from shot to shot on springs (never a cut, never a kink), takes a long way zoomed out, and never
leaves the world. Drag, the wheel or a pinch takes it over (drag pans; the wheel and a pinch zoom about the pointer,
from twice as far to four times as close; a sideways scroll pans) until the next forest.

**The forest moves on** (`director.ts`). Once the mycelium has filled the soil and fruited (for 8 s, and the forest
shown 30 s at least) and the finale has had its while, the camera rises out of the soil, turns to the widest gap
between two trunks and flies through it: the forest grows past and is left behind, every far row comes a row closer
and clears, and the nearest arrives as the next forest. Its trees stood there all along; its roots, soil and moss fade
in with it, the camera comes down into the soil, and only then does its mycelium start to grow. Behind, a new row comes
out of the mist. Nothing in the far woods is swapped while it shows. Each journey moves the year on half a season, so
the leaves and the air turn on the way and eight journeys make a year. While the forest travels, dragging and zooming
wait.

**Editing** goes the same way, a little quicker: half a second after the typing pauses the nearest far row sinks into
the mist, comes out as the edited text's forest, and the journey takes the climate to where that text starts (the day
and the year the shorter way round). With reduced motion the next forest fades in over the old one.

## Climate

`climate.ts` holds the season, the time of day, the sun, the wind and the weather in one place; every feature reacts to
it and none owns a part of it. The words set where it starts; from there it is a simulation of the session's: the day
turns (a day in five minutes), the weather moves from spell to spell (clear, cloudy, foggy, rain or snow, storm; about
every 40 s), rain wets the surfaces and soaks into the soil, snow piles up and melts out of winter. The year moves with
the journeys. A new forest carries the climate over, wetness and snow included.

**Air.** The colours every shader shares (the sky high and low, the light's glow, the key light's tint, the soil's
darkness) are composed every frame from the live climate (`airOf`) in stages: the season's air (summer green-gold,
autumn amber to rust, winter a cool grey, spring summer's a little cooler), the time of day's (the night's deep blue,
dusk's orange glow, the morning paler), cloud, rain and snow (drained toward grey as bright as they are, so a rainy
night stays dark and snow lights the sky), then fog (paler, softer). Nothing of it is baked into a forest.

**Wind.** One field over the whole forest (`wind.ts`, the same formula in `shaders/wind.glsl`): gusts roll through
from upwind every so often, riding a slow swell, faster and more often in a storm. The gust that shakes leaves loose
is the one that sways the crowns, bends the plants, carries the fog, slants the rain and is heard in the leaves.

## Sound

The forest plays music and its own weather. A piano plays calm music composed as it goes, in the manner of quiet
piano records, and under it the wind and the rain are heard as the forest has them. Both follow what the forest is
doing, so they never loop.

- **The piano** is a real one: the Salamander Grand (Yamaha C5) at its three softest strengths, one note every minor
  third from A1 to D#7, the rest pitched from the nearest. A lowpass (the felt) and a made room warm it. 7.9 MB,
  fetched when the mode opens and decoded at half rate.
- **The music** is composed bar by bar from a seed (the text and the slice: the same forest always plays the same
  piece). The left hand breaks open chords, the right plays a tune that comes back varied, the pedal changes with
  each chord, phrases slow at their ends, songs go A A B A. The season picks the mode, the chords, the tempo and how
  lively it is (summer and spring brighter, autumn wistful, winter sparse and high); night makes any season slower,
  lower and softer. A change waits for the next phrase.
- **Christmas**: while a Christmas text's year is in winter, carols: bright major, in 3/4 or 4/4, with the carols' own
  chords and long notes doubled like a bell; about every other song quotes an old carol as its A (Stille Nacht, O
  Tannenbaum, We Wish You a Merry Christmas, Jingle Bells, Deck the Halls: all public domain).
- **The story**: close to the hyphae underground the piano plays softly, it opens up above ground. A mushroom coming
  up in view is heard: the music leans in, and the piano answers as it comes up with its chord rolled up high. On a
  journey the piece plays on to its bar line and a bridge carries it over a chord between the two keys to the next
  piece, which starts as the camera lands.
- **The light**: the hyphae's beads swell with the notes as they are heard, the bass on the thick cords, the tune on
  the fine threads; the growing tips glow and push on with them.
- **The wind** is made from the same wind field that sways the crowns: a low roar, leaves rustling left and right as
  a gust rolls across (green and soft in summer, dry and crisp in autumn), whistles of bare twigs in strong wind, a
  creak in a storm.
- **The rain** is made too, from a drizzle to a downpour without a seam: a hiss of far drops, drops tapping the leaves
  near and far, thuds on the litter, and after the rain single drips from the crowns. Rain and storms take the piano
  back.
- **Crickets** sing on warm nights when the fireflies are out: field crickets chirping each on its own pitch and beat,
  tree crickets trilling lower, slower and lower as the season cools.
- **Where you are**: in the soil the wind, the rain and the crickets come through the earth, dull and quieter; snow
  takes the highs of everything. Mute and stop reach all of it; reduced motion keeps the mushrooms' answers out.

The piano is © Alexander Holm, Salamander Grand Piano V3, licensed CC-BY 3.0
([CREDITS.md](sound/piano/CREDITS.md)), credited in the app under the cheat sheet. The tools behind the sound, and the
lab where every sound was picked: [scripts/sound/README.md](../../../scripts/sound/README.md).

## How it is drawn

WebGL2 on its own canvas, in 2D: a camera panned and zoomed over the world, no perspective. Each frame is drawn into a
target of a pixel per CSS pixel (on a 2× screen stretched exactly 2:1), fewer only where the pixel budget
(`src/ui/budget.ts`) steps down on a slow device, then onto the canvas through a gentle contrast curve, vignette
and grain.

- **Slices.** What is drawn is one or more slices of forest (`slice.ts`): everything built from one text and slice
  number, with its own clock, disposed as a whole. A slice shows one ground all its life; another forest is always a
  journey to another slice. The renderer (`render.ts`) keeps what slices share: the camera, the programs, the
  pictures, the one climate.
- **Layers and anchors.** Every feature is a layer drawn at named anchors in painter's order: `sky`, `far`, `ridge`,
  `floor.back`, `ground`, `soil.voids`, `soil.roots`, `soil.fungi`, `air.back`, then per tree from the back its crown
  pieces behind it, `tree.behind`, `tree.trunk`, `tree.front` and its other pieces, then `floor.front`, `soil.front`,
  `air.front`. Depth comes from that order.
- **Light.** Every surface gets its light in one place, `lit()` in `env.glsl`: the air's tint, the canopy's shade, and
  in a program's weather variant the night, the wet and the snow; then the sun flecks. A calm forest draws with
  programs compiled without the weather, so it costs nothing and its pictures stay byte-identical.
- **The canopy** goes first, opaque, front to back, writing depth; its shade is baked once per forest (and as the sun
  moves) into a shade map every layer reads with one lookup.
- **Ribbons.** Roots and hyphae are lines through the soil, turned into meshes by one builder (`ribbon.ts`), laid on
  the floor's curve, mitred at bends, grown in by path length.

| layer | what |
| --- | --- |
| sky | the climate's air, a glow where the light comes from, a mist band along the furthest far floor; worked out small, shown full screen |
| far woods | five rows of trees on their own floors, blurred and fogged by depth, mist in their banks, coming closer on a journey |
| ridge | the mossy hill behind the floor |
| fog | the ground fog's three veils |
| growth | the plants (`floor.back`) and the mushrooms standing in the moss (`floor.front`), bent by the wind |
| ground | the floor's strip (moss over soil) laid along the curve, the soil horizons below it |
| roots | every root's soft shadow, then its bark, tree by tree |
| mycelium | the net's threads, glow and beads, growing on the slice's clock |
| trees | the trunks, the moss and the floor climbing their feet |
| crown | the canopy pieces in their kind of leaves and season |
| buried | treasure and stones: halo, shadow, picture, glints |
| fireflies | at night, nearer than every leaf |
| fall | the falling and lying leaves, and the far woods' falling leaves |
| rays | the sun shafts and the far beams |
| rain | far streaks, streaks into the moss, drips, veil, the nearest streaks and splashes |
| snow | far, middle and near flakes, the packs on the floor and the hill |

- **The strip** (`assets/tex-ground.webp`, moss over soil) is laid along the curve by arc length, cut into cells (a 1D
  Voronoi) each showing its own stretch, mirrored half the time, neighbours meeting in a height blend: the taller tuft
  wins and stays whole. Its moss part stretches with the moss's thickness, its soil keeps its scale.
- **The soil** is four soil textures hex-tiled, each hex vertex picking its horizon by its depth bent by noise; the
  strip's bottom hands over to it in a height blend along a line that frays into blotches.
- **The hill** is a second strip's moss band along its curve over a hex-tiled moss carpet.
- Colours are premultiplied throughout, so mipmaps don't bleed transparent texels into the moss's edges.

## Debugging

In dev builds (`bun run dev`) a flask button in the stage's corner opens the debug menu: a weather to pick, the
climate's sliders (each pins its value over the text's until reset), the clocks, the wind's scale, every layer kind
on or off, the wireframe (each draw's edges in a colour per shader, with a legend of triangle counts), a journey now
(also Space), and the live climate read out. A production build never loads it.

**C** freezes the frame for a capture: drag a region over what is wrong (or none: the whole frame), write a note,
Enter saves, Esc goes on. The dev server writes `debug/captures/<when>-<note>/` (git-ignored; `LATEST` names the
newest): `frame.png`, the whole frame as drawn, carrying the forest's whole state and notes on what was going on in a
text chunk; `marked.jpg` with the region drawn on it; `region.png`; and the region with each layer that draws there
left out in turn (`without-<layer>.jpg`). `bun scripts/capture.ts` prints what a capture says (the note, the text,
the camera, the climate, the journey, the last frames' timing, the page's errors, the commit and its uncommitted
diff); `--repro` sets the same forest up in headless Chromium and draws the frame again beside the original, and
`--steps` plays it on from there.

## Assets

`assets/` is the forest library as `scripts/forest/matte/pack.py` packs it (atlases, textures, `manifest.json`), the
plants' atlas cleaned by `matte/clean.py`; see [scripts/forest/README.md](../../../scripts/forest/README.md). Only what
the scene uses is bundled (`assets.ts`: ground strips, moss carpets, soils, the buried things', plants' and mushrooms'
atlases, the four kinds of leaves; about 4.1 MB), fetched when the mode's code loads. Trees come one per page with a
relief page beside it (normal and depth), so a forest fetches only its own trunks and its far woods' (about 0.3 MB
each), at RUN, and an edit's new trunks before its journey.
