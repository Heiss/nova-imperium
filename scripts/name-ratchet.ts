// The ratchet of the short names (#546, owner, 2026-11-30; #543): a name
// has at least 4 characters. ESLint's `id-length` (minimum 4, the
// exceptions in EXCEPTIONS, property names not counted) over the files
// `eslint .` checks, and the key of every feature folder under
// src/features/ and src/features/missions/ (the catalog keys) at least 4
// characters too. Today's findings stand in name-floors.txt, one line per
// file (`<path> <count>`) and per short folder (`src/features/<key>/`); the
// list may only shrink (scripts/ratchet.ts).
//
//   node scripts/name-ratchet.ts [<base>]   checks against the base, the
//        branch the change goes into (the CI passes HEAD^1; locally the
//        merge base with origin/main, skipped when it is not fetched)
//   node scripts/name-ratchet.ts --write    lowers name-floors.txt to the
//        findings, never above a line
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { runCli } from './cli.ts';
import { type Counts, type Ratchet, runRatchet } from './ratchet.ts';
import { baseOf } from './size-ratchet.ts';

/** The shortest name allowed. */
export const MIN_LENGTH = 4;

/** The names below MIN_LENGTH that stay allowed ([V], #546). */
export const EXCEPTIONS = ['i', 'j', 'k', 'id'] as const;

/** The ratchet file. */
export const FILE = 'name-floors.txt';

/** The rule `id-length` as the ratchet counts it. */
export const RULE: Linter.RuleEntry = [
  'error',
  { min: MIN_LENGTH, exceptions: [...EXCEPTIONS], properties: 'never' },
];

/** The folders that hold features: their subfolders are the catalog keys. */
export const FEATURE_ROOTS = ['src/features', 'src/features/missions'] as const;

/** The short names per file, relative to <root>, as `id-length` finds them. */
export async function shortNames(root: string): Promise<Map<string, number>> {
  // The files `eslint .` skips (eslint.config.js, a JavaScript module).
  const config = pathToFileURL(path.join(root, 'eslint.config.js')).href;
  const { ignores } = (await import(config)) as { ignores: string[] };
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      // Generated files are not written by hand.
      { ignores: [...ignores, '**/*.gen.ts'] },
      {
        files: ['**/*.ts', '**/*.js', '**/*.mjs', '**/*.cjs'],
        languageOptions: { parser: tseslint.parser },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        rules: { 'id-length': RULE },
      },
    ],
  });
  const counts = new Map<string, number>();
  for (const result of await eslint.lintFiles(['.'])) {
    const count = result.messages.filter(
      (message) => message.ruleId === 'id-length',
    ).length;
    if (count)
      counts.set(
        path.relative(root, result.filePath).split(path.sep).join('/'),
        count,
      );
  }
  return counts;
}

/** The feature folders whose key is shorter than MIN_LENGTH, as `<folder>/`. */
export function shortKeys(root: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const parent of FEATURE_ROOTS) {
    for (const entry of readdirSync(path.join(root, parent), {
      withFileTypes: true,
    })) {
      if (!entry.isDirectory() || entry.name === 'missions') continue;
      if (entry.name.length < MIN_LENGTH)
        counts.set(`${parent}/${entry.name}/`, 1);
    }
  }
  return counts;
}

/** Every finding: the short names per file and the short folder keys. */
export async function findNames(root: string): Promise<Counts> {
  return new Map([...(await shortNames(root)), ...shortKeys(root)]);
}

/** The ratchet of the short names. */
export const NAMES: Ratchet = {
  file: FILE,
  what: `names shorter than ${MIN_LENGTH}`,
  header: [
    `The names shorter than ${MIN_LENGTH} characters per file, and the feature folders with a key shorter than ${MIN_LENGTH} (#546).`,
    'The list may only shrink; only the owner raises a line. Lower it with: node scripts/name-ratchet.ts --write',
  ],
  find: findNames,
};

/** The command: checks or lowers name-floors.txt. */
export async function main(
  root: string,
  args: readonly string[],
  onCi: boolean,
): Promise<number> {
  const write = args.includes('--write');
  const given = args.find((value) => value !== '--write');
  const { code, lines } = await runRatchet(
    root,
    NAMES,
    { base: baseOf(root, given, onCi), write },
    {
      read: (file) => readFileSync(path.join(root, file), 'utf8'),
      save: (file, text) => writeFileSync(path.join(root, file), text),
    },
  );
  for (const line of lines) (code ? console.error : console.log)(line);
  return code;
}

if (import.meta.main) {
  const done = await main(
    process.cwd(),
    process.argv.slice(2),
    process.env.CI === 'true',
  ).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  });
  runCli(() => done);
}
