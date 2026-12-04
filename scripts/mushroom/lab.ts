// The mushroom lab: a page for trying a new way of growing MYCELIUM_'s mushrooms, a stem that grows by geometry under
// a cap that switches between a few pictures, side by side with today's flipbook of whole frames. It reads the real
// atlas and manifest and plays the flipbook with the mode's own lifeAt, through Vite. What is tuned on the page is
// saved to scripts/mushroom/rig.json (per species: the cap frames, the cut lines, the curves, the pieces resolved),
// for the game to adopt later.
// Usage: bun scripts/mushroom/lab.ts
import { createServer } from 'vite';
import type { Plugin } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../..', import.meta.url).pathname;
const RIG = new URL('rig.json', import.meta.url).pathname;

/** GET /__mushroom/rig reads the rig, POST writes it (the page sends the whole object) */
const rig: Plugin = {
  name: 'mushroom-rig',
  configureServer(server) {
    server.middlewares.use('/__mushroom/rig', (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          writeFileSync(RIG, JSON.stringify(JSON.parse(body), null, 2) + '\n');
          // in the repo's format (oxfmt keeps short arrays on one line), so a committed rig.json passes format:check
          Bun.spawnSync(['bunx', 'oxfmt', RIG], { cwd: ROOT });
          res.end('{}');
        });
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(existsSync(RIG) ? readFileSync(RIG) : '{}');
    });
  },
};

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'warn',
  plugins: [rig],
  server: { port: 5191 },
});
await server.listen();
console.log(`mushroom lab: ${server.resolvedUrls!.local[0]}scripts/mushroom/lab/`);
