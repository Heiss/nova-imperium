// The build check (#560; owner, 2026-12-01): the client sends the id of its
// build (`x-nova-build`, vite.config.ts) with every call; the server answers
// a call to /api/* that names another build than the served one with 409, and
// the page loads again. A call without the header passes: a tab of before this
// deploy sends none and could not recover from a 409, and a browser that
// reports on its own (the content security policy, #623) sends none either
// ([V], review of #592). It is a check of correctness, not of security: any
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

/** The text of the 409, shown should the page not load again (owner, 2026-12-01). */
export const STALE_TEXT = 'Eine neue Version ist da.';

/** The build id of a built client in `root/dist`, or null without one. */
export function readBuild(root: string): string | null {
  try {
    const id = readFileSync(path.join(root, 'dist/build-id'), 'utf8').trim();
    return id || null;
  } catch {
    return null;
  }
}

/** Whether a call to the API names another build than the served one; none named is not stale. */
export const staleBuild = (
  build: string | null,
  req: IncomingMessage,
): boolean => {
  const sent = req.headers[BUILD_HEADER];
  return build !== null && sent !== undefined && sent !== build;
};

/** The build id a call names, for a line of the log: only the shape of an id, whatever a client sends. */
export const sentBuild = (request: IncomingMessage): string => {
  const sent = request.headers[BUILD_HEADER];
  return typeof sent === 'string' && /^nova-build-[0-9a-f]{16}$/.test(sent)
    ? sent
    : 'unknown';
};
