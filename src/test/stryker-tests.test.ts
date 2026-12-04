// The tests that read the source of the mutated code and Stryker (owner's
// coordinator, 2026-12-03; nightly run 47005464888): Stryker instruments the
// files it mutates, so a test that compares the real source tree (counts the
// actions of the handlers, the findings of a pattern) reads the instrumented
// copy in its sandbox and fails in the initial dry run, which stops the whole
// shard. Such a test is listed under `stryker.excluded` in ci-scope.json; the
// Stryker configuration (vitest.stryker.config.ts) leaves it out, the normal
// suite runs it. A test that reads the tree but passed a dry run with every
// file instrumented stands under `stryker.robust`. A new test that reads
// the tree must be put in one of them: run
//   pnpm exec stryker run --dryRunOnly --disableBail --force
// (every file instrumented, every failing test named) and list what fails.
// The gate finds the readers by their text, not by what they do: a file read
// (fs, a glob) together with a path into the mutated directories, a glob of
// src/, `import.meta.dirname`, or the helpers that list the tree. A test that
// reaches the tree another way (a root passed in, a path built from parts)
// is not found; the nightly dry run is what shows it, and the gate is
// extended with its way of reading (review of #680).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import stryker from '../../vitest.stryker.config.ts';
import normal from '../../vitest.config.ts';
import {
  type Scope,
  SCOPE_FILE,
  trackedFiles,
} from '../../scripts/ci-scope.ts';

const scope = JSON.parse(readFileSync(SCOPE_FILE, 'utf8')) as Scope;
const table = scope.stryker;
const listed = [...table.excluded, ...table.robust];

/** The test files of src/ that git tracks. */
const tests = trackedFiles().filter(
  (file) => file.startsWith('src/') && file.endsWith('.test.ts'),
);

/** Reads files by name: fs and a path into the mutated directories or the whole tree. */
const READ = /\b(readFileSync|readdirSync|globSync|readdir|opendir)\b/;
const TREE =
  /['"`](\.\/)?src\/(core|features|server|client\/logic)[/'"`]|['"`]src\/[^'"`]*\*\*|['"`]src['"`]|import\.meta\.dirname|findAll\(|productionFiles|trackedFiles|ls-files/;

/** The test and the helpers it imports from src/test, scripts and e2e. */
function withHelpers(test: string): string[] {
  const seen = new Set([test]);
  const stack = [test];
  for (let file = stack.pop(); file !== undefined; file = stack.pop())
    for (const found of readFileSync(file, 'utf8').matchAll(
      /from '(\.[^']*\.ts)'/g,
    )) {
      const next = path.posix.join(path.posix.dirname(file), found[1]!);
      if (
        !seen.has(next) &&
        existsSync(next) &&
        !next.endsWith('.test.ts') &&
        /^(src\/test|scripts|e2e)\//.test(next)
      ) {
        seen.add(next);
        stack.push(next);
      }
    }
  return [...seen];
}

/** The tests that read the mutated directories or the whole tree. */
const readers = (): string[] =>
  tests.filter((test) =>
    withHelpers(test).some((file) => {
      const text = readFileSync(file, 'utf8');
      return READ.test(text) && TREE.test(text);
    }),
  );

describe('the tests that read the source tree, under Stryker', () => {
  it('names only tests that exist, each once, in one of the two lists', () => {
    for (const test of listed) expect(tests, test).toContain(test);
    expect(listed.filter((name, i) => listed.indexOf(name) !== i)).toEqual([]);
  });

  it('lists every test that reads the mutated directories or the whole tree', () => {
    expect(readers().filter((test) => !listed.includes(test))).toEqual([]);
  });

  it('finds the tests that reach the tree by import.meta.dirname, by a root with .. or by a glob of src/ (review of #680)', () => {
    expect(readers()).toEqual(
      expect.arrayContaining([
        'src/test/feature-names.test.ts',
        'src/test/catalog-keys.test.ts',
        'src/test/naming.test.ts',
        'src/test/jsdoc-blocks.test.ts',
        'src/test/field-writes.test.ts',
      ]),
    );
  });

  it('lists the tests that also read the tree in always, so the PR run keeps them', () => {
    for (const test of table.excluded)
      expect(scope.always, test).toContain(test);
  });

  it('leaves the excluded tests out of the Stryker run and keeps them in the normal suite', () => {
    expect([...(stryker.test?.exclude ?? [])].sort()).toEqual(
      expect.arrayContaining([...table.excluded].sort()),
    );
    // The normal configuration runs every listed test, in one of its two
    // projects (#483): included there and not excluded there.
    const projects = (normal.test?.projects ?? []) as {
      test?: { include?: string[]; exclude?: string[] };
    }[];
    expect(projects.length).toBeGreaterThan(0);
    const matches = (patterns: string[] | undefined, test: string): boolean =>
      (patterns ?? []).some((pattern) => path.posix.matchesGlob(test, pattern));
    for (const test of listed)
      expect(
        projects.some(
          (project) =>
            matches(project.test?.include, test) &&
            !matches(project.test?.exclude, test),
        ),
        test,
      ).toBe(true);
    const config = JSON.parse(readFileSync('stryker.config.json', 'utf8')) as {
      vitest: { configFile: string };
    };
    expect(config.vitest.configFile).toBe('vitest.stryker.config.ts');
  });

  it('does not leave out a test that kills mutants of logic: the pattern checks keep their fixture tests', () => {
    expect(table.excluded).not.toContain('src/test/pattern-checks.test.ts');
    expect(table.excluded).toContain('src/test/pattern-ratchets.test.ts');
  });
});
