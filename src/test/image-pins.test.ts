// Every image of the setup is pinned by its digest (#622, owner, 2026-12-01):
// the tag of `caddy` or `mailpit` can be moved by its publisher, the digest
// cannot. The one exception is the image of the game itself: the operator
// chooses its version by tag (NOVA_VERSION). This test is the gate; Renovate
// keeps the digests current (`docker:pinDigests`).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(file, 'utf8');
const compose = readdirSync('.')
  .filter((f) => /^compose.*\.yaml$/.test(f))
  .sort();

/** Every `image:` value of a Compose file. */
const images = (file: string): string[] =>
  [...read(file).matchAll(/^\s+image:\s*(\S+)/gm)].map((m) => m[1]!);

const OWN = /^ghcr\.io\/heiss\/nova-imperium:\$\{NOVA_VERSION:-[\w.]+\}$/;

describe('the images of the Compose files (#622)', () => {
  it('finds the Compose files and the images of them', () => {
    expect(compose).toEqual([
      'compose.demo.yaml',
      'compose.noavx.yaml',
      'compose.yaml',
    ]);
    expect(compose.flatMap(images).length).toBeGreaterThanOrEqual(3);
  });

  it('pins every image by its digest, but the game itself, which the operator picks by version', () => {
    for (const file of compose)
      for (const image of images(file)) {
        if (OWN.test(image)) continue;
        expect(image, `${file}: ${image}`).toMatch(
          /^[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/,
        );
      }
  });
});

describe('the images of the Dockerfile (#622)', () => {
  it('pins every base image by its digest', () => {
    const from = [...read('Dockerfile').matchAll(/^FROM\s+(\S+)/gm)]
      .map((m) => m[1]!)
      .filter((image) => image !== 'scratch' && !/^[a-z-]+$/.test(image));
    expect(from.length).toBeGreaterThan(0);
    for (const image of from) expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
  });
});

describe('the Renovate setup for the digests (#622)', () => {
  const renovate = JSON.parse(read('renovate.json')) as {
    extends: string[];
    customManagers: { managerFilePatterns: string[] }[];
  };

  it('pins and updates the digests of the Docker images', () => {
    expect(renovate.extends).toContain('docker:pinDigests');
  });

  it('keeps the pinned alpine of the backup in the operations guide current', () => {
    expect(
      renovate.customManagers.some((m) =>
        m.managerFilePatterns.includes('/^docs\\/operations\\.md$/'),
      ),
    ).toBe(true);
  });
});
