// MYCELIUM_'s picture: a side view of the forest floor in WebGL2, panned in x and y. What is drawn is one or more
// slices of forest (slice.ts), each everything built from one Ground: its layers (layer.ts, layers/), its canopy and
// shade map, its clock. Back to front, each through its view of the camera, into a target sized by the pixel budget;
// post finishes it onto the canvas. Within a slice painter's order is also each draw's depth: its canopy, all opaque,
// is drawn first, front to back, writing it, so each pixel is shaded by the nearest leaves only and everything behind
// them is skipped before it is shaded; its layers follow back to front, tested against it:
//   sky      the air behind everything (full screen): the climate's air, a glow where the light comes from, mist
//            on the far floors                                                                 layers/sky.ts
//   far      the far woods: the forest's own trunks in rows further back, fading into the sky  layers/far.ts
//   ridge    a mossy hill behind the floor                                                      layers/ridge.ts
//   fog      ground fog, three veils: in front of the hill, between the trees further back and those in front,
//            over the front moss                                                                layers/fog.ts
//   ground   the moss-and-soil strip along the curve over the soil horizons (one mesh)          layers/ground.ts
//   forest   tree by tree from the back (trees.ts, crown.ts): its crown's pieces behind its trunk, the trunk
//            (layers/trunks.ts), the rest; each piece the canopy strip hanging along a U with the leaf fill for its
//            body, recoloured by the tree's season (the climate's); trees further back smaller and fading into the
//            air. The canopy's shade on itself, the trunks, hill and floor is baked once per slice into its shade map
//   buried   treasure and stones in the soil (buried.ts)                                       layers/buried.ts
//   snow     while it snows: far flakes after the sky, flakes behind the trees and in front of everything;
//            while it lies, a pack over the hill and over the floor in front of the trees     layers/snow.ts
//   rain     while it rains: far streaks after the sky, streaks and drips behind the trees, the nearest streaks and
//            splashes in front of everything; drawn on by the renderer through a journey      layers/rain.ts
//   flies    fireflies on warm nights, nearer than every leaf                                   layers/fireflies.ts
//   post     contrast, vignette, grain
//   wire     debug only (dev builds' wireframe button): every draw's edges, one colour per shader or material
// The canopy and its shade map stay in the slice rather than in a layer: they come before every layer (the depth the
// others are tested against, the shade they read), and the forest's steps that the tree anchors follow are the
// canopy's. This file keeps what slices share: the camera, the budget and targets, the programs, each kind of layer's
// pictures, the climate, post and the wireframe. Shaders live in shaders/, one file per piece.
import type { Assets, Trunk } from './assets';
import { heightAt } from './ground';
import { WORLD } from './ground';
import type { Ground } from './ground';
import { FAR, partOf } from './world';
import type { Stand } from './world';
import { FAR_FRONT, ahead, frontOf, onward, settled as settledWoods } from './far';
import type { FarRow, FarWoods } from './far';
import { forestRow } from './layers/far';
import {
  AIR,
  CLIMATE_RATES,
  MOON,
  airOf,
  climateOf,
  climateWith,
  enterSlice,
  litOf,
  passYear,
  setClock,
  settled,
  stepClimate,
  travelClimate,
} from './climate';
import type { Air, Climate, ClimateChange, ClimateNow, ClimateRates } from './climate';
import { windOf } from './wind';
import { clearTarget, freeTarget, target } from './gl';
import type { Target } from './gl';
import { firstVertex, touched } from '../../engine/gl';
import type { GL } from '../../engine/gl';
import { programs, withWeather } from './shaders';
import { LADDER, PixelBudget } from '../../ui/budget';
import type { LayerKind, PianoLight, RGBA, Shared, View, WireMaterial } from './layer';
import { BEAD_RUN, MEAN_BEAT } from './layer';
import { SkyKind } from './layers/sky';
import { FarKind } from './layers/far';
import { RidgeKind } from './layers/ridge';
import { FogKind } from './layers/fog';
import { GrowthKind } from './layers/growth';
import { GroundKind } from './layers/ground';
import { TrunkKind } from './layers/trunks';
import { BuriedKind } from './layers/buried';
import { RootKind } from './layers/roots';
import { HyphaeKind } from './layers/hyphae';
import { FireflyKind } from './layers/fireflies';
import { RainKind } from './layers/rain';
import { RaysKind } from './layers/rays';
import { SnowKind } from './layers/snow';
import { FallKind } from './layers/fall';
import { Leaves, SHADE_GRID, SHADE_RECT, Slice } from './slice';
import type { Part, SliceState, Stage } from './slice';

const WIRE_POST: RGBA = [1, 0.35, 0.85, 0.9];
/** view units from the top of the stage to the bottom, whatever its size */
export const VIEW_H = 720;
/** where the forest floor sits when the camera is at rest: this share of the view from the top */
const FLOOR_AT = 0.38;
/** a desktop starts at the top of the pixel ladder (a pixel per CSS pixel, however many that is; then
 * src/ui/budget.ts's), a touch screen this many steps down (420k) */
const TOUCH = 4;
/** how far out and in the camera zooms (1: VIEW_H tall) */
const ZOOM = [0.5, 4] as const;
/**
 * The weathers warm() draws a forest in, between them every program a forest may draw with: a calm summer noon (the
 * lit programs without weather, the sun's shafts), an autumn storm at dusk (rain, fog, falling leaves, the weather
 * twins), a clear summer midnight (fireflies), snow falling in winter (flakes, the pack on the floor and the hill).
 */
const WARM: readonly ClimateChange[] = [
  { year: 0, day: 0.5, cold: 0, weather: { cloud: 0, fall: 0, storm: 0, fog: 0, mist: 0 } },
  { year: 2, day: 0.7, cold: 0, weather: { cloud: 0.6, fall: 1, snows: false, storm: 1, fog: 1 } },
  { year: 0, day: 0, cold: 0, weather: { cloud: 0, fall: 0, storm: 0, fog: 0, mist: 0 } },
  { year: 3, day: 0.5, cold: 1, weather: { cloud: 0.8, fall: 1, snows: true, storm: 0, fog: 0 } },
];
/** a warm forest's frames before it is drawn (seconds each): what eases in or falls has come by then */
const WARM_STEPS = 6;
const WARM_DT = 0.25;
/** ms a frame may spend building the slice a journey will add (prepare): a step at least, and a step can be a trunk's
 * upload (3–8 ms), so a frame stays well inside 16.7 ms */
const PREPARE_MS = 3;
/** frames from a prepared slice's build to making the target its journey fades it in with (made on the journey's
 * way, it cost a frame); its layers step on meanwhile, the falling leaves' prewarm a few ms a frame */
const PREPARE_AT = 120;
/** seconds the fade target (a journey's) stays unused before it is freed: a journey fades now and then, not every
 * frame, and making it again cost a frame each time */
const ASIDE_KEEP = 5;

/** what the debug menu (debug.ts) changes: the climate's state over the text's, the simulation's rates (null: the
 * forest's own, CLIMATE_RATES), the wind's breeze and gusts scaled, the kinds of layers not drawn (by id; 'canopy' the canopy) */
export interface Debug {
  climate: ClimateChange | null;
  rates: ClimateRates | null;
  wind: number;
  hidden: Set<string>;
}

/** the renderer as capture/ saves it (ForestRenderer.save) */
export interface RendererState {
  cam: { x: number; y: number };
  zoom: number;
  forward: number;
  time: number;
  piano: PianoLight;
  climate: ClimateNow | null;
  text: Climate | null;
  trip: { text: Climate; from: ClimateNow; to: ClimateNow } | null;
  goal: { text: Climate | null; goal: Climate | null };
  debug: Omit<Debug, 'hidden'> & { hidden: string[] };
  wire: boolean;
  /** the budget's pixels (Infinity: the top rung, a pixel per CSS pixel), the scene target it gave */
  scene: { pixels: number; w: number; h: number };
  /** the stage in CSS pixels, the canvas's pixels per CSS pixel, the canvas */
  size: { w: number; h: number; dpr: number; canvas: [number, number] };
  current: number;
  slices: SliceState[];
}

export class ForestRenderer {
  /** false: no WebGL2 */
  readonly ok: boolean;
  /** settles once the programs are compiled (they compile in the background, frame() draws nothing before);
   * rejects with the ShaderError of one that doesn't */
  ready: Promise<void> = Promise.resolve();
  /** prefers-reduced-motion, read once: every slice's clock has it */
  readonly gentle = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** where the camera looks, in view units; clamped to the world each frame */
  cam = { x: 0, y: 0 };
  /** 1: VIEW_H units tall; pinch or ctrl + wheel changes it */
  zoom = 1;
  /** debug: draw every draw's edges over the picture (dev builds' wireframe button) */
  wire = false;
  /** the slices, in the order they are drawn (back to front: a later one lies over the ones before) */
  readonly slices: Slice[] = [];
  /** the slice shown (the newest): the climate follows its text; the director (director.ts) moves it on */
  current: Slice | null = null;
  /** how far the camera has flown forward on the director's journey (depths: the forest stands at 1): the far woods
   * come closer by it (uForward) */
  forward = 0;

  private cv: HTMLCanvasElement;
  private gl: GL | null;
  private assets: Assets | null = null;
  /** the pictures are textures (upload with a live context) */
  private uploaded = false;
  private W = 1;
  private H = 1;
  /** canvas pixels per CSS pixel (the display's, at most 2) */
  private dpr = 1;
  private budget: PixelBudget;
  /** the scene target, and one for a slice laid over the others with an opacity */
  private scene: Target | null = null;
  private aside: Target | null = null;
  /** seconds since the fade target was last drawn into */
  private asideIdle = 0;
  /** a pixel to draw into where no one sees it (touch) */
  private dot: Target | null = null;
  /** seconds drawn so far: every slice's clock.time */
  private time = 0;
  /** setups counts setup() calls, so a context lost and restored while the programs compiled keeps the newer ones */
  private setups = 0;
  /** the climate's air, refreshed in place each frame (airOf): the shared uniforms hold its arrays */
  private air: Air = {
    skyHigh: [...AIR.skyHigh],
    skyLow: [...AIR.skyLow],
    light: [...AIR.light],
    tint: [...AIR.tint],
    deep: [...AIR.deep],
  };
  /** the piano as light, as it is heard now: the player sets it each frame (sound/), the mycelium's beads swell with
   * it */
  readonly piano: PianoLight = { beat: 0, bands: new Float32Array(3), accent: 0, ahead: 0, mean: MEAN_BEAT, rate: BEAD_RUN, run: 0 };
  /** what the frame's programs share, each taking what it declares (layer.ts, Shared: who fills which) */
  private common: Shared = {
    uCam: new Float32Array(4),
    uForward: 0,
    uReach: 0,
    uSkyHigh: this.air.skyHigh,
    uSkyLow: this.air.skyLow,
    uLight: this.air.light,
    uTint: this.air.tint,
    uDeep: this.air.deep,
    uMoon: MOON,
    uNight: 0,
    uWet: 0,
    uSoak: 0,
    uPack: 0,
    uSunStrength: 1,
    uSunDir: [0, 1],
    uSunWarmth: 0,
    uFog: 0,
    uWindTime: 0,
    uWindDir: 1,
    uWindBreeze: 0,
    uWindGust: 0,
    uWindDrift: 0,
    uDrift: [0, 0],
    uBands: [0, 0, 0],
    uShadeMap: null,
    uRays: [0, 0, 0],
    uFloorShade: [0, 0, 0],
    uFlecks: [1, 0, 1],
    uSky: null,
    uShadeRect: SHADE_RECT,
    uShadeGrid: SHADE_GRID,
    uStrip: null,
    uCellSeed: 0,
    uGroundAt: null,
    uGroundCols: [0, 1],
    uLift: 0,
    uMossV: 0,
    uSoil: null,
    uSoilTile: 1,
    uSoilGain: [1, 1, 1],
    uEarth: [0.3, 0.22, 0.15],
    uMossFill: null,
    uMossTile: 1,
  };
  /** the climate as it is now, one for every slice, stepped toward the current slice's text each frame */
  private climate: ClimateNow | null = null;
  /** the kinds of layers, in the order they draw at one anchor (the fog's veils before the plants and mushrooms that
   * stand in them); the trunks' also keep their textures, which the far woods and the roots' bark use too */
  private trunks = new TrunkKind();
  private ridge = new RidgeKind();
  /** the buried things' atlases, which the falling leaves' sprites lie on too */
  private buried = new BuriedKind();
  private kinds: LayerKind[] = [
    new SkyKind(),
    new FarKind(this.trunks),
    this.ridge,
    // its pack over the hill and the floor before the fog's veils and the mushrooms that stand on it
    new SnowKind(this.ridge),
    new FogKind(),
    new GrowthKind(),
    new GroundKind(this.common),
    new RootKind(this.trunks),
    new HyphaeKind(),
    this.trunks,
    this.buried,
    // falling leaves behind the sun's beams in the air (their light lies over them), before the rain
    new FallKind(this.buried),
    // the sun's beams in the air, before the rain that falls through them
    new RaysKind(),
    new RainKind(),
    new FireflyKind(),
  ];
  /** what the slices share (null without WebGL2) */
  private stage: Stage | null;
  /** the camera as the slices see it before their views */
  private base: View = { x: 0, y: 0, hw: 1, hh: 1, aspect: 1 };
  /** the debug menu's overrides (debug.ts, dev builds only); as they start they change nothing */
  readonly debug: Debug = { climate: null, rates: null, wind: 1, hidden: new Set() };
  /** the climate the frame steps toward: the current text's with the debug menu's overrides, made again only when
   * either changes */
  private goalOf = { change: null as ClimateChange | null, text: null as Climate | null, goal: null as Climate | null };
  /** an edit's journey under way (travel): the text it goes to, the climate as the journey set out, and where the text
   * starts */
  private trip: { text: Climate; from: ClimateNow; to: ClimateNow } | null = null;
  /** what the text asks of the climate: the first forest's, then each edit's (Ground.carried false). A journey's next
   * forest reads the climate going on, a snapshot taken seconds before it takes over: as a goal, with the clocks
   * running, that lies in the past, and the climate (only ever running forward) went round a whole day to reach it */
  private text: Climate | null = null;
  /** warm() has drawn in this context: its pipelines stand */
  private warmed = false;
  /** the slice the next journey will add (prepare): its ground, the slice it follows and that one's far woods then,
   * built a step a frame; addSlice takes it if they still match */
  private coming: { g: Ground; from: Slice; woods: FarWoods | null; slice: Slice; frames: number } | null = null;

  constructor(cv: HTMLCanvasElement) {
    this.cv = cv;
    this.gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: true });
    this.ok = !!this.gl;
    this.budget = this.ladder();
    const gl = this.gl;
    this.stage = gl && {
      gl,
      kinds: this.kinds,
      leaves: new Leaves(),
      common: this.common,
      piano: this.piano,
      gentle: this.gentle,
      p: null,
      pw: null,
      empty: null,
      lost: false,
      hidden: this.debug.hidden,
      touch: (tex) => this.touch(tex),
    };
    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.stage) this.stage.lost = true;
      this.uploaded = false;
      this.drop();
      this.scene = this.aside = this.dot = null;
    });
    cv.addEventListener('webglcontextrestored', () => {
      const s = this.stage!;
      s.lost = false;
      this.setup();
      if (this.assets) this.upload(this.assets);
      for (const sl of this.slices) {
        sl.setup(s.gl);
        sl.build(sl.ground);
      }
    });
    this.setup();
  }

  /** programs and what the kinds share; again after a lost context (the slices then make theirs) */
  private setup(): void {
    const s = this.stage;
    if (!s) return;
    const gl = s.gl;
    // a saved shader file (dev) relinks them in place; the baked shade comes from one of them
    const setup = ++this.setups;
    // flat varyings are the same on all of a primitive's vertices here (per piece, leaf, tree, fly): the first
    // vertex's, as Metal has it, so ANGLE needn't rewrite every such draw's indices
    firstVertex(gl);
    s.p = s.pw = null;
    this.warmed = false;
    const bake = () => this.slices.forEach((sl) => sl.bakeShade());
    this.ready = programs(gl, bake).then((p) => {
      if (setup !== this.setups) return;
      s.p = p;
      s.pw = withWeather(p);
      bake();
    });
    s.empty = gl.createVertexArray();
    for (const k of this.kinds) k.setup(gl);
  }

  /** the pictures as textures: each kind's, and the crowns' leaves */
  upload(a: Assets): void {
    this.assets = a;
    const s = this.stage;
    const gl = s && !s.lost ? s.gl : null;
    for (const k of this.kinds) k.upload(gl, a);
    if (!gl) return;
    s!.leaves.upload(gl, a);
    this.uploaded = true;
  }

  /** trunks as they arrive (assets.ts: fetchTrunks; layers/trunks.ts). A ground may only be set once its trunks are
   * here */
  addTrunks(trunks: Map<number, Trunk>): void {
    this.trunks.addTrunks(trunks);
  }

  /** a new ground (its trunks added already) shown alone, in place of every slice, the climate settled at its text's:
   * the start. Later forests come through the director (addSlice, dropSlice) */
  setGround(g: Ground): void {
    this.drop();
    const s = this.addSlice(g);
    if (!s) return;
    for (const o of this.slices.filter((o) => o !== s)) this.dropSlice(o);
    // with the debug menu's pins, it starts where they are, not at the text's climate easing over to them
    this.text = g.climate;
    this.trip = null;
    this.climate = settled(this.goal(g.climate));
  }

  /** the climate the frame steps toward: `text`'s; with the debug menu's overrides, the climate as it was when they
   * last changed, with them in it (made once per change, so the climate doesn't re-target every frame). Built on the
   * live climate, not the text's: moving one slider leaves the time, the season and the weather where they stand
   * (with the clocks running, the text's lie elsewhere, and the climate went to them) */
  private goal(text: Climate): Climate {
    const m = this.goalOf;
    const change = this.debug.climate;
    if (!change) return text;
    if (m.change !== change || m.text !== text || !m.goal) {
      // a new text (a start, an edit): its own climate with the pins in it; a pin moved: the live one with them
      m.goal = climateWith(m.text === text && this.climate ? climateOf(this.climate) : text, change);
      m.change = change;
      m.text = text;
    }
    return m.goal;
  }

  /**
   * Draws the current forest once in every weather (WARM), whole and as a journey shows it (faded, apart, what keeps
   * falling over it), before the first frame. A browser builds a program's GPU pipeline at its first draw, not at
   * its link: Safari and Firefox stalled 100 ms the first time rain fell. A forest of its own (the same ground) takes
   * the draws, so the one shown, its clock and the climate are as they were; nothing of it reaches the screen while
   * a frame follows in the same task (the player's start). Once per context: its pipelines stay.
   */
  warm(): void {
    const s = this.stage;
    const current = this.current;
    const climate = this.climate;
    if (!s || s.lost || !s.p || !current || !climate || this.warmed) return;
    this.warmed = true;
    const slices = [...this.slices];
    const text = this.text;
    const sl = new Slice(s, current.ground);
    this.slices.splice(0, this.slices.length, sl);
    this.current = sl;
    try {
      for (const change of WARM) {
        const c = (this.climate = settled(climateWith(current.ground.climate, change)));
        for (let i = 0; i < WARM_STEPS; i++) sl.frame(this.time + i * WARM_DT, WARM_DT, c);
        this.frame(0);
        // a journey: the forest apart from its background, faded, the weather it carries over it
        Object.assign(sl.view, { scale: 0.9, opacity: 0.5 });
        this.frame(0);
        Object.assign(sl.view, { scale: 1, opacity: 1 });
      }
    } finally {
      this.slices.splice(0, this.slices.length, ...slices);
      this.current = current;
      this.climate = climate;
      this.text = text;
      sl.dispose();
    }
  }

  /** the debug menu: the climate there at once, as a first forest's is (what lies wet or snowed on included) */
  snapClimate(): void {
    const current = this.current;
    if (current && this.climate) this.climate = settled(this.goal(this.text ?? current.ground.climate));
  }

  /** the debug menu, while the clock runs: the time or the season set straight there, the clock running on from it */
  setClock(day?: number, year?: number): void {
    if (this.climate) setClock(this.climate, day, year);
  }

  /** the debug menu: the climate as it is now (read only) */
  climateNow(): Readonly<ClimateNow> | null {
    return this.climate;
  }

  /** the debug menu: the kinds of layers by id, in drawing order */
  layerIds(): string[] {
    return this.kinds.map((k) => k.id);
  }

  /** an edit's journey (director.ts): the climate `share` of the way to where `text` (the edited text's) starts, from
   * where it was as the journey set out; at 1 it is there, and the text is what the climate follows */
  travel(text: Climate, share: number): void {
    if (!this.climate) return;
    if (this.trip?.text !== text) this.trip = { text, from: structuredClone(this.climate), to: settled(this.goal(text)) };
    this.text = text;
    travelClimate(this.climate, this.trip.from, this.trip.to, share);
    if (share >= 1) this.trip = null;
  }

  /** the climate going on, as the next slice of the forest reads it (world.ts ongoing), `seasons` on: the season it
   * will arrive in (JOURNEY_SEASON). A re-target under way arrives first (enterSlice). Null before anything is shown */
  ongoing(seasons = 0): Climate | null {
    if (!this.climate) return null;
    enterSlice(this.climate);
    return climateOf(this.climate, seasons);
  }

  /** the director, on a journey: the year moves on by `seasons` (its share of JOURNEY_SEASON this frame) */
  passYear(seasons: number): void {
    if (this.climate) passYear(this.climate, seasons);
  }

  /** a new slice for ground `g` (its trunks added already), drawn over the others; it becomes the current one. One
   * that follows `from` on a journey takes over its far woods `onward`, as they will stand once the journey has flown
   * a step (far.ts); its own far woods give only their back row. Null without WebGL2 */
  addSlice(g: Ground, from?: Slice): Slice | null {
    if (!this.stage) return null;
    const c = this.coming;
    let s: Slice;
    if (c && c.g === g && c.from === from && c.woods === from.far.woods && !this.stage.lost) {
      // prepared while the forest grew: what is left of it now
      this.coming = null;
      s = c.slice;
      s.finish();
    } else {
      this.drop();
      s = new Slice(this.stage, onwardOf(g, from));
    }
    this.slices.push(s);
    this.current = s;
    return s;
  }

  /** the slice addSlice(g, from) will add, built from now on a few ms a frame (PREPARE_MS), so the journey that adds
   * it doesn't stop the stage for its meshes, uploads and shade (34 ms in Safari at once). Another one asked for
   * replaces it */
  prepare(g: Ground, from: Slice): void {
    const c = this.coming;
    if (!this.stage || this.stage.lost || (c && c.g === g && c.from === from && c.woods === from.far.woods)) return;
    this.drop();
    this.coming = { g, from, woods: from.far.woods, slice: new Slice(this.stage, onwardOf(g, from), true), frames: 0 };
  }

  /** `tex` sampled once into a pixel of its own, with the fade's program and blending (their pipeline built by warm()):
   * the GPU readies it now, not at the frame that first shows it (Stage.touch) */
  private touch(tex: WebGLTexture): void {
    const s = this.stage;
    if (!s?.p || s.lost) return;
    const gl = s.gl;
    const dot = (this.dot ??= target(gl, 1, 1));
    gl.bindFramebuffer(gl.FRAMEBUFFER, dot.fbo);
    gl.viewport(0, 0, 1, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    s.p.fade.use(null, { uScene: tex, uOpacity: 1 });
    gl.bindVertexArray(s.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** the prepared slice, unused */
  private drop(): void {
    this.coming?.slice.dispose();
    this.coming = null;
  }

  /** ground g's forest (an edit's) in slice s's front far row from now on: what a journey flies to (far.ts ahead) */
  preview(s: Slice, g: Ground): void {
    const far = s.far;
    if (far.woods) far.set(ahead(far.woods, forestRow(g)), this.stage?.gl ?? null);
  }

  /** what the next slice stands on: the forest in slice s's front far row, the same object while that row stands */
  stand(s: Slice): Stand | null {
    const row = s.far.woods?.rows.find((r) => r.depth === FAR_FRONT);
    if (!row) return null;
    let stand = this.stands.get(row);
    if (!stand) {
      stand = frontOf({ rows: [row] }, WORLD.x0, WORLD.x1)!;
      this.stands.set(row, stand);
    }
    return stand;
  }
  private stands = new WeakMap<FarRow, Stand>();

  /** how far slice s's far row at `depth` has sunk into the mist, 0 … 1 */
  mist(s: Slice, depth: number, m: number): void {
    s.far.mist.set(depth, m);
  }

  /** slice s's far woods without the row that came to stand where its forest stands: the journey is over */
  settle(s: Slice): void {
    const far = s.far;
    if (far.woods) far.set(settledWoods(far.woods), this.stage?.gl ?? null);
  }

  /** where the camera rests over x (home) */
  homeY(x: number): number {
    const g = this.current?.ground;
    return (g ? heightAt(g, x) : 0) + this.viewH * (FLOOR_AT - 0.5);
  }

  /** the middle of the widest gap between two trunks of the slice shown near x (a gap further off counts less), to
   * fly through; x itself without two trees */
  gapNear(x: number): number {
    const trees = [...(this.current?.ground.trees ?? [])].sort((a, b) => a.x - b.x);
    let best = x;
    let score = -Infinity;
    for (let i = 1; i < trees.length; i++) {
      const mid = (trees[i - 1]!.x + trees[i]!.x) / 2;
      const s = trees[i]!.x - trees[i - 1]!.x - 0.8 * Math.abs(mid - x);
      if (s > score) [best, score] = [mid, s];
    }
    return best;
  }

  /** slice s is gone: its GL objects, the trunks only it stood */
  dropSlice(s: Slice): void {
    if (this.coming?.from === s) this.drop();
    const i = this.slices.indexOf(s);
    if (i < 0) return;
    this.slices.splice(i, 1);
    s.dispose();
    if (this.current === s) this.current = this.slices[this.slices.length - 1] ?? null;
  }

  /** the camera at rest: the floor under x at FLOOR_AT of the view */
  home(x = 0): void {
    this.cam.x = x;
    this.cam.y = this.homeY(x);
    this.clamp();
  }

  /** view units from the top of the stage to the bottom at the current zoom */
  get viewH(): number {
    return VIEW_H / this.zoom;
  }

  /** the stage's width over its height */
  get aspect(): number {
    return this.W / this.H;
  }

  /** and from its left to its right */
  get viewW(): number {
    return (this.viewH * this.W) / this.H;
  }

  /** moves the camera by a drag of dx, dy CSS pixels (the world follows the finger) */
  pan(dx: number, dy: number): void {
    const k = this.viewH / this.H;
    this.cam.x -= dx * k;
    this.cam.y += dy * k;
    this.clamp();
  }

  /** zooms by `f` (> 1: closer) around the stage point x, y (CSS pixels): what is under it stays there */
  zoomAt(f: number, x: number, y: number): void {
    const k = this.viewH / this.H;
    const wx = this.cam.x + (x - this.W / 2) * k;
    const wy = this.cam.y - (y - this.H / 2) * k;
    this.zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], this.zoom * f));
    const k2 = this.viewH / this.H;
    this.cam.x = wx - (x - this.W / 2) * k2;
    this.cam.y = wy + (y - this.H / 2) * k2;
    this.clamp();
  }

  private clamp(): void {
    const hh = this.viewH / 2;
    const hw = (hh * this.W) / this.H;
    const c = this.cam;
    c.x = WORLD.x1 - WORLD.x0 <= 2 * hw ? (WORLD.x0 + WORLD.x1) / 2 : Math.max(WORLD.x0 + hw, Math.min(WORLD.x1 - hw, c.x));
    c.y = WORLD.top - WORLD.bottom <= 2 * hh ? (WORLD.top + WORLD.bottom) / 2 : Math.max(WORLD.bottom + hh, Math.min(WORLD.top - hh, c.y));
  }

  resize(cssW: number, cssH: number): void {
    this.W = Math.max(1, cssW);
    this.H = Math.max(1, cssH);
    const dpr = (this.dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2));
    const w = Math.max(1, Math.round(this.W * dpr));
    const h = Math.max(1, Math.round(this.H * dpr));
    if (this.cv.width !== w || this.cv.height !== h) {
      this.cv.width = w;
      this.cv.height = h;
    }
    this.clamp();
  }

  /**
   * target `t` at the size the canvas and the current budget ask for (a new one if it isn't): a pixel per CSS pixel
   * at most, so on a dpr 2 screen post stretches it exactly 2:1, every scene pixel four of the canvas's, evenly soft
   * and steady as it pans (a stretch of 1.23, the 1.4 MP budget's at 1280×720, softened some pixels more than others,
   * and cost Safari dropped frames at its GPU's lowest clock). However large the window: a full screen of 1710×1073
   * is 1.83 MP, which Safari's GPU at its lowest clock draws late at the heaviest moments (the zoom-out, a journey's
   * handover), a few frames a minute, until it clocks up; we keep the sharpness. The canvas stays at the screen's
   * pixels: a smaller one, stretched by the page, dropped far more frames in Safari. A slow device's budget goes lower
   */
  private sized(gl: GL, t: Target | null): Target {
    const k = Math.min(1 / this.dpr, this.budget.scale(this.cv.width, this.cv.height));
    const w = Math.max(1, Math.round(this.cv.width * k));
    const h = Math.max(1, Math.round(this.cv.height * k));
    if (t && (t.w !== w || t.h !== h)) {
      freeTarget(gl, t);
      t = null;
    }
    return t ?? target(gl, w, h);
  }

  frame(dt: number): void {
    const s = this.stage;
    const current = this.current;
    if (!s || s.lost || !s.p || !current || !this.climate || !this.uploaded) return;
    const gl = s.gl;
    this.time += dt;
    this.piano.run += dt * this.piano.rate;
    this.budget.frame(dt);
    // the climate goes on, the air, the light and the wind every program shares follow it
    const climate = this.climate;
    const d = this.debug;
    const g = current.ground;
    // (an edit's journey keeps the text it goes to, the forest it leaves still shown)
    if ((!g.carried || !this.text) && (!this.trip || this.trip.text === g.climate)) this.text = g.climate;
    stepClimate(climate, this.goal(this.text ?? g.climate), dt, this.gentle, d.rates ?? CLIMATE_RATES);
    if (d.wind !== 1) {
      // after stepClimate, which derives the wind anew each frame: the scale never builds up
      climate.wind.breeze *= d.wind;
      climate.wind.gust = Math.min(1, climate.wind.gust * d.wind);
    }
    airOf(climate, this.air);
    litOf(climate, this.common);
    windOf(climate, this.common);
    this.clamp();
    for (const sl of this.slices) sl.frame(this.time, dt, climate);

    const t = (this.scene = this.sized(gl, this.scene));
    const b = this.base;
    b.x = this.cam.x;
    b.y = this.cam.y;
    b.hh = this.viewH / 2;
    b.hw = (b.hh * this.W) / this.H;
    b.aspect = this.W / this.H;
    // a slice drawn whole; while a journey moves a forest (its view, or two slices), the current slice's background
    // first (the far woods, which the next slice takes over), then every slice's forest. A forest with an opacity is
    // drawn into a target of its own, cleared, and laid over the picture with it; one at 0 not at all. The far floors
    // reach down to the view's bottom meanwhile (uReach): the forest floor in front of them isn't where they think
    const split = this.slices.length > 1 || this.slices.some((sl) => sl.split);
    this.common.uForward = this.forward;
    this.common.uReach = split ? 1 : 0;
    touched(this.common);
    const draws: [Slice, Part][] = split
      ? [[current, 'back'], ...this.slices.map((sl): [Slice, Part] => [sl, 'fore'])]
      : this.slices.map((sl) => [sl, 'all']);
    // every target is cleared before its first draw, colour and depth: a tiled GPU would load last frame's from
    // memory otherwise. The slice clears it, after the sky it prepares in a target of its own (cleared before that,
    // the clear would be a pass of its own, stored and loaded back)
    let aside = false;
    let fresh = true;
    for (const [sl, part] of draws) {
      const opacity = part === 'back' ? 1 : sl.view.opacity;
      if (opacity <= 0) continue;
      let into = t;
      if (opacity < 1) {
        into = this.aside = this.sized(gl, this.aside);
        aside = true;
      }
      sl.draw(b, climate, into, part, into !== t || fresh);
      if (into === t) {
        fresh = false;
        continue;
      }
      // its depth isn't needed again: not stored
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      if (fresh) clearTarget(gl);
      fresh = false;
      gl.viewport(0, 0, t.w, t.h);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      s.p.fade.use(null, { uScene: into.tex, uOpacity: opacity });
      gl.bindVertexArray(s.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // the weather the session keeps: what of it the forests shown no longer carry (each fading with its own),
    // over everything
    if (split) {
      const shown = Math.max(0, ...this.slices.map((sl) => Math.min(1, sl.view.opacity)));
      if (shown < 1) current.drawJourney(b, climate, t, 1 - shown);
    }
    this.asideIdle = aside || this.coming ? 0 : this.asideIdle + dt;
    if (this.aside && !this.coming && this.asideIdle > ASIDE_KEEP) {
      freeTarget(gl, this.aside);
      this.aside = null;
    }

    // nothing needs the scene's depth now: not stored. Nothing drawn at all: cleared still
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    if (fresh) clearTarget(gl);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);

    // post: onto the canvas
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthRange(0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    s.p.post.use(null, { uScene: t.tex, uAspect: [b.aspect, 1], uAfter: 1, uSeed: this.gentle ? 0 : (this.time * 97.13) % 1000 });
    gl.bindVertexArray(s.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.wire) this.drawWire(s, climate);
    // after the frame's draws: the next journey's slice a step on; once built, its layers step with it, and the
    // target its journey fades it in is made. (Drawing it once out of sight, to ready its meshes, cost Safari a frame
    // and spared the journey none.)
    const c = this.coming;
    if (c && !c.slice.built) c.slice.step(PREPARE_MS);
    else if (c) {
      c.slice.frame(this.time, 0, climate);
      if (++c.frames === PREPARE_AT) this.aside = this.sized(gl, this.aside);
    }
    gl.bindVertexArray(null);
  }

  /** the pixel ladder a run starts on: a desktop at its top, a touch screen TOUCH steps down */
  private ladder(): PixelBudget {
    return new PixelBudget([Infinity, ...LADDER], typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches ? 0 : TOUCH);
  }

  /** debug: the budget held at `pixels` (the TV's A12 settles at 600k: 1033 × 581 on a 4K screen), or back on the ladder with
   * null; the scene target and the pixels in the readout */
  pinPixels(pixels: number | null): void {
    this.budget = pixels === null ? this.ladder() : new PixelBudget([pixels]);
  }

  get sceneSize(): { pixels: number; w: number; h: number } {
    return { pixels: this.budget.pixels, w: this.scene?.w ?? 0, h: this.scene?.h ?? 0 };
  }

  /** everything the picture stands on that its grounds don't give (capture/): the camera, the clock, the piano, the
   * climate and what it steps toward, the debug menu's overrides, the budget, each slice's own. Live objects, not
   * copies: encode it at once. Objects shared here (a ground's climate as the text the climate follows) stay shared
   * through capture/codec.ts, so load gets them back as one */
  save(): RendererState {
    return {
      cam: { ...this.cam },
      zoom: this.zoom,
      forward: this.forward,
      time: this.time,
      piano: this.piano,
      climate: this.climate,
      text: this.text,
      trip: this.trip,
      goal: { text: this.goalOf.text, goal: this.goalOf.goal },
      debug: { ...this.debug, hidden: [...this.debug.hidden] },
      wire: this.wire,
      scene: this.sceneSize,
      size: { w: this.W, h: this.H, dpr: this.dpr, canvas: [this.cv.width, this.cv.height] },
      current: this.current ? this.slices.indexOf(this.current) : -1,
      slices: this.slices.map((s) => s.save()),
    };
  }

  /** as saved, every slice built again from `grounds` (one per saved slice, read from the same inputs, their trunks
   * added already), in place of the slices shown; the budget pinned at the saved one. The objects in `s` are taken
   * over, not copied */
  load(s: RendererState, grounds: readonly Ground[]): void {
    const stage = this.stage;
    if (!stage) return;
    this.drop();
    while (this.slices.length) this.dropSlice(this.slices[0]!);
    grounds.forEach((g, i) => {
      const sl = new Slice(stage, g);
      this.slices.push(sl);
      sl.load(s.slices[i]!);
    });
    this.current = this.slices[s.current] ?? this.slices.at(-1) ?? null;
    Object.assign(this.cam, s.cam);
    this.zoom = s.zoom;
    this.forward = s.forward;
    this.time = s.time;
    const { bands, ...piano } = s.piano;
    Object.assign(this.piano, piano);
    this.piano.bands.set(bands);
    this.climate = s.climate;
    this.text = s.text;
    this.trip = s.trip;
    const d = this.debug;
    d.climate = s.debug.climate;
    d.rates = s.debug.rates;
    d.wind = s.debug.wind;
    d.hidden.clear();
    for (const id of s.debug.hidden) d.hidden.add(id);
    this.goalOf = { change: d.climate, text: s.goal.text, goal: s.goal.goal };
    this.wire = s.wire;
    this.budget = new PixelBudget([s.scene.pixels]);
  }

  /** the frame drawn again as it stands (no time passing: a frame of dt 0 moves nothing) and read back: the canvas's
   * pixels, the top row first (capture/). Null before anything can be drawn */
  still(): ImageData | null {
    const gl = this.gl;
    if (!gl || !this.stage?.p || !this.current) return null;
    this.frame(0);
    const w = this.cv.width;
    const h = this.cv.height;
    const px = new Uint8ClampedArray(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // GL's rows run from the bottom
    const row = w * 4;
    const tmp = new Uint8ClampedArray(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row;
      const b = (h - 1 - y) * row;
      tmp.set(px.subarray(a, a + row));
      px.copyWithin(a, b, b + row);
      px.set(tmp, b);
    }
    return new ImageData(px, w, h);
  }

  /** the GPU as the browser names it (capture/'s notes) */
  gpu(): string {
    const gl = this.gl;
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no WebGL2';
  }

  /** the materials the wireframe colours in the current slice, with their triangles, back to front: what the legend
   * lists */
  wireLegend(): WireMaterial[] {
    return [...(this.current?.legend() ?? []), { name: 'post.frag · full-screen', color: WIRE_POST, tris: 1 }];
  }

  /**
   * Every draw's edges, on the canvas over the finished picture, in its layer's colour, slice by slice. The full-screen
   * triangle of post (and the sky's, the same one: corners -1,-1 / 3,-1 / -1,3) has its edges along the screen's left
   * and bottom borders and off screen, so at most a line on the border shows; the legend lists it anyway.
   */
  private drawWire(s: Stage, climate: ClimateNow): void {
    const gl = s.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    s.p!.wireScreen.use(null, { uColor: WIRE_POST });
    gl.bindVertexArray(s.empty);
    gl.drawArrays(gl.LINE_LOOP, 0, 3);
    for (const sl of this.slices) sl.wire(this.base, climate);
    gl.disable(gl.BLEND);
  }
}

/** ground `g` as a slice following `from` stands it: `from`'s far woods taken over `onward` (they will stand so once
 * the journey has flown a step, far.ts), its own giving only their back row */
function onwardOf(g: Ground, from?: Slice): Ground {
  return from?.far.woods ? { ...g, parts: new Map(g.parts).set(FAR.id, onward(from.far.woods, partOf(g, FAR))) } : g;
}
