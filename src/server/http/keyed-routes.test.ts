// The routes that run once per key (#450) are the ones the client sends again
// after a lost answer (#482, D3): src/core/keyed-routes.ts names them, and this
// test finds them in the server. Every path the server and the core name is
// called as the admin, with a key and an empty body; a request that reaches
// `keys.once` looks the key up in the stored keys (`ctx.actionKeys.get`), and
// the routes seen there must be the list, no more and no fewer.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { KEYED_ROUTES } from '../../core/keyed-routes.ts';
import { asAdmin } from '../../test/http.ts';

const ROOTS = ['src/server', 'src/core'];
// A path alone ('/api/echo') or in the key of the route table ('POST /api/login').
const PATH_LITERAL = /['"](?:[A-Z]+ )?(\/api\/[a-zA-Z0-9/_-]+)['"]/g;

/** Every file of the sources that is no test. */
function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
      ? [file]
      : [];
  });
}

/** The paths of the API that the server and the core name. */
const namedPaths = (): string[] => [
  ...new Set(
    ROOTS.flatMap(sources).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(PATH_LITERAL)].map(
        (found) => found[1]!,
      ),
    ),
  ),
];

describe('the routes that run once per key (#450, #482 D3)', () => {
  it('are the routes of src/core/keyed-routes.ts: every other route ignores the key', async () => {
    const server = await asAdmin();
    const looked = new Set<string>();
    const original = server.ctx.actionKeys.get.bind(server.ctx.actionKeys);
    vi.spyOn(server.ctx.actionKeys, 'get').mockImplementation(
      (player, route, identifier, since) => {
        looked.add(route);
        return original(player, route, identifier, since);
      },
    );
    // The sign-out comes last: it ends the session the others need.
    const named = namedPaths();
    const paths = [
      ...named.filter((address) => address !== '/api/logout'),
      '/api/logout',
    ];
    expect(paths.length).toBeGreaterThan(40);
    expect(paths).toEqual(expect.arrayContaining([...KEYED_ROUTES]));
    for (const address of paths)
      await server.call(
        'POST',
        address,
        {},
        { 'idempotency-key': `probe-${looked.size}-${address.length}` },
      );
    expect([...looked].sort()).toEqual([...KEYED_ROUTES].sort());
  });
});
