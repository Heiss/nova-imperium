// The hint on a wide feature change (#546): never a failure, only a warning
// when a feature pull request changes production files in more than 4
// directories outside its feature folders.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hint, LIMIT, main, widthOf } from '../../scripts/change-width.ts';

/** Five directories outside any feature folder. */
const WIDE = [
  'src/core/a.ts',
  'src/core/components/b.ts',
  'src/server/game/c.ts',
  'src/client/views/d.svelte',
  'src/client/logic/e.ts',
];

afterEach(() => vi.restoreAllMocks());

describe('the width of a change', () => {
  it('names the features it changes and the directories of its production files outside them', () => {
    expect(
      widthOf([
        'src/features/sat/entry.ts',
        'src/features/missions/spy/rules.ts',
        'src/features/missions/spy/rules.test.ts',
        'src/core/a.ts',
        'src/core/b.ts',
        'src/core/a.test.ts',
        'src/test/x.ts',
        'okf/x.md',
        'e2e/x.spec.ts',
        'src/features/index.gen.ts',
      ]),
    ).toEqual({
      features: ['missions/spy', 'sat'],
      outside: ['src/core', 'src/features'],
    });
  });

  it('gives the hint only to a feature change beyond the limit of 4', () => {
    expect(LIMIT).toBe(4);
    const feature = 'src/features/sat/entry.ts';
    expect(hint([feature, ...WIDE.slice(0, 4)])).toBeUndefined();
    expect(hint(WIDE)).toBeUndefined();
    expect(hint([feature, ...WIDE])).toBe(
      'This feature pull request (sat) changes production files in 5 directories outside its feature folders, more than 4: src/client/logic, src/client/views, src/core, src/core/components, src/server/game. Is it one feature? (#546, a hint, not a gate)',
    );
    expect(hint([feature, ...WIDE.slice(0, 2)], 1)).toContain('2 directories');
  });
});

describe('the command', () => {
  it('prints a warning and adds it to the summary, and always exits 0', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'width-'));
    const summary = path.join(folder, 'summary.md');
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(
      (line: string) => void said.push(line),
    );
    try {
      expect(
        main(['src/features/sat/entry.ts', ...WIDE, ''].join('\n'), summary),
      ).toBe(0);
      expect(said[0]).toMatch(
        /^::warning title=Wide change::This feature pull request \(sat\)/,
      );
      expect(readFileSync(summary, 'utf8')).toMatch(
        /^This feature pull request .*\n$/,
      );
      expect(main('src/core/a.ts\n', summary)).toBe(0);
      expect(said[1]).toBe('No wide feature change (1 files).');
      expect(
        main(['src/features/sat/entry.ts', ...WIDE].join('\n'), undefined),
      ).toBe(0);
      expect(said).toHaveLength(3);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
