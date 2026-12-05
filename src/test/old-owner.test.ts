// The repository moved from Heiss/nova-imperium to nova-imperium-game/nova-imperium
// (owner, 2026-12-04, #755). A script or workflow that names the old owner
// breaks silently in Actions (release.sh refused the new origin). The image
// path moved with the first release under it, 26.12.1 (#790).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const DIRS = ['scripts', '.github/workflows'];
const ALLOWED = [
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

describe('one image path in every file (#790)', () => {
  it('names only the owner of this repository in a ghcr.io reference', () => {
    const files = [
      'compose.yaml',
      'compose.demo.yaml',
      ...[
        '.github/workflows',
        'docs',
        'okf/architecture',
        'okf/data',
        'okf/ops',
        'website/src/content/docs',
      ].flatMap((folder) =>
        readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
          .filter((name) => /\.(ya?ml|md|ts)$/.test(name))
          .map((name) => join(folder, name)),
      ),
    ];
    const found: string[] = [];
    for (const file of files)
      for (const match of readFileSync(join(ROOT, file), 'utf8').matchAll(
        /ghcr\.io\/([a-z0-9-]+)\/nova-imperium/gi,
      ))
        if (match[1]!.toLowerCase() !== 'nova-imperium-game')
          found.push(`${file}: ${match[0]}`);
    expect(found).toEqual([]);
  });
});
