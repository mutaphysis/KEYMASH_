// Finds CC0 field recordings on Freesound for MYCELIUM_'s nature sounds and downloads their previews, so the sound
// lab (bun scripts/sound/lab.ts) can play them side by side for picking. Only CC0: nothing to credit on screen, and
// they may be cut, looped and re-encoded. Needs FREESOUND_API_KEY in .env.local (bun loads it).
// Usage: bun scripts/sound/freesound.ts [category …]   (none: every category; a category's old candidates are replaced)
// Writes scripts/sound/raw/fs/<category>/<id>.mp3 and scripts/sound/raw/fs/candidates.json (raw/ is gitignored).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('raw/fs/', import.meta.url).pathname;
const API = 'https://freesound.org/apiv2/search/text/';
const KEY = process.env.FREESOUND_API_KEY;
if (!KEY) throw new Error('FREESOUND_API_KEY missing: put it in .env.local');

/** what a category needs: its searches (a central European forest: beech and oak, blackbird, robin, tawny owl), how
 * long a recording must be (seconds: beds loop, so long; calls are one-shots, so short) and how many to keep */
interface Category {
  queries: string[];
  duration: [number, number];
  keep: number;
}
export const CATEGORIES: Record<string, Category> = {
  'rain-light': { queries: ['light rain forest', 'gentle rain leaves', 'soft rain woods'], duration: [40, 240], keep: 8 },
  'rain-heavy': { queries: ['heavy rain forest', 'downpour trees', 'rain storm forest'], duration: [40, 240], keep: 8 },
  drips: { queries: ['dripping forest after rain', 'water drops leaves', 'drips trees rain stopped'], duration: [20, 240], keep: 8 },
  thunder: { queries: ['distant thunder', 'thunder rumble', 'thunderclap far'], duration: [5, 90], keep: 8 },
  'birds-spring': { queries: ['dawn chorus forest', 'spring birds woodland europe', 'blackbird song'], duration: [30, 240], keep: 8 },
  'birds-summer': { queries: ['forest birds summer', 'woodland birdsong germany', 'chaffinch wren forest'], duration: [30, 240], keep: 8 },
  'birds-autumn': { queries: ['robin song autumn', 'autumn forest birds', 'forest birds october'], duration: [20, 240], keep: 8 },
  'birds-winter': { queries: ['crows winter forest', 'winter forest birds', 'raven call'], duration: [10, 240], keep: 8 },
  crickets: { queries: ['crickets night summer', 'night insects meadow', 'crickets forest night'], duration: [40, 240], keep: 8 },
  owl: { queries: ['tawny owl', 'owl hoot night', 'owl call forest'], duration: [3, 300], keep: 8 },
  wind: { queries: ['wind in trees leaves', 'wind forest canopy', 'winter wind bare trees'], duration: [40, 240], keep: 8 },
};

export interface Candidate {
  id: number;
  category: string;
  name: string;
  username: string;
  duration: number;
  downloads: number;
  rating: number;
  ratings: number;
  tags: string[];
  description: string;
  url: string;
  samplerate: number;
  channels: number;
  /** the preview's path under scripts/sound/raw/fs/ */
  file: string;
  /** the high-quality Ogg preview (for packing, until originals are fetched) */
  ogg: string;
}

interface Hit {
  id: number;
  name: string;
  username: string;
  duration: number;
  num_downloads: number;
  avg_rating: number;
  num_ratings: number;
  tags: string[];
  description: string;
  url: string;
  samplerate: number;
  channels: number;
  previews: Record<string, string>;
}

async function search(q: string, c: Category): Promise<Hit[]> {
  const p = new URLSearchParams({
    query: q,
    filter: `license:"Creative Commons 0" duration:[${c.duration[0]} TO ${c.duration[1]}]`,
    fields: 'id,name,username,duration,num_downloads,avg_rating,num_ratings,tags,description,url,samplerate,channels,previews',
    sort: 'downloads_desc',
    page_size: '15',
  });
  const res = await fetch(`${API}?${p}`, { headers: { Authorization: `Token ${KEY}` } });
  if (!res.ok) throw new Error(`search "${q}": ${res.status} ${await res.text()}`);
  return ((await res.json()) as { results: Hit[] }).results;
}

const file = DIR + 'candidates.json';
const all: Candidate[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CATEGORIES);
for (const name of wanted) {
  const c = CATEGORIES[name];
  if (!c) throw new Error(`unknown category ${name}: ${Object.keys(CATEGORIES).join(', ')}`);
  // round robin over the queries, so each search brings its best few; a recording found twice counts once
  const lists = await Promise.all(c.queries.map((q) => search(q, c)));
  const seen = new Set(all.filter((a) => a.category !== name).map((a) => a.id));
  const picked: Hit[] = [];
  for (let i = 0; picked.length < c.keep && lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const h = l[i];
      if (h && !seen.has(h.id) && picked.length < c.keep) {
        seen.add(h.id);
        picked.push(h);
      }
    }
  mkdirSync(DIR + name, { recursive: true });
  // the previews come slowly one by one (a few MB each): all of a category's at once
  const mine: Candidate[] = await Promise.all(
    picked.map(async (h) => {
      const path = `${name}/${h.id}.mp3`;
      if (!existsSync(DIR + path)) {
        const res = await fetch(h.previews['preview-hq-mp3']!);
        if (!res.ok) throw new Error(`preview ${h.id}: ${res.status}`);
        writeFileSync(DIR + path, Buffer.from(await res.arrayBuffer()));
      }
      return {
        id: h.id,
        category: name,
        name: h.name,
        username: h.username,
        duration: h.duration,
        downloads: h.num_downloads,
        rating: h.avg_rating,
        ratings: h.num_ratings,
        tags: h.tags.slice(0, 12),
        description: h.description.replace(/\s+/g, ' ').slice(0, 300),
        url: h.url,
        samplerate: h.samplerate,
        channels: h.channels,
        file: path,
        ogg: h.previews['preview-hq-ogg']!,
      };
    }),
  );
  all.splice(0, all.length, ...all.filter((a) => a.category !== name), ...mine);
  writeFileSync(file, JSON.stringify(all, null, 1));
  console.log(`${name}: ${mine.length} candidates`);
}
