// The dev server's side of MYCELIUM_'s capture (src/modes/mycelium/capture/): POST /__capture writes a capture's
// pictures into debug/captures/<name>/, frame.png with the capture (its notes, the git state the dev server runs
// on, the snapshot) in a text chunk, and names it in debug/captures/LATEST. Dev only: a build has no such route.
import type { Plugin } from 'vite';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CAPTURE_DIR } from '../../src/modes/mycelium/capture/file.ts';
import type { CaptureFile } from '../../src/modes/mycelium/capture/file.ts';
import { withText } from './png.ts';

/** a working tree's changes larger than this aren't kept, only named */
const DIFF_MAX = 2_000_000;

interface Post {
  key: string;
  name: string;
  file: CaptureFile;
  images: Record<string, string>;
}

/** the commit, the branch, what is changed or new, and the diff from the commit */
function git(root: string): NonNullable<CaptureFile['notes']['git']> {
  const run = (cmd: string) => {
    try {
      return execSync(cmd, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }).toString();
    } catch {
      return '';
    }
  };
  const diff = run('git diff HEAD');
  return {
    commit: run('git rev-parse HEAD').trim(),
    branch: run('git rev-parse --abbrev-ref HEAD').trim(),
    dirty: run('git status --porcelain').split('\n').filter(Boolean),
    diff: diff.length <= DIFF_MAX ? diff : null,
  };
}

export function captures(): Plugin {
  let root = process.cwd();
  return {
    name: 'mycelium-captures',
    apply: 'serve',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use('/__capture', (req, res) => {
        const fail = (code: number, why: string) => {
          res.statusCode = code;
          res.end(why);
        };
        if (req.method !== 'POST') return fail(405, 'POST a capture');
        const parts: Buffer[] = [];
        req.on('data', (b: Buffer) => parts.push(b));
        req.on('end', () => {
          try {
            const post = JSON.parse(Buffer.concat(parts).toString('utf8')) as Post;
            if (!/^[\w-]+$/.test(post.name)) return fail(400, `bad name ${post.name}`);
            if (!post.images['frame.png']) return fail(400, 'no frame.png');
            const base = join(root, CAPTURE_DIR);
            let dir = join(base, post.name);
            for (let n = 2; existsSync(dir); n++) dir = join(base, `${post.name}-${n}`);
            mkdirSync(dir, { recursive: true });
            post.file.notes.git = git(root);
            for (const [name, b64] of Object.entries(post.images)) {
              if (!/^[\w.-]+\.(png|jpg)$/.test(name)) return fail(400, `bad file name ${name}`);
              let bytes: Buffer = Buffer.from(b64, 'base64');
              if (name === 'frame.png') bytes = withText(bytes, post.key, JSON.stringify(post.file));
              writeFileSync(join(dir, name), bytes);
            }
            writeFileSync(join(base, 'LATEST'), relative(base, dir) + '\n');
            const rel = relative(root, dir);
            server.config.logger.info(`capture: ${rel}`, { timestamp: true });
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ dir: rel }));
          } catch (e) {
            fail(500, e instanceof Error ? e.message : String(e));
          }
        });
      });
    },
  };
}
