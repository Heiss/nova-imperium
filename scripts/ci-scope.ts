// What a pull request has to test (#655; owner, 2026-12-02): the unit tests
// the changed files can reach, the E2E smoke test and the specs of the areas
// a change touches; everything at night and in the release pull request.
// This script decides from the changed files and the tables of
// ci-scope.json; it never decides "nothing": an unknown base, a shallow
// checkout or any error runs everything [V].
//
//   node scripts/ci-scope.ts unit  [<base>]   the test files, or ALL
//   node scripts/ci-scope.ts e2e   [<base>]   the spec files, or ALL
//
// <base> is the commit the changes are measured against (default: the
// merge base with origin/main). Output: one file per line, or the one word
// ALL when everything runs.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from './cli.ts';
import { PARTS, partOf, type Plan, PLAN_FILE } from './e2e-shards.ts';

/** The tables of ci-scope.json. */
export interface Scope {
  /** A change of such a path runs every unit test. */
  everything: string[];
  /** Tests that read the tree by fs, git or a dynamic import: run on every pull request. */
  always: string[];
  /** Tests that read files by fs: they run when a changed file matches one of their globs. */
  reads: Record<string, string[]>;
  /** Tests that use fs, child processes or dynamic imports only on data of their own (a temporary folder). */
  isolated: string[];
  /** Tests that read the source tree, under Stryker (src/test/stryker-tests.test.ts). */
  stryker: {
    /** Left out of Stryker's runs: the instrumented copy of a source file fails them. */
    excluded: string[];
    /** Passed a dry run with every file instrumented; they run under Stryker. */
    robust: string[];
  };
}

/** The tables of the E2E selection (e2e/areas.json). */
export interface Areas {
  /** The specs of the smoke test: every pull request runs them. */
  smoke: string[];
  /** A change of such a path runs every spec (the build, the server, the test setup). */
  everything: string[];
  /** Paths used by many areas whose change runs the smoke test and the unit tests only. */
  shared: string[];
  /** The area of the specs: the paths a spec depends on. */
  areas: Record<string, { paths: string[]; specs: string[] }>;
}

export const SCOPE_FILE = 'ci-scope.json';
export const AREAS_FILE = 'e2e/areas.json';

/** Whether a file matches one of the globs (`**` crosses folders). */
export function matches(file: string, globs: readonly string[]): boolean {
  return globs.some((glob) => path.posix.matchesGlob(file, glob));
}

/** The files that depend on others, by file: the reverse of the import graph. */
export type Dependents = ReadonlyMap<string, readonly string[]>;

export interface Cruise {
  modules: {
    source: string;
    dependencies: { resolved: string }[];
  }[];
}

/** The reverse import graph of a dependency-cruiser JSON report. */
export function dependentsOf(report: Cruise): Dependents {
  const reverse = new Map<string, string[]>();
  for (const module of report.modules)
    for (const dependency of module.dependencies) {
      const list = reverse.get(dependency.resolved) ?? [];
      list.push(module.source);
      reverse.set(dependency.resolved, list);
    }
  return reverse;
}

/** Every file that reaches one of the files by imports, the files themselves too. */
export function reaching(
  files: readonly string[],
  dependents: Dependents,
): Set<string> {
  const seen = new Set(files);
  const stack = [...files];
  for (let file = stack.pop(); file !== undefined; file = stack.pop())
    for (const next of dependents.get(file) ?? [])
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
  return seen;
}

/** The answer: everything, or the listed files. */
export type Selection =
  { complete: true; reason: string } | { complete: false; files: string[] };

const isTest = (file: string): boolean => /\.test\.ts$/.test(file);

/** The unit tests a change has to run [V]. */
export function unitTests(
  changed: readonly string[] | null,
  scope: Scope,
  dependents: Dependents,
  tests: readonly string[],
): Selection {
  if (changed === null)
    return { complete: true, reason: 'the changed files are not known' };
  const trigger = changed.find((file) => matches(file, scope.everything));
  if (trigger !== undefined)
    return {
      complete: true,
      reason: `${trigger} is in the table "everything"`,
    };
  const reached = reaching(changed, dependents);
  const picked = tests.filter(
    (test) =>
      reached.has(test) ||
      scope.always.includes(test) ||
      changed.some((file) => matches(file, scope.reads[test] ?? [])),
  );
  return { complete: false, files: picked.sort() };
}

/** The specs of the areas a change touches. */
function specsOfTouched(changed: readonly string[], areas: Areas): string[] {
  return Object.values(areas.areas)
    .filter((area) =>
      changed.some(
        (file) => matches(file, area.paths) || area.specs.includes(file),
      ),
    )
    .flatMap((area) => area.specs);
}

/** The E2E specs a change has to run [V]: the smoke set and the specs of the areas it touches. */
export function e2eSpecs(
  changed: readonly string[] | null,
  areas: Areas,
  specs: readonly string[],
): Selection {
  if (changed === null)
    return { complete: true, reason: 'the changed files are not known' };
  const trigger = changed.find((file) => matches(file, areas.everything));
  if (trigger !== undefined)
    return {
      complete: true,
      reason: `${trigger} is in the table "everything"`,
    };
  // A spec that changed runs itself, whatever its area.
  const ownSpecs = changed.filter((file) => file.endsWith('.spec.ts'));
  const picked = new Set([
    ...areas.smoke,
    ...specsOfTouched(changed, areas),
    ...ownSpecs,
  ]);
  return {
    complete: false,
    files: [...picked].filter((entry) => specs.includes(entry)).sort(),
  };
}

/** A selection of at most this many specs runs in one job; a larger one in the parts of the whole suite [V]. */
export const SMALL_SELECTION = 8;

/**
 * How many parallel E2E jobs a selection gets: one for the smoke set and a
 * few specs, the parts of the whole suite (PARTS) for a larger one and for
 * everything, so a big selection is no slower than the old four parts.
 */
export function e2eParts(selection: Selection): number {
  return !selection.complete && selection.files.length <= SMALL_SELECTION
    ? 1
    : PARTS;
}

/**
 * The specs of part <part> of <parts>: the selection shared out by the plan
 * of the whole suite (e2e/shards.json, the measured time of every spec; a
 * spec the plan does not know goes to the part its name hashes to), or all
 * of it when there is one part.
 */
export function e2ePartFiles(
  selection: Selection,
  specs: readonly string[],
  plan: Plan,
  part: number,
  parts: number,
): string[] {
  const chosen = selection.complete ? [...specs] : selection.files;
  return parts <= 1
    ? chosen
    : chosen.filter((spec) => partOf(spec, plan) === part);
}

/** The tables, read from the repository. */
export function readTables(root = '.'): { scope: Scope; areas: Areas } {
  const read = <T>(file: string): T =>
    JSON.parse(readFileSync(path.join(root, file), 'utf8')) as T;
  return { scope: read<Scope>(SCOPE_FILE), areas: read<Areas>(AREAS_FILE) };
}

const gitText = (...args: string[]): string =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/**
 * The files changed against <base> (default: the merge base with
 * origin/main), or null when they cannot be known: the base is missing, the
 * checkout is shallow without it, git fails.
 */
export function changedFiles(base?: string): string[] | null {
  try {
    const from = base ?? gitText('merge-base', 'origin/main', 'HEAD').trim();
    if (from === '') return null;
    return gitText('diff', '--name-only', '--no-renames', from, 'HEAD')
      .split('\n')
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** The tracked files of the repository. */
export const trackedFiles = (): string[] =>
  gitText('ls-files', '-z').split('\0').filter(Boolean);

/** The import graph of the repository (dependency-cruiser, as `pnpm lint:deps`). */
export function cruise(): Cruise {
  const json = execFileSync(
    'npx',
    [
      'depcruise',
      'src',
      'e2e',
      'scripts',
      '--config',
      '.dependency-cruiser.cjs',
      '--output-type',
      'json',
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(json) as Cruise;
}

function main(): number {
  const [what, base, part, parts] = process.argv.slice(2);
  const kinds = ['unit', 'e2e', 'e2e-parts', 'e2e-part'];
  if (!what || !kinds.includes(what)) {
    console.error(
      'Usage: ci-scope.ts unit|e2e|e2e-parts [<base>] | e2e-part <base> <part> <parts>',
    );
    return 1;
  }
  const { scope, areas } = readTables();
  const changed = changedFiles(base);
  const files = trackedFiles();
  const specs = files.filter((file) => file.endsWith('.spec.ts'));
  const selection =
    what === 'unit'
      ? changed === null
        ? unitTests(null, scope, new Map(), [])
        : unitTests(
            changed,
            scope,
            dependentsOf(cruise()),
            files.filter((file) => isTest(file) && file.startsWith('src/')),
          )
      : e2eSpecs(changed, areas, specs);
  if (what === 'e2e-parts') {
    console.log(
      JSON.stringify(
        Array.from(
          { length: e2eParts(selection) },
          (_unused, index) => index + 1,
        ),
      ),
    );
    return 0;
  }
  if (what === 'e2e-part') {
    const plan = JSON.parse(readFileSync(PLAN_FILE, 'utf8')) as Plan;
    console.log(
      e2ePartFiles(selection, specs, plan, Number(part), Number(parts)).join(
        '\n',
      ),
    );
    return 0;
  }
  if (selection.complete) {
    console.error(`Everything runs: ${selection.reason}.`);
    console.log('ALL');
  } else console.log(selection.files.join('\n'));
  return 0;
}

if (import.meta.main) runCli(main);
