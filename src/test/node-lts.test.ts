// The Node of the image and of the CI is an LTS release (owner, 2026-12-05): an
// even major, which Node promotes to LTS in October. An odd major ("Current")
// never becomes LTS and is dropped after six months. The three places that name
// the version (.node-version, the base image of the Dockerfile, the CI cache
// key of the image) must name the same even major.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(file, 'utf8');

const major = Number(read('.node-version').trim().split('.')[0]);

describe('the Node release', () => {
  it('is an even major (LTS), not an odd one (Current)', () => {
    expect(Number.isInteger(major)).toBe(true);
    expect(major % 2).toBe(0);
  });

  it('is the one of every node image in the Dockerfile', () => {
    const tags = [
      ...read('Dockerfile').matchAll(/^FROM node:(\d+)[^\s@]*@sha256:/gm),
    ].map((match) => Number(match[1]));
    expect(tags.length).toBeGreaterThanOrEqual(2);
    for (const found of tags) expect(found).toBe(major);
  });
});
