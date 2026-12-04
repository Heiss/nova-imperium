// The two projects of the unit tests (#483, D5; owner, 2026-12-03): the test
// files of vitest-isolated.txt run each in a worker of their own with fresh
// modules, all others share a worker. A file that replaces a module must be on
// the list: its mock would reach the next file of the shared worker. This
// guard finds every such file in the syntax tree (a comment or a string does
// not count) and checks that the list and the two projects fit together.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import typescript from 'typescript';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '../../scripts/ci-scope.ts';
import config from '../../vitest.config.ts';
import { ISOLATED } from '../../vitest.isolated.ts';

/** The calls of `vi` that replace a module or run before the imports. */
const REPLACING = new Set(['mock', 'doMock', 'hoisted']);

/** Whether the source calls `vi.mock`, `vi.doMock` or `vi.hoisted`. */
function replacesModules(source: string): boolean {
  const file = typescript.createSourceFile(
    't.ts',
    source,
    typescript.ScriptTarget.Latest,
    true,
  );
  let found = false;
  const visit = (node: typescript.Node): void => {
    if (
      typescript.isCallExpression(node) &&
      typescript.isPropertyAccessExpression(node.expression) &&
      typescript.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'vi' &&
      REPLACING.has(node.expression.name.text)
    )
      found = true;
    if (!found) typescript.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const tests = trackedFiles().filter(
  (file) => file.startsWith('src/') && file.endsWith('.test.ts'),
);
const matches = (patterns: readonly string[] | undefined, file: string) =>
  (patterns ?? []).some((pattern) => path.posix.matchesGlob(file, pattern));

type Project = {
  test?: {
    name?: string;
    include?: string[];
    exclude?: string[];
    isolate?: boolean;
  };
};
const projects = (config.test?.projects ?? []) as Project[];
const byName = (name: string): Project =>
  projects.find((project) => project.test?.name === name)!;

describe('the finder of files that replace a module', () => {
  it('finds the calls and not the words', () => {
    expect(replacesModules("vi.mock('./a.ts');")).toBe(true);
    expect(replacesModules("await vi.doMock('./a.ts', () => ({}));")).toBe(
      true,
    );
    expect(replacesModules('const state = vi.hoisted(() => ({ n: 0 }));')).toBe(
      true,
    );
    expect(
      replacesModules(
        "vi.mock('./a.ts', async (original) => ({ ...(await original()) }));",
      ),
    ).toBe(true);
    expect(
      replacesModules("// vi.mock('./a.ts')\nconst text = 'vi.hoisted()';"),
    ).toBe(false);
    expect(
      replacesModules("vi.fn(); vi.spyOn(console, 'log'); vi.useFakeTimers();"),
    ).toBe(false);
    expect(replacesModules('other.mock(1); mock(2);')).toBe(false);
  });
});

describe('the isolated list and the two projects (#483, D5)', () => {
  it('lists every test file that replaces a module', () => {
    const missing = tests.filter(
      (file) =>
        replacesModules(readFileSync(file, 'utf8')) && !matches(ISOLATED, file),
    );
    expect(missing, 'add these files to vitest-isolated.txt').toEqual([]);
  });

  it('lists only test files that exist', () => {
    const stale = ISOLATED.filter(
      (pattern) => !tests.some((file) => path.posix.matchesGlob(file, pattern)),
    );
    expect(stale, 'remove these lines from vitest-isolated.txt').toEqual([]);
  });

  it('runs every test file in exactly one of the two projects', () => {
    const isolated = byName('isolated');
    const shared = byName('shared');
    expect(isolated.test?.isolate).not.toBe(false);
    expect(shared.test?.isolate).toBe(false);
    for (const file of tests) {
      const runs = projects.filter(
        (project) =>
          matches(project.test?.include, file) &&
          !matches(project.test?.exclude, file),
      );
      expect(
        runs.map((project) => project.test?.name),
        file,
      ).toEqual([matches(ISOLATED, file) ? 'isolated' : 'shared']);
    }
  });
});
