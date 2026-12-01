// The build check (#560; owner, 2026-12-01): the client sends the id of its
// build (`x-nova-build`, vite.config.ts) with every call; the server answers
// a call to /api/* without the id of the build it serves with 409, and the
// page loads again. It is a check of correctness, not of security: any
// header can be forged. Without a build (tests, a server without dist) there
// is nothing to check. /healthz is no /api/* path: the health check of
// Docker sends no header.
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';

/** The header of the build id. */
export const BUILD_HEADER = 'x-nova-build';

/** The code of the 409, by which the client knows to load again. */
export const STALE_BUILD = 'STALE_BUILD';

/** The text of the 409, shown should the page not load again [V]. */
export const STALE_TEXT =
  'Eine neue Version ist da – bitte die Seite neu laden.';

/** The build id of a built client in `root/dist`, or null without one. */
export function readBuild(root: string): string | null {
  try {
    const id = readFileSync(path.join(root, 'dist/build-id'), 'utf8').trim();
    return id || null;
  } catch {
    return null;
  }
}

/** Whether a call to the API comes from another build than the served one. */
export const staleBuild = (
  build: string | null,
  req: IncomingMessage,
): boolean => build !== null && req.headers[BUILD_HEADER] !== build;
