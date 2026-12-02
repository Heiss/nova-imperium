// The security audit of 2026-12-01 (#622), the gates that need no process:
// dev dependencies are audited from „high“ on, the lockfile holds no version
// with a high or critical advisory, the client is built without source maps,
// and the documented backup runs with a private umask in a pinned image.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(file, 'utf8');
/** The versions of a package that the lockfile resolves (not the lines of its overrides). */
const versionsOf = (lock: string, name: string): string[] =>
  [...lock.matchAll(new RegExp(`^  ${name}@(\\d[^:\\s]*):`, 'gm'))].map(
    (m) => m[1]!,
  );
const atLeast = (version: string, minimum: string): boolean => {
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  return true;
};

describe('the audit of the dependencies (#622, owner, 2026-12-01)', () => {
  it('runs over the dev dependencies as well, and blocks from „high“ on', () => {
    const audits = read('.github/workflows/ci.yml')
      .split('\n')
      .filter((line) => line.includes('pnpm audit'));
    expect(audits.map((l) => l.trim())).toEqual([
      'run: pnpm audit --audit-level high',
    ]);
  });

  it('finds no version of the lockfile with a high or critical advisory', () => {
    const lock = read('pnpm-lock.yaml');
    // cross-spawn 7.0.x: command injection on Windows (critical, fixed in 7.1.0).
    for (const v of versionsOf(lock, 'cross-spawn'))
      expect(atLeast(v, '7.1.0'), `cross-spawn@${v}`).toBe(true);
    // qs below 6.16.1 (DoS advisories, moderate; updated as it is trivial).
    for (const v of versionsOf(lock, 'qs'))
      expect(atLeast(v, '6.16.1'), `qs@${v}`).toBe(true);
  });
});

describe('what the client is built with (#622)', () => {
  it('has no source maps in the build', () => {
    expect(read('vite.config.ts')).toContain('sourcemap: false');
  });
});

describe('the documented backup (#622)', () => {
  const ops = read('docs/operations.md');

  it('runs in a pinned image, never in a bare alpine', () => {
    expect(ops).not.toMatch(/ alpine( |$)/m);
    expect(ops.match(/alpine:[\d.]+@sha256:[0-9a-f]{64}/g)?.length).toBe(3);
  });

  it('is written with a private umask, so the tarball is not readable for others', () => {
    expect(ops).toContain(
      "sh -c 'umask 077 && tar czf /backup/nova-data-$(date +%F).tgz -C /data .'",
    );
  });
});
