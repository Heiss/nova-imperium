// Every repository path a code comment names exists (#598): a comment cannot
// point to a file that was renamed or never written.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { comments, danglingPaths, namedPaths } from './comment-paths.ts';
import { svelteScripts } from './svelte-scripts.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

/**
 * The comments that name a removed file on purpose, as `file: path`, with how
 * often and why. The list only shrinks: one more occurrence fails, and so
 * does one less until the count here is lowered.
 */
const REMOVED_ON_PURPOSE: Readonly<Record<string, [number, string]>> = {
  'src/test/catalog-list-reference.test.ts: src/client/views/economy.ts': [
    2,
    'the frozen copy of the view before #118',
  ],
  'src/test/catalog-list-reference.test.ts: src/client/views/yard.ts': [
    1,
    'the frozen copy of the view before #118',
  ],
  'src/test/fleet-reference.test.ts: src/client/views/union.ts': [
    2,
    'the frozen copy of the view before #118',
  ],
  'src/test/catalog-reference/Buildings.svelte: src/client/views/Buildings.svelte':
    [1, 'the frozen copy of the component before #118'],
  'src/test/admin-panels-frozen.ts: src/client/views/admin-diagnostics.ts': [
    1,
    'the frozen copy of the admin panel as it was',
  ],
  'src/test/mutation-reuse.test.ts: okf/log.md': [
    2,
    'the single log file of the OKF before the split into okf/log/ (#212)',
  ],
  'scripts/okf-log.ts: okf/log.md': [
    3,
    'the single log file of the OKF before the split into okf/log/ (#212)',
  ],
};

describe('the paths in the comments of the code', () => {
  it('names only files that exist, besides the removed ones named on purpose', () => {
    const found: Record<string, number> = {};
    for (const d of danglingPaths(ROOT)) found[d] = (found[d] ?? 0) + 1;
    const allowed = Object.fromEntries(
      Object.entries(REMOVED_ON_PURPOSE).map(([d, [n]]) => [d, n]),
    );
    expect(found).toEqual(allowed);
  });

  it('reads the comments, not the strings', () => {
    const code = [
      '// see src/a.ts',
      "const s = 'src/b.ts // not a comment';",
      '/* and src/c.ts */',
      'const t = `src/d.ts`; // and ../e.ts',
    ].join('\n');
    expect(comments(code).flatMap((c) => namedPaths(c, ['src']))).toEqual([
      'src/a.ts',
      'src/c.ts',
      '../e.ts',
    ]);
  });

  it('takes a path from a top directory or relative, not a pattern', () => {
    expect(
      namedPaths(
        'src/x.ts, ./y.ts, ../z.svelte, other/w.ts, src/*.ts, okf/log/<date>.md, a/b',
        ['src', 'okf'],
      ),
    ).toEqual(['src/x.ts', './y.ts', '../z.svelte']);
  });

  it('reads the comments of the scripts of a component, whatever the end tag looks like', () => {
    const code = '<script lang="ts">\n// src/a.ts\n</script >\n<p>src/b.ts</p>';
    expect(
      svelteScripts(code)
        .flatMap(comments)
        .flatMap((c) => namedPaths(c, ['src'])),
    ).toEqual(['src/a.ts']);
  });
});
