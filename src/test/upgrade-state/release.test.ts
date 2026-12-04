import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lastRelease, unpackRelease, type Run } from './release.ts';

describe('the last release as a copy of the code (#653, layer 2)', () => {
  it('takes the first tag of the list sorted as versions', () => {
    const calls: string[][] = [];
    const command: Run = (_name, args) => {
      calls.push(args);
      return '26.11.32\n26.11.31\n26.9.3\n';
    };
    expect(lastRelease('/repo', command)).toBe('26.11.32');
    expect(calls[0]).toContain('--sort=-v:refname');
    expect(calls[0]).toContain('[0-9]*.[0-9]*.[0-9]*');
  });

  it('fails when the checkout has no tags, as one with a shallow clone has none', () => {
    expect(() => lastRelease('/repo', () => '\n')).toThrow(/fetch tags/);
  });

  it('archives the tag, unpacks it, links the packages and writes the generated files', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'release-test-'));
    const calls: string[] = [];
    const command: Run = (name, args, folder) => {
      calls.push(`${name} ${args.join(' ')} @${folder}`);
      return '';
    };
    const target = path.join(work, 'release');
    expect(unpackRelease('/repo', '26.11.32', target, command)).toBe(target);
    expect(calls[0]).toMatch(
      /^git archive --output .*release\.tar 26\.11\.32 @\/repo$/,
    );
    expect(calls[1]).toMatch(/^tar -x -f .*release\.tar -C .*release @\/repo$/);
    expect(calls[2]).toBe(`node scripts/gen-features.ts @${target}`);
  });
});
