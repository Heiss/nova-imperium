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

const OWN =
  /^ghcr\.io\/nova-imperium-game\/nova-imperium:\$\{NOVA_VERSION:-[\w.]+\}$/;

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

/**
 * The base images of a Dockerfile: the `FROM` lines that name an image, not
 * `scratch` and not a stage built earlier in the same file (`AS <name>`).
 */
function baseImages(dockerfile: string): string[] {
  const stages = new Set<string>(['scratch']);
  const images: string[] = [];
  for (const m of dockerfile.matchAll(
    /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim,
  )) {
    if (!stages.has(m[1]!)) images.push(m[1]!);
    if (m[2]) stages.add(m[2]);
  }
  return images;
}

describe('the images of the Dockerfile (#622)', () => {
  it('pins every base image by its digest', () => {
    const from = baseImages(read('Dockerfile'));
    expect(from.length).toBeGreaterThan(0);
    for (const image of from) expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
  });

  it('finds an unpinned base image, also a bare one like `FROM alpine` or `FROM node`', () => {
    const file = [
      'FROM node:26-slim@sha256:' + 'a'.repeat(64) + ' AS base',
      'FROM base AS build',
      'FROM alpine',
      'FROM --platform=linux/amd64 node AS tools',
      'FROM tools AS more',
      'FROM scratch',
    ].join('\n');
    expect(baseImages(file)).toEqual([
      'node:26-slim@sha256:' + 'a'.repeat(64),
      'alpine',
      'node',
    ]);
  });

  it('does not take the name of an earlier stage for an image, but a name that was no stage yet', () => {
    expect(baseImages('FROM base AS x\nFROM x')).toEqual(['base']);
    expect(baseImages('FROM node AS base\nFROM base')).toEqual(['node']);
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

  it('reads every pinned alpine of the operations guide with its regular expression', () => {
    const manager = (
      JSON.parse(read('renovate.json')) as {
        customManagers: {
          managerFilePatterns: string[];
          matchStrings: string[];
        }[];
      }
    ).customManagers.find((m) =>
      m.managerFilePatterns.includes('/^docs\\/operations\\.md$/'),
    )!;
    const guide = read('docs/operations.md');
    const pins = [
      ...guide.matchAll(new RegExp(manager.matchStrings[0]!, 'g')),
    ].map((m) => m.groups!);
    // Every `alpine:<version>@sha256:…` of the guide is one Renovate sees.
    expect(pins.length).toBe(
      (guide.match(/\balpine:[\w.]+@sha256:[0-9a-f]{64}/g) ?? []).length,
    );
    expect(pins.length).toBeGreaterThanOrEqual(3);
    for (const pin of pins) {
      expect(pin.depName).toBe('alpine');
      expect(pin.currentValue).toMatch(/^\d+\.\d+$/);
      expect(pin.currentDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    // No bare alpine is left in a backup command.
    expect(guide).not.toMatch(/\balpine(?![:\w.-])/);
  });
});
