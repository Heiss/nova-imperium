// The ratchet of the short names (#546, owner, 2026-11-30; #543): a name
// has at least 4 characters. ESLint's `id-length` (minimum 4, the
// exceptions in EXCEPTIONS, property names counted too: owner, 2026-12-01) over the files
// `eslint .` checks, and the key of every feature folder under
// src/features/ and src/features/missions/ (the catalog keys) at least 4
// characters too. Today's findings stand in name-floors.txt, one line per
// file (`<path> <count>`) and per short folder (`src/features/<key>/`); the
// list may only shrink (scripts/ratchet.ts).
//
// Not checked (owner, 2026-12-02): the migrations src/server/db/migrations/,
// which are frozen and written to the shape of the schema; and the property
// names on the allow-list ratchets/name-allowlist.txt, names that the code
// does not choose: a contract (`sql` of a migration, `key` of a repository),
// a column of the database, a key of the wire or of the game's own types. Only
// a PROPERTY of that name is exempt (a key, a member, a member of a type); a
// variable, a parameter or a function of that name still counts. The list may
// only shrink without the label owner-review: a name that is new on it fails
// the check of a pull request that does not carry the label.
//
//   node scripts/name-ratchet.ts [<base>]   checks against the base, the
//        branch the change goes into (the CI passes HEAD^1; locally the
//        merge base with origin/main, skipped when it is not fetched)
//   node scripts/name-ratchet.ts --write    lowers name-floors.txt to the
//        findings, never above a line
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint, type Linter } from 'eslint';
import typescript from 'typescript';
import tseslint from 'typescript-eslint';
import { baseOf } from './size-ratchet.ts';
import {
  type Counts,
  ownerAllows,
  OWNER_REVIEW,
  type Ratchet,
  ratchetCommand,
  runRatchetCli,
  textAt,
  trackedFiles,
} from './ratchet.ts';

/** The shortest name allowed. */
export const MIN_LENGTH = 4;

/** The names below MIN_LENGTH that stay allowed ([V], #546). */
export const EXCEPTIONS = ['i', 'j', 'k', 'id'] as const;

/** The ratchet file. */
export const FILE = 'name-floors.txt';

/** The rule `id-length` as the ratchet counts it. */
export const RULE: Linter.RuleEntry = [
  'error',
  { min: MIN_LENGTH, exceptions: [...EXCEPTIONS], properties: 'always' },
];

/** The folders that hold features: their subfolders are the catalog keys. */
export const FEATURE_ROOTS = ['src/features', 'src/features/missions'] as const;

/** How many of the findings in a file are not a property of the allow-list: the code did not choose those. */
function unallowed(
  file: string,
  flagged: readonly Linter.LintMessage[],
  allowed: ReadonlyMap<string, string>,
): number {
  if (allowed.size === 0) return flagged.length;
  const source = typescript.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    typescript.ScriptTarget.Latest,
    true,
  );
  return flagged.filter((message) => {
    const offset = source.getPositionOfLineAndCharacter(
      message.line - 1,
      message.column - 1,
    );
    const name = /^[\w$]+/.exec(source.text.slice(offset))?.[0] ?? '';
    return !(allowed.has(name) && namesProperty(source, offset));
  }).length;
}

/** The short names per file, relative to <root>, as `id-length` finds them. */
export async function shortNames(root: string): Promise<Map<string, number>> {
  // The files `eslint .` skips (eslint.config.js, a JavaScript module).
  const config = pathToFileURL(path.join(root, 'eslint.config.js')).href;
  const { ignores } = (await import(config)) as { ignores: string[] };
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      // Generated files are not written by hand; one that git tracks is.
      {
        ignores: [
          ...ignores,
          MIGRATIONS_GLOB,
          '**/*.gen.ts',
          ...[...trackedFiles(root)]
            .filter((file) => file.endsWith('.gen.ts'))
            .map((file) => `!${file}`),
        ],
      },
      {
        files: ['**/*.ts', '**/*.js', '**/*.mjs', '**/*.cjs'],
        languageOptions: { parser: tseslint.parser },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        rules: { 'id-length': RULE },
      },
    ],
  });
  const allowed = allowlistOf(root);
  const counts = new Map<string, number>();
  for (const result of await eslint.lintFiles(['.'])) {
    const flagged = result.messages.filter(
      (message) => message.ruleId === 'id-length',
    );
    if (!flagged.length) continue;
    const count = unallowed(result.filePath, flagged, allowed);
    if (count)
      counts.set(
        path.relative(root, result.filePath).split(path.sep).join('/'),
        count,
      );
  }
  return counts;
}

/** The allow-list of the property names fixed from outside. */
export const ALLOWLIST_FILE = 'ratchets/name-allowlist.txt';

/** The migrations, which no name check reads: they are frozen. */
const MIGRATIONS_GLOB = 'src/server/db/migrations/**';

/**
 * The allow-list: one name per line, then why it is fixed from outside;
 * comments (`#`) and blank lines apart. A line without a reason, a name of
 * MIN_LENGTH or more, and a name twice throw.
 */
export function parseAllowlist(
  text: string,
  file: string,
): Map<string, string> {
  const names = new Map<string, string>();
  for (const [index, source] of text.split('\n').entries()) {
    const line = source.trim();
    if (!line || line.startsWith('#')) continue;
    const where = `${file}:${index + 1}`;
    const match = /^(\S+)\s+(\S.*)$/.exec(line);
    if (!match)
      throw new Error(`${where}: not "<name> <why it is fixed from outside>"`);
    const name = match[1]!;
    if (name.length >= MIN_LENGTH)
      throw new Error(`${where}: ${name} is not shorter than ${MIN_LENGTH}`);
    if (names.has(name)) throw new Error(`${where}: ${name} again`);
    names.set(name, match[2]!);
  }
  return names;
}

/** The text of a file of the checkout at <root>; empty while the file is missing. */
function textOrEmpty(root: string, file: string): string {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

/** The allow-list of the checkout at <root>; none while the file is missing. */
function allowlistOf(root: string): Map<string, string> {
  return parseAllowlist(textOrEmpty(root, ALLOWLIST_FILE), ALLOWLIST_FILE);
}

/** The kinds of node whose `name` is a property. */
const NAMED_PROPERTIES = [
  typescript.isPropertyAccessExpression,
  typescript.isPropertyAssignment,
  typescript.isPropertyDeclaration,
  typescript.isPropertySignature,
  typescript.isMethodDeclaration,
  typescript.isMethodSignature,
  typescript.isGetAccessorDeclaration,
  typescript.isSetAccessorDeclaration,
  typescript.isEnumMember,
];

/** Whether the identifier at <position> names a property: a key, a member, a member of a type. */
function namesProperty(
  source: typescript.SourceFile,
  position: number,
): boolean {
  const find = (node: typescript.Node): typescript.Node | undefined =>
    node.getStart(source) <= position && position < node.getEnd()
      ? (typescript.forEachChild(node, find) ?? node)
      : undefined;
  const node = find(source);
  const parent = node?.parent;
  if (!node || !parent || !typescript.isIdentifier(node)) return false;
  if (typescript.isBindingElement(parent)) return parent.propertyName === node;
  return (
    NAMED_PROPERTIES.some((matches) => matches(parent)) &&
    (parent as typescript.NamedDeclaration).name === node
  );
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

/**
 * The names that are new on the allow-list against its text on the base, one
 * error each, unless the owner allowed it (label OWNER_REVIEW). A list the
 * base does not have yet has nothing to grow from.
 */
export function allowlistGrowth(
  current: string,
  base: string | undefined,
  ownerRaise: boolean,
): string[] {
  if (base === undefined || ownerRaise) return [];
  const before = parseAllowlist(base, `base:${ALLOWLIST_FILE}`);
  return [...parseAllowlist(current, ALLOWLIST_FILE).keys()]
    .filter((name) => !before.has(name))
    .map(
      (name) =>
        `${ALLOWLIST_FILE}: "${name}" is new on the list. Only the owner adds a name (label ${OWNER_REVIEW}, #546).`,
    );
}

/**
 * The path the allow-list has on every base, written out here on its own: a
 * change that moves the list (ALLOWLIST_FILE somewhere else) fails, so the
 * base is always read where the list has been, and a move does not hide new
 * names from the growth check (review of #665).
 */
const LIST_ON_THE_BASE = 'ratchets/name-allowlist.txt';

/** One error when the allow-list is not at its fixed path. */
export function allowlistPathErrors(file: string): string[] {
  return file === LIST_ON_THE_BASE
    ? []
    : [
        `The allow-list stays at ${LIST_ON_THE_BASE}, not at ${file}: a moved list would hide its new names from the growth check (#546).`,
      ];
}

/** The command: the ratchet of the names, and the growth of the allow-list. */
export async function namesCommand(
  root: string,
  args: readonly string[],
  onCi: boolean,
  labels?: string,
): Promise<number> {
  const code = await ratchetCommand(NAMES, root, args, onCi, labels);
  if (args.includes('--write')) return code;
  const base = baseOf(
    root,
    args.find((value) => value !== '--write'),
    onCi,
  );
  // A list that is gone is an empty one: the names count again, and fewer
  // names on the list is the direction the owner wants.
  const errors = [
    ...allowlistPathErrors(ALLOWLIST_FILE),
    ...allowlistGrowth(
      textOrEmpty(root, ALLOWLIST_FILE),
      base === undefined ? undefined : textAt(root, base, LIST_ON_THE_BASE),
      ownerAllows(labels),
    ),
  ];
  for (const line of errors) console.error(line);
  return errors.length ? 1 : code;
}

if (import.meta.main) await runRatchetCli(namesCommand);
