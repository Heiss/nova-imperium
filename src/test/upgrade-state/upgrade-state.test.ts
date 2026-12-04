// The state of every player before and after an upgrade (#653, layer 2): the
// last release writes the players, the code under test migrates a copy of the
// database, and the two states may differ only in what ALLOWED lists. Needs
// the tags of the repository (a checkout with `fetch-depth: 0`) and takes a
// few seconds, so it runs only where NOVA_UPGRADE_STATE is set.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOWED } from './allowed.ts';
import { judge, stateDifferences } from './diff.ts';
import { loadEngine } from './engine.ts';
import { lastRelease, unpackRelease } from './release.ts';
import { upgradeStates } from './states.ts';

describe.skipIf(!process.env.NOVA_UPGRADE_STATE)(
  'the state after the upgrade from the last release (#653, layer 2)',
  () => {
    it('differs from the state before only where the list allows', async () => {
      const root = process.cwd();
      const version = lastRelease(root);
      const work = mkdtempSync(path.join(tmpdir(), 'upgrade-state-'));
      const release = unpackRelease(root, version, path.join(work, 'release'));
      const { before, after } = await upgradeStates(
        await loadEngine(release),
        await loadEngine(root),
        path.join(work, 'data'),
      );
      expect(Object.keys(after)).toEqual(Object.keys(before));
      const verdict = judge(stateDifferences(before, after), ALLOWED);
      expect(verdict.uncovered, `not allowed, since ${version}`).toEqual([]);
      expect(verdict.unused, 'listed, but no difference').toEqual([]);
    }, 120_000);
  },
);
