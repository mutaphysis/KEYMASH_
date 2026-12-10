// MYCELIUM_'s shaders, one GLSL piece per file, put together by src/engine/shaders.ts (#include, #line, parallel
// compile, hot relink in dev). PROGRAMS pairs the stages.
import { CROWN_OPAQUE, CROWN_PIECES } from '../crown';
import { FAR_BACK, FAR_RAG, FAR_SOFT } from '../far';
import { RISES } from '../hyphae';
import { TREASURE_MAX } from '../buried';
import { WIND_DEFINES } from '../wind';
import { shaders } from '../../../engine/shaders';
import type { ProgramTable } from '../../../engine/shaders';
import type { Program } from '../../../engine/gl';

/** ahead of every stage: crown.ts's array length, the share render.ts cuts the canopy's meshes at, the far floors'
 * shape (far.ts: how far their tops dip and soften, and the furthest row's depth, where the
 * sky's mist lies), how many places a net comes up at most (hyphae.ts), how many treasures a ground holds (buried.ts), and the wind's tuning (wind.ts), so wind.glsl
 * and wind.ts blow the same wind */
const HEAD = [
  '#version 300 es',
  'precision highp float;',
  'precision highp int;',
  `#define CROWN_PIECES ${CROWN_PIECES}`,
  `#define CROWN_OPAQUE ${CROWN_OPAQUE.toFixed(4)}`,
  `#define FAR_RAG ${FAR_RAG.toFixed(1)}`,
  `#define FAR_SOFT ${FAR_SOFT.toFixed(1)}`,
  `#define FAR_BACK ${FAR_BACK.toFixed(2)}`,
  `#define HYPHA_RISES ${RISES}`,
  `#define TREASURE_MAX ${TREASURE_MAX}`,
  ...WIND_DEFINES,
];

/** the programs that light surfaces, calm or not: their fragment stage builds a Surface and calls lit() (env.glsl) */
const LIT = {
  // layers; the far trunks light their bark as the forest does once their row comes close (far.frag)
  far: ['far.vert', 'far.frag'],
  ridge: ['ridge.vert', 'ridge.frag'],
  growth: ['growth.vert', 'growth.frag'],
  ground: ['ground.vert', 'ground.frag'],
  tree: ['tree.vert', 'tree.frag'],
  buried: ['buried.vert', 'buried.frag'],
  // the trees' roots (shadow and bark) and the mycelium on them
  roots: ['roots.vert', 'roots.frag'],
  hyphae: ['hyphae.vert', 'hyphae.frag'],
  // and their light, added over every thread: no lit(), but its night glow and spill are the WEATHER twin's
  hyphaeGlow: ['hyphae.vert', 'hyphae.frag', 'GLOW'],
  // slice.ts: a canopy piece's body, and its fringe of hanging leaves cut out at their edges
  crown: ['crown.vert', 'crown.frag'],
  crownFringe: ['crown.vert', 'crown.frag', 'CUTOUT'],
  // falling leaves, one instance each, its quad built in fall.vert (layers/fall.ts)
  fall: ['fall.vert', 'fall.frag'],
} satisfies ProgramTable;
type Lit = keyof typeof LIT;

/** each lit program again with WEATHER: lit() with the weather's terms compiled in. A frame draws with these while the
 * climate brings any weather (withWeather), so a calm forest runs none of their code: it costs nothing, and its
 * pictures stay what they were to the bit (env.glsl, lit()) */
const WEATHER = {} as { [K in Lit as `${K}Weather`]: readonly [string, string, ...string[]] };
for (const k of Object.keys(LIT) as Lit[]) {
  const [vs, fs, ...defines] = LIT[k];
  WEATHER[`${k}Weather`] = [vs, fs, ...defines, 'WEATHER'];
}

/** each program: its vertex stage, its fragment stage, what else it #defines. A layer's (layers/*.ts) are named after
 * it; a new layer adds its own. A lit fragment stage includes env.glsl for the climate, and goes into LIT */
const PROGRAMS = {
  // layers
  // the sky, worked out small, then shown full screen; the far woods (the forest's trunk pictures in rows further
  // back, fogged and blurred by depth, each row on a floor of its own) fade into it
  sky: ['screen.vert', 'sky.frag'],
  skyShow: ['screen.vert', 'skyshow.frag'],
  farFloor: ['farfloor.vert', 'farfloor.frag'],
  ...LIT,
  ...WEATHER,
  // the snow lying on the floor, and on the hill (layers/snow.ts): lit, but only ever with the weather, since it lies
  // only while there is a pack, and a pack makes the frame weathered (climate.ts)
  snowpack: ['snowpack.vert', 'snowpack.frag', 'WEATHER'],
  snowHill: ['snowpack.vert', 'snowpack.frag', 'HILL', 'WEATHER'],
  // the ground fog: a band of the view per veil, at its depth (layers/fog.ts VEILS)
  fog: ['fog.vert', 'fog.frag'],
  // rain: far streaks behind everything; the rest at air.back, air.front and through a journey (layers/rain.ts)
  rainFar: ['screen.vert', 'rain.frag', 'FAR'],
  rain: ['screen.vert', 'rain.frag'],
  // falling snow: far flakes behind everything; the rest at air.back, air.front and through a journey
  flakesFar: ['screen.vert', 'flakes.frag', 'FAR'],
  flakes: ['screen.vert', 'flakes.frag'],
  // sun shafts through the canopy, behind every leaf and trunk (layers/rays.ts)
  rays: ['screen.vert', 'rays.frag'],
  // and far beams in the far woods' air, over the far rows: parallax, and on through a journey
  raysFar: ['screen.vert', 'rays.frag', 'FAR'],
  // falling leaves with no forest under them: over the far rows (FAR), and through a journey (layers/fall.ts)
  fallFar: ['screen.vert', 'fallfar.frag', 'FAR'],
  fallJourney: ['screen.vert', 'fallfar.frag'],
  // fireflies by night, six vertices a fly, no buffers (layers/fireflies.ts)
  firefly: ['firefly.vert', 'firefly.frag'],
  // slice.ts: bakes a layer of the shade map (full screen over the world)
  shade: ['screen.vert', 'shade.frag'],
  // layers/ground.ts: bakes the soil horizons' bend per hex vertex, once per ground (soil.glsl soilBend)
  soilBend: ['screen.vert', 'soilbend.frag'],
  // render.ts: a part of a slice laid over the picture with its opacity
  fade: ['screen.vert', 'fade.frag'],
  // render.ts
  post: ['screen.vert', 'post.frag'],
  // debug: mesh edges, the far trees' and floors' edges (placed by their rows' depth), the fog veils' bands, the
  // fireflies' quads, the falling leaves' quads, and the full-screen triangle's edges, flat colour
  wire: ['wire.vert', 'wire.frag'],
  wireFar: ['far.vert', 'wire.frag'],
  wireFarFloor: ['farfloor.vert', 'wire.frag'],
  wireFog: ['fog.vert', 'wire.frag'],
  wireFly: ['firefly.vert', 'wire.frag'],
  wireFall: ['fall.vert', 'wire.frag'],
  wireScreen: ['screen.vert', 'wire.frag'],
} satisfies ProgramTable;

export type Programs = Record<keyof typeof PROGRAMS, Program>;

/** `p` with every lit program swapped for its WEATHER variant: what a frame draws with while the climate brings any
 * weather (climate.ts, weathered). The same Program objects: a hot relink reaches both tables */
export function withWeather(p: Programs): Programs {
  const w = { ...p };
  for (const k of Object.keys(LIT) as Lit[]) w[k] = p[`${k}Weather`];
  return w;
}

/** sources(): every program's stages (the perf harness names its draws by them); programs(gl, onSwap) */
export const { sources, programs } = shaders({
  mode: 'mycelium',
  files: import.meta.glob<string>('./*.{glsl,vert,frag}', { eager: true, query: '?raw', import: 'default' }),
  head: HEAD,
  programs: PROGRAMS,
  hot: import.meta.hot,
  url: import.meta.url,
});

// literally import.meta.hot.accept: that is how Vite tells a module takes its own updates
if (import.meta.hot) import.meta.hot.accept();
