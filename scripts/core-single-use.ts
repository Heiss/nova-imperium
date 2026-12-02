// The ratchet of the core files that only one feature uses (#546, owner,
// 2026-11-30; #542): the rules shared by the features live in src/core, and
// a file there that only one feature imports belongs in that feature's
// folder. A file of src/core (not a test, not generated) is a finding when
// exactly one feature (src/features/<key>/ or src/features/missions/<key>/)
// imports it, tests left out; imports from the core, the server and the
// browser do not count ([V]: as in pattern 1, a rule stays in the folder of
// its entry until a second one needs it).
// The import graph is the one of dependency-cruiser (.dependency-cruiser.cjs,
// type-only imports included). Today's findings stand in core-single-use.txt,
// one path per line; the list may only shrink (scripts/ratchet.ts).
//
//   node scripts/core-single-use.ts [<base>]   checks against the base (the
//        CI passes HEAD^1; locally the merge base with origin/main)
//   node scripts/core-single-use.ts --write    lowers core-single-use.txt
import { createRequire } from 'node:module';
import path from 'node:path';
import { cruise, type ICruiseResult } from 'dependency-cruiser';
import { type Counts, type Ratchet, ratchetCli } from './ratchet.ts';

/** The ratchet file. */
export const FILE = 'core-single-use.txt';

/** A module of the import graph: its path and the paths it imports. */
export interface Module {
  source: string;
  imports: readonly string[];
}

/** The feature a file belongs to (`<key>` or `missions/<key>`), else undefined. */
export function featureOf(file: string): string | undefined {
  return /^src\/features\/(missions\/[^/]+|[^/]+)\//.exec(file)?.[1];
}

const isTest = (file: string): boolean =>
  /\.test\.ts$/.test(file) || file.startsWith('src/test/');

/** Whether a file of src/core counts: no test, not generated. */
const counted = (file: string): boolean =>
  file.startsWith('src/core/') && !isTest(file) && !file.endsWith('.gen.ts');

/** The features among the importers of each counted core file, tests left out. */
function featureUsers(modules: readonly Module[]): Map<string, Set<string>> {
  const users = new Map<string, Set<string>>();
  for (const module of modules) {
    const feature = featureOf(module.source);
    if (feature === undefined || isTest(module.source)) continue;
    for (const target of module.imports.filter(counted)) {
      const seen = users.get(target) ?? new Set<string>();
      users.set(target, seen.add(feature));
    }
  }
  return users;
}

/** The files of src/core that exactly one feature imports, with that feature. */
export function singleUse(modules: readonly Module[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const [file, seen] of featureUsers(modules))
    if (seen.size === 1) found.set(file, [...seen][0]!);
  return found;
}

/** The import graph of src under <root>, with the options of the repository. */
export async function modulesOf(root: string): Promise<Module[]> {
  const config = createRequire(import.meta.url)(
    path.join(root, '.dependency-cruiser.cjs'),
  ) as { options: Record<string, unknown> };
  const previous = process.cwd();
  process.chdir(root);
  try {
    const { output } = await cruise(['src'], {
      ...config.options,
      validate: false,
    });
    return (output as ICruiseResult).modules.map((module) => ({
      source: module.source,
      imports: module.dependencies.map((dependency) => dependency.resolved),
    }));
  } finally {
    process.chdir(previous);
  }
}

/** The ratchet of the single-use core files. */
export const CORE: Ratchet = {
  file: FILE,
  what: 'core files that exactly one feature imports',
  header: [
    'The files of src/core that exactly one feature imports, tests and the imports of core, server and browser left out (#546): each belongs in its feature folder.',
    'The list may only shrink; only the owner adds a line. Lower it with: node scripts/core-single-use.ts --write',
  ],
  bare: true,
  find: async (root): Promise<Counts> =>
    new Map(
      [...singleUse(await modulesOf(root)).keys()].map((file) => [file, 1]),
    ),
};

if (import.meta.main) await ratchetCli(CORE);
