// What a pull request tests (#655; owner, 2026-12-02): the unit tests a change
// can reach and the E2E specs of the areas it touches, the rest at night and
// in the release pull request. The selection is only as good as its tables, so
// these gates fail when a test or a spec is reachable by no rule.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Areas,
  type Cruise,
  changedFiles,
  cruise,
  dependentsOf,
  e2eParts,
  e2ePartFiles,
  e2eSpecs,
  matches,
  SMALL_SELECTION,
  reaching,
  type Scope,
  trackedFiles,
  unitTests,
} from '../../scripts/ci-scope.ts';

const read = <T>(file: string): T =>
  JSON.parse(readFileSync(file, 'utf8')) as T;
const scope = read<Scope>('ci-scope.json');
const areas = read<Areas>('e2e/areas.json');

const tracked = trackedFiles();
const unitFiles = tracked.filter(
  (file) => file.startsWith('src/') && file.endsWith('.test.ts'),
);
const specFiles = tracked.filter((file) => file.endsWith('.spec.ts'));
/** The sources of the game: what the areas have to claim. */
const sources = tracked.filter(
  (file) =>
    /^src\/.*\.(ts|svelte|css|html|js)$/.test(file) &&
    !file.endsWith('.test.ts'),
);

describe('the selection of the unit tests', () => {
  const graph = dependentsOf({
    modules: [
      { source: 'src/a.test.ts', dependencies: [{ resolved: 'src/a.ts' }] },
      { source: 'src/b.test.ts', dependencies: [{ resolved: 'src/b.ts' }] },
      { source: 'src/a.ts', dependencies: [{ resolved: 'src/util.ts' }] },
      { source: 'src/b.ts', dependencies: [] },
      { source: 'src/util.ts', dependencies: [] },
      { source: 'src/meta.test.ts', dependencies: [] },
      { source: 'src/docs.test.ts', dependencies: [] },
    ],
  });
  const tests = [
    'src/a.test.ts',
    'src/b.test.ts',
    'src/meta.test.ts',
    'src/docs.test.ts',
  ];
  const table: Scope = {
    everything: ['package.json', 'src/core/**'],
    always: ['src/meta.test.ts'],
    reads: { 'src/docs.test.ts': ['docs/**'] },
    isolated: [],
    stryker: { excluded: [], robust: [] },
  };

  it('follows the imports to the tests of a changed file, and adds the always set', () => {
    expect(reaching(['src/util.ts'], graph)).toEqual(
      new Set(['src/util.ts', 'src/a.ts', 'src/a.test.ts']),
    );
    expect(unitTests(['src/util.ts'], table, graph, tests)).toEqual({
      complete: false,
      files: ['src/a.test.ts', 'src/meta.test.ts'],
    });
    expect(unitTests(['src/b.test.ts'], table, graph, tests)).toEqual({
      complete: false,
      files: ['src/b.test.ts', 'src/meta.test.ts'],
    });
  });

  it('adds a test that reads files by the files it reads', () => {
    expect(unitTests(['docs/x.md'], table, graph, tests)).toEqual({
      complete: false,
      files: ['src/docs.test.ts', 'src/meta.test.ts'],
    });
  });

  it('runs everything for a path of the table, and when the changes are not known', () => {
    expect(unitTests(['package.json'], table, graph, tests)).toMatchObject({
      complete: true,
    });
    expect(unitTests(['src/core/x.ts'], table, graph, tests)).toMatchObject({
      complete: true,
    });
    expect(unitTests(null, table, graph, tests)).toMatchObject({
      complete: true,
    });
  });

  it('never decides nothing for a base it cannot reach', () => {
    expect(changedFiles('0000000000000000000000000000000000000000')).toBeNull();
  });
});

describe('the selection of the E2E specs', () => {
  const table: Areas = {
    smoke: ['e2e/login.spec.ts'],
    everything: ['e2e/helpers.ts'],
    shared: ['src/server/http/**'],
    areas: {
      guild: {
        paths: ['src/**/*guild*'],
        specs: ['e2e/guild.spec.ts', 'e2e/guild-chat.spec.ts'],
      },
    },
  };
  const specs = [
    'e2e/login.spec.ts',
    'e2e/guild.spec.ts',
    'e2e/guild-chat.spec.ts',
    'e2e/other.spec.ts',
  ];

  it('runs the smoke set and the specs of the touched areas', () => {
    expect(e2eSpecs(['src/server/game/guild-x.ts'], table, specs)).toEqual({
      complete: false,
      files: [
        'e2e/guild-chat.spec.ts',
        'e2e/guild.spec.ts',
        'e2e/login.spec.ts',
      ],
    });
    // Shared code: the smoke set only (owner, 2026-12-02).
    expect(e2eSpecs(['src/server/http/app.ts'], table, specs)).toEqual({
      complete: false,
      files: ['e2e/login.spec.ts'],
    });
  });

  it('runs a changed spec itself, everything for the helpers, everything when unknown', () => {
    expect(e2eSpecs(['e2e/other.spec.ts'], table, specs)).toEqual({
      complete: false,
      files: ['e2e/login.spec.ts', 'e2e/other.spec.ts'],
    });
    expect(e2eSpecs(['e2e/helpers.ts'], table, specs)).toMatchObject({
      complete: true,
    });
    expect(e2eSpecs(null, table, specs)).toMatchObject({ complete: true });
  });
});

describe('the parts of the E2E jobs of a selection (#655)', () => {
  const names = Array.from(
    { length: 40 },
    (_unused, index) => `e2e/s${index}.spec.ts`,
  );
  const plan = { parts: 4, files: {} as Record<string, number> };
  const picked = (count: number) => ({
    complete: false as const,
    files: names.slice(0, count),
  });

  it('gives the smoke set and a few specs one job, a larger selection and everything the four parts of the whole suite', () => {
    expect(e2eParts(picked(5))).toBe(1);
    expect(e2eParts(picked(SMALL_SELECTION))).toBe(1);
    expect(e2eParts(picked(SMALL_SELECTION + 1))).toBe(4);
    expect(e2eParts({ complete: true, reason: 'x' })).toBe(4);
  });

  it('shares a selection out so that every spec runs in exactly one part, and everything runs all specs', () => {
    for (const selection of [
      picked(20),
      { complete: true as const, reason: 'x' },
    ]) {
      const parts = [1, 2, 3, 4].map((part) =>
        e2ePartFiles(selection, names, plan, part, 4),
      );
      const together = parts.flat();
      const expected = selection.complete ? names : selection.files;
      expect([...together].sort()).toEqual([...expected].sort());
      expect(new Set(together).size).toBe(together.length);
    }
    expect(e2ePartFiles(picked(5), names, plan, 1, 1)).toEqual(
      names.slice(0, 5),
    );
  });
});

describe('the tables reach everything', () => {
  it('give every E2E spec an area or a place in the smoke set, and name only specs that exist', () => {
    const claimed = [
      ...areas.smoke,
      ...Object.values(areas.areas).flatMap((first) => first.specs),
    ];
    expect(specFiles.filter((entry) => !claimed.includes(entry))).toEqual([]);
    expect(claimed.filter((entry) => !specFiles.includes(entry))).toEqual([]);
    const twice = Object.values(areas.areas)
      .flatMap((first) => first.specs)
      .filter((entry, i, complete) => complete.indexOf(entry) !== i);
    expect(twice).toEqual([]);
  });

  it('claim every source file for an area or list it as shared, so a forgotten one is told from a shared one', () => {
    const paths = Object.values(areas.areas).flatMap((first) => first.paths);
    expect(
      sources.filter(
        (file) => !matches(file, paths) && !matches(file, areas.shared),
      ),
    ).toEqual([]);
    // No dead entry in the tables.
    for (const glob of [...paths, ...areas.shared, ...areas.everything])
      expect(
        tracked.some((file) => matches(file, [glob])),
        glob,
      ).toBe(true);
  });

  it('use tables that name tests and paths that exist', () => {
    for (const test of [
      ...scope.always,
      ...scope.isolated,
      ...Object.keys(scope.reads),
    ])
      expect(unitFiles, test).toContain(test);
    for (const glob of [
      ...scope.everything,
      ...Object.values(scope.reads).flat(),
    ])
      expect(
        tracked.some((file) => matches(file, [glob])),
        glob,
      ).toBe(true);
    const names = [
      ...scope.always,
      ...scope.isolated,
      ...Object.keys(scope.reads),
    ];
    expect(names.filter((figures, i) => names.indexOf(figures) !== i)).toEqual(
      [],
    );
  });
});

describe('every unit test is reached by a rule', () => {
  const report: Cruise = cruise();
  const forward = new Map(
    report.modules.map((found) => [
      found.source,
      found.dependencies.map((dependency) => dependency.resolved),
    ]),
  );
  /** What reads the tree, a process or a module by name: not found by the import graph. */
  const READS =
    /node:fs|node:child_process|ls-files|globSync|\bimport\(|node:module|createRequire|node:vm|node:url|import\.meta\.(dirname|filename|url)|process\.cwd\(\)/;

  /** The test and the helpers of the tests it imports (src/test, scripts, e2e). */
  function withHelpers(test: string): string[] {
    const seen = new Set([test]);
    const stack = [test];
    for (let file = stack.pop(); file !== undefined; file = stack.pop())
      for (const next of forward.get(file) ?? [])
        if (
          !seen.has(next) &&
          /^(src\/test|scripts|e2e)\//.test(next) &&
          !next.endsWith('.test.ts')
        ) {
          seen.add(next);
          stack.push(next);
        }
    return [...seen];
  }

  it('declares a test that uses the file system, a process or a dynamic import (it, or a helper it imports), in always, reads or isolated', () => {
    const declared = new Set([
      ...scope.always,
      ...scope.isolated,
      ...Object.keys(scope.reads),
    ]);
    const undeclared = unitFiles.filter(
      (test) =>
        !declared.has(test) &&
        withHelpers(test).some((file) =>
          READS.test(readFileSync(file, 'utf8')),
        ),
    );
    expect(undeclared).toEqual([]);
  });

  it('keeps a test of the import graph reachable from a source file, or declares it', () => {
    const declared = new Set([...scope.always, ...Object.keys(scope.reads)]);
    const unreached = unitFiles.filter((test) => {
      if (declared.has(test)) return false;
      const sourcesOf = (forward.get(test) ?? []).filter(
        (file) => !file.endsWith('.test.ts') && !file.startsWith('src/test/'),
      );
      return sourcesOf.length === 0;
    });
    expect(unreached).toEqual([]);
  });

  it('puts only tests into always that read something, not by import', () => {
    for (const test of scope.always)
      expect(
        withHelpers(test).some((file) =>
          READS.test(readFileSync(file, 'utf8')),
        ),
        test,
      ).toBe(true);
  });
});

describe('the workflow uses the selection (#655)', () => {
  const workflowText = readFileSync('.github/workflows/ci.yml', 'utf8');

  it('runs the selected unit tests and the selected E2E specs in a pull request, the whole suite when the scope is full', () => {
    expect(workflowText).toContain('node scripts/ci-scope.ts unit "$BASE"');
    // The parts of the whole suite run only for the scope "full", the one
    // job of the selection only for "selected".
    expect(workflowText).toMatch(
      /e2e-part:[\s\S]*?needs\.changes\.outputs\.scope == 'full'/,
    );
    expect(workflowText).toMatch(
      /e2e-selected:[\s\S]*?needs\.changes\.outputs\.scope == 'selected'/,
    );
    // The selection is shared out over the parallel jobs of the plan.
    expect(workflowText).toContain(
      'node scripts/ci-scope.ts e2e-parts "$BASE"',
    );
    expect(workflowText).toContain('e2e-part "$BASE" "$PART" "$PARTS"');
    expect(workflowText).toMatch(
      /e2e-selected:[\s\S]*?matrix:\s+part: \$\{\{ fromJSON\(needs\.e2e-plan\.outputs\.parts\) \}\}/,
    );
    // The coverage of the whole suite stays where the whole suite runs.
    expect(workflowText).toMatch(
      /- run: pnpm test:coverage[^\n]*\n\s+if: needs\.changes\.outputs\.scope != 'selected'/,
    );
  });

  it('writes the time of every test of the first unit run as an artifact, whichever way it runs (#483)', () => {
    // The whole suite with coverage, and the selected tests or all of them.
    const reporters = workflowText.match(
      /--reporter=default --reporter=json --outputFile\.json="\$UNIT_TIMES"/g,
    );
    expect(reporters).toHaveLength(3);
    // The run in the other time zone is a second run of the same tests: no report.
    expect(workflowText).toMatch(/TZ: Pacific\/Kiritimati[\s\S]*?pnpm test\n/);
    expect(workflowText).toMatch(
      /upload-artifact@[0-9a-f]{40} # v[\d.]+\n\s+if: always\(\)\n\s+with:\n\s+name: unit-times\n\s+path: \$\{\{ runner\.temp \}\}\/unit-times\.json/,
    );
  });

  it('caches the browsers of Playwright by its version and installs the system libraries every time, in both E2E jobs (#483)', () => {
    // The system libraries and the download only without a cache.
    expect(
      workflowText.match(
        /playwright install-deps chromium\n\s+if: steps\.browsers\.outputs\.cache-hit == 'true'/g,
      ),
    ).toHaveLength(2);
    expect(
      workflowText.match(
        /playwright install --with-deps chromium\n\s+if: steps\.browsers\.outputs\.cache-hit != 'true'/g,
      ),
    ).toHaveLength(2);
    expect(
      workflowText.match(
        /key: playwright-\$\{\{ runner\.os \}\}-\$\{\{ steps\.playwright\.outputs\.version \}\}/g,
      ),
    ).toHaveLength(2);
    // No install without a condition is left.
    expect(workflowText).not.toMatch(
      /- run: pnpm exec playwright install --with-deps chromium\n(?!\s+if:)/,
    );
  });

  it('caches the browsers of Playwright by its version and installs the system libraries every time, in both E2E jobs and the upgrade check (#483)', () => {
    // The system libraries and the download only without a cache.
    expect(
      workflowText.match(
        /playwright install-deps chromium\n\s+if: steps\.browsers\.outputs\.cache-hit == 'true'/g,
      ),
    ).toHaveLength(3);
    expect(
      workflowText.match(
        /playwright install --with-deps chromium\n\s+if: steps\.browsers\.outputs\.cache-hit != 'true'/g,
      ),
    ).toHaveLength(3);
    expect(
      workflowText.match(
        /key: playwright-\$\{\{ runner\.os \}\}-\$\{\{ steps\.playwright\.outputs\.version \}\}/g,
      ),
    ).toHaveLength(3);
    // No install without a condition is left.
    expect(workflowText).not.toMatch(
      /- run: pnpm exec playwright install --with-deps chromium\n(?!\s+if:)/,
    );
  });
});
