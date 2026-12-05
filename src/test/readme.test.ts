// The README stays a short entry (#616): its relative links point at files
// that exist, and the pages of the website it names are built from `docs/`.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const readme = readFileSync(path.join(root, 'README.md'), 'utf8');

const targets = [...readme.matchAll(/\]\(([^)\s]+)\)/g)].map(
  (match) => match[1] ?? '',
);
const relative = targets.filter(
  (target) => !/^[a-z]+:/i.test(target) && !target.startsWith('#'),
);

describe('README.md', () => {
  it('stays a short entry', () => {
    expect(readme.split('\n').length).toBeLessThanOrEqual(45);
  });

  it('links at least the guides and the decisions', () => {
    for (const name of [
      'docs/getting-started.md',
      'docs/configuration.md',
      'docs/operations.md',
      'docs/development.md',
      'okf/index.md',
      'LICENSE',
    ]) {
      expect(relative).toContain(name);
    }
  });

  it.each(relative)('relative link %s exists', (target) => {
    const file = target.split('#')[0] ?? '';
    expect(existsSync(path.join(root, file))).toBe(true);
  });

  it('has the CI, release and licence badges of this repository', () => {
    expect(readme).toContain('/actions/workflows/ci.yml/badge.svg');
    expect(readme).toContain(
      'img.shields.io/github/v/release/nova-imperium-game/nova-imperium',
    );
    expect(readme).toContain(
      'img.shields.io/github/license/nova-imperium-game/nova-imperium',
    );
  });
});
