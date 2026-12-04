// The repository moved from Heiss/nova-imperium to nova-imperium-game/nova-imperium
// (owner, 2026-12-04, #755). A script or workflow that names the old owner
// breaks silently in Actions (release.sh refused the new origin). The image
// paths ghcr.io/heiss stay until the first release under the new path.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const DIRS = ['scripts', '.github/workflows'];
const ALLOWED = [
  'ghcr.io/heiss', // image path, moves after the first release (hotfix thread)
  '(nova-imperium-game|heiss)', // release.sh: old origin URLs still accepted
];

describe('no hardcoded old owner in scripts and workflows (#755)', () => {
  it('names the old owner only where it is allowed', () => {
    const found: string[] = [];
    for (const folder of DIRS)
      for (const name of readdirSync(join(ROOT, folder))) {
        if (!/\.(ts|sh|ya?ml)$/.test(name)) continue;
        readFileSync(join(ROOT, folder, name), 'utf8')
          .split('\n')
          .forEach((line, index) => {
            if (
              /\bheiss\b/i.test(line) &&
              !ALLOWED.some((allowed) => line.toLowerCase().includes(allowed))
            )
              found.push(`${folder}/${name}:${index + 1}: ${line.trim()}`);
          });
      }
    expect(found).toEqual([]);
  });
});
