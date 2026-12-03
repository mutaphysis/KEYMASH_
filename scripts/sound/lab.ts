// The sound lab: a page for listening to MYCELIUM_'s sound experiments, the piano sets, the nature recordings found
// on Freesound, later the composer and the mix. It runs the real engine code through Vite. Picks and notes made on
// the page are saved to scripts/sound/picks.json, so the packing script and the next session can read them.
// Usage: bun scripts/sound/lab.ts   (first: bun scripts/sound/piano.ts and bun scripts/sound/freesound.ts)
import { createServer } from 'vite';
import type { Plugin } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PICKS = new URL('picks.json', import.meta.url).pathname;

/** GET /__sound/picks reads the picks, POST writes them (the page sends the whole object) */
const picks: Plugin = {
  name: 'sound-picks',
  configureServer(server) {
    server.middlewares.use('/__sound/picks', (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          writeFileSync(PICKS, JSON.stringify(JSON.parse(body), null, 1) + '\n');
          res.end('{}');
        });
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(existsSync(PICKS) ? readFileSync(PICKS) : '{}');
    });
  },
};

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'warn',
  plugins: [picks],
  server: { port: 5190 },
});
await server.listen();
console.log(`sound lab: ${server.resolvedUrls!.local[0]}scripts/sound/lab/`);
