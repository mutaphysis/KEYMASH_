// A whole forest as it stands, as plain data, and the same forest set up again from it (dev builds: capture.ts takes
// one, scripts/capture.ts restores one in a browser of its own). Grounds aren't saved: each slice's is read again from
// what it was asked with (the text, its slice, the climate going on, what it stood on), so a capture is a few hundred
// KB, not MB, and a reader's fix shows in it; a digest tells whether the readers now read it differently. What the
// grounds don't give is saved whole: the renderer's camera, clock, climate and piano, each slice's clock, view, far
// woods and its layers' own (the falling leaves, the glints), the director's journey and springs.
import { hash } from '../../../lang/rng';
import { fetchTrunks } from '../assets';
import type { Climate } from '../climate';
import type { Director, DirectorState } from '../director';
import type { FarWoods } from '../far';
import type { Ground } from '../ground';
import type { GroundAsk, Grounds } from '../grounds';
import type { ForestRenderer, RendererState } from '../render';
import type { Slice } from '../slice';
import { FAR, partOf, trunksOf } from '../world';
import { encode } from './codec';

/** what the capture needs of the player (player.ts makes it) */
export interface CaptureHost {
  readonly r: ForestRenderer;
  readonly wrap: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly grounds: Grounds;
  running(): boolean;
  frozen(): boolean;
  /** the text playing (the editor's latest, which an edit's journey may not have reached yet) */
  src(): string;
  setSrc(src: string): void;
  /** the camera's fling, CSS px/s */
  fling(): [number, number];
  setFling(v: [number, number]): void;
  director(): Director<Slice> | null;
  /** a new director for text `src` over the slices shown */
  direct(src: string): Director<Slice>;
  /** nothing moves (the frame loop and the sound stop), or it goes on */
  freeze(on: boolean): void;
  /** a frame of `dt` seconds while frozen: the camera's fling, the director, the picture; not the sound (the piano's
   * light stays as it was: a restored forest steps on the same way every time) */
  step(dt: number): void;
  /** the stage held at this size in CSS pixels whatever the page's; null: the page's again */
  pin(size: { w: number; h: number } | null): void;
}

/** a slice's ground: what it was asked with (null: not read through Grounds, then `ground` is the whole of it), its
 * far woods as the slice stands them (a journey's next slice takes over the last one's: render.ts onwardOf), its
 * climate (one object with what follows it: the renderer's text, an edit's journey), and a digest of the rest */
export interface SavedGround {
  ask: GroundAsk | null;
  ground: Ground | null;
  far: FarWoods;
  climate: Climate;
  digest: number;
}

export interface Snapshot {
  src: string;
  gentle: boolean;
  fling: [number, number];
  grounds: SavedGround[];
  renderer: RendererState;
  director: DirectorState | null;
}

/** ground `g` without its far woods and climate (which a slice changes or shares), hashed: whether a reader reads it
 * differently now */
export function digestOf(g: Ground): number {
  const parts = new Map(g.parts);
  parts.delete(FAR.id);
  parts.delete('climate');
  return hash(JSON.stringify(encode({ ...g, climate: null, parts })));
}

/** the forest now, as live objects: encode it before the next frame (capture.ts does at once) */
export function snapshot(host: CaptureHost): Snapshot {
  const r = host.r;
  const grounds = r.slices.map((sl): SavedGround => {
    const g = sl.ground;
    const ask = host.grounds.askOf(g);
    return { ask, ground: ask ? null : g, far: partOf(g, FAR), climate: g.climate, digest: digestOf(g) };
  });
  return {
    src: host.src(),
    gentle: r.gentle,
    fling: host.fling(),
    grounds,
    renderer: r.save(),
    director: host.director()?.save((s) => r.slices.indexOf(s)) ?? null,
  };
}

/**
 * The forest of snapshot `s` in place of the one shown, frozen (the player must be running: its pictures uploaded,
 * its programs linked): each slice's ground read again and its trunks fetched, the renderer, its slices and a director
 * set up as saved. Resolves with what differs from the capture: a ground the readers now read differently, another
 * stage size or reduced-motion setting than it was taken with.
 */
export async function restore(host: CaptureHost, s: Snapshot): Promise<string[]> {
  const notes: string[] = [];
  const r = host.r;
  host.freeze(true);
  const size = s.renderer.size;
  host.pin({ w: size.w, h: size.h });
  if (r.gentle !== s.gentle) notes.push(`reduced motion is ${r.gentle ? 'on' : 'off'} here, it was ${s.gentle ? 'on' : 'off'}`);
  if (typeof devicePixelRatio === 'number' && Math.min(devicePixelRatio, 2) !== size.dpr)
    notes.push(`devicePixelRatio ${devicePixelRatio} here, the capture's was ${size.dpr}`);
  const grounds = await Promise.all(
    s.grounds.map(async (sg, i) => {
      const read = sg.ground ?? (await host.grounds.read(sg.ask!.src, sg.ask!.options));
      if (digestOf(read) !== sg.digest) notes.push(`slice ${i}: its ground reads differently now (the readers changed since)`);
      // the saved climate object: what follows it (the renderer's text, an edit's journey) is the same object
      const g: Ground = { ...read, climate: sg.climate, parts: new Map(read.parts).set(FAR.id, sg.far) };
      r.addTrunks(await fetchTrunks(trunksOf(g)));
      return g;
    }),
  );
  // far woods the director set since (an edit's forest in the front row) stand trunks of their own
  const woods = s.renderer.slices.flatMap((sl) => sl.far.woods?.rows.flatMap((row) => row.trees.map((t) => t.trunk)) ?? []);
  r.addTrunks(await fetchTrunks(woods));
  r.load(s.renderer, grounds);
  host.setSrc(s.src);
  host.setFling(s.fling);
  const d = host.direct(s.director?.src ?? s.src);
  if (s.director) await d.restore(s.director, (i) => r.slices[i] ?? null);
  return notes;
}
