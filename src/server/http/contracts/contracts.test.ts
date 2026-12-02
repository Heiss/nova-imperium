// The completeness of the contracts (#560): every contract is a route the
// server answers, no route has two, and the client's SDK is the one the
// contracts make today.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONTRACTS_DIR,
  importPath,
  loadGroups,
  renderSdk,
  SDK_FILE,
} from '../../../../scripts/gen-sdk.ts';
import { start } from '../../../test/http.ts';

describe('the contracts of the routes (#560)', () => {
  it('are each a route of the server, once', async () => {
    const groups = await loadGroups(CONTRACTS_DIR);
    const routes = groups.flatMap((g) => g.routes);
    expect(routes.length).toBeGreaterThan(0);
    const keys = routes.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    const { call } = await start();
    for (const r of routes) {
      const answer = await call(
        r.method,
        r.path,
        r.method === 'POST' ? {} : undefined,
      );
      expect(answer.status, `${r.method} ${r.path}`).not.toBe(404);
    }
  });

  it('make the SDK of the client as it is (scripts/gen-sdk.ts)', async () => {
    const groups = await loadGroups(CONTRACTS_DIR);
    expect(readFileSync(SDK_FILE, 'utf8')).toBe(
      renderSdk(groups, importPath(CONTRACTS_DIR, SDK_FILE)),
    );
  });
});
