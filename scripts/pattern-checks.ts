// The checks of the older patterns (#546, owner, 2026-11-30): each pattern
// of okf/architecture/patterns/ that today's code breaks in places gets a
// ratchet of its findings per file in ratchets/, which may only shrink
// (scripts/ratchet.ts). One pass of the TypeScript parser over the
// production files of src/ (no tests, src/test/, generated files or
// src/server/test-helpers.ts), and for pattern 2 the Svelte files too:
//   2 texts     a string with German in it (a German letter or a German
//               function word, [V] the heuristic) outside the text files
//               (*.de.ts, *-texts.ts, src/core/lexicon/) and the
//               migrations src/server/db/migrations/ (frozen, they match the
//               stored data as it was written; owner, 2026-12-02); in a
//               Svelte file its texts, attribute values and the strings of
//               its scripts (owner, 2026-12-01)
//   3 economy   a write to a stock (`x.res`, `x.res.m`, `x.res[k]`:
//               assignment, ++/--, Object.assign) outside src/core/economy.ts
//               and src/core/settle.ts (owner, 2026-12-01; [V] until the
//               Stock context of #575 is built, then outside it)
//   4 missions  `switch (mission)` or `mission === '…'` outside the mission
//               folders src/features/missions/
//   5 battle    Math.random in src/core and src/features
//   6 places    a place id built or read by hand outside src/core/place.ts:
//               `.split('_')`, a template `${…}_${…}_${…}`, a regular
//               expression with \d and _ (the ids are p1_2_3, m…, d…)
//   8 store     `ctx.db` or `.prepare(` outside the repositories
//               src/server/db/repos/ and the migrations
//               src/server/db/migrations/ (owner, 2026-12-01)
//
//   node scripts/pattern-checks.ts [<base>]   checks every ratchet against
//        the base (the CI passes HEAD^1; locally the merge base with
//        origin/main)
//   node scripts/pattern-checks.ts --write    lowers the ratchet files
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import typescript from 'typescript';
import {
  type Counts,
  type Ratchet,
  ratchetCommand,
  runRatchetCli,
  trackedFiles,
} from './ratchet.ts';

/** A pattern check: which files it reads and which node is a finding. */
export interface Pattern {
  /** The number of the pattern page. */
  number: number;
  /** The ratchet file. */
  file: string;
  /** What a finding is, in the plural. */
  what: string;
  /** Whether the check reads the file (a path relative to the root). */
  reads: (file: string) => boolean;
  /** Whether the node is a finding. */
  finds: (node: typescript.Node) => boolean;
  /**
   * A cheap test of the text that every file with a finding passes: a file
   * that fails it is not parsed for this pattern (the whole check is faster
   * under coverage, where it timed out in CI). It may let a file through
   * that has no finding, never keep one back.
   */
  prefilter: (text: string) => boolean;
}

/** The files that may write a stock (pattern 3, until #575). */
export const STOCK_FILES: ReadonlySet<string> = new Set([
  'src/core/economy.ts',
  'src/core/settle.ts',
]);

/** The migrations: frozen, matched to the data as it was written. */
export const MIGRATIONS = 'src/server/db/migrations/';

/** The folders that may use the database (pattern 8). */
export const STORE_FOLDERS = ['src/server/db/repos/', MIGRATIONS] as const;

/** The German letters, and German function words as whole words ([V]). */
export const GERMAN =
  /[äöüÄÖÜß]|\b(?:der|die|das|und|nicht|ist|eine?|mit|auf|wird|sind|von|im|den|dem|des|noch|keine?|oder|zum|zur|bei|nach)\b/;

/** A text that may hold German: the letters and words, or an escape that writes them. */
const MAY_BE_GERMAN = new RegExp(`${GERMAN.source}|\\\\[ux]`);

const nameOf = (node: typescript.Node): string | undefined => {
  if (typescript.isIdentifier(node)) return node.text;
  if (typescript.isPropertyAccessExpression(node)) return node.name.text;
  return undefined;
};

const isProperty = (node: typescript.Node, name: string): boolean =>
  typescript.isPropertyAccessExpression(node) && node.name.text === name;

const isCallOf = (
  node: typescript.Node,
  method: string,
): node is typescript.CallExpression =>
  typescript.isCallExpression(node) && isProperty(node.expression, method);

/** A text of a string or a template, not the module name of an import or export. */
function textOf(node: typescript.Node): string | undefined {
  if (typescript.isStringLiteral(node)) {
    const parent = node.parent;
    if (
      typescript.isImportDeclaration(parent) ||
      typescript.isExportDeclaration(parent)
    )
      return undefined;
    return node.text;
  }
  if (
    typescript.isNoSubstitutionTemplateLiteral(node) ||
    typescript.isTemplateHead(node) ||
    typescript.isTemplateMiddle(node) ||
    typescript.isTemplateTail(node)
  )
    return node.text;
  return undefined;
}

/** A stock: `x.res`, `x.res.m` or `x.res[k]`. */
const isStock = (node: typescript.Node): boolean =>
  isProperty(node, 'res') ||
  ((typescript.isPropertyAccessExpression(node) ||
    typescript.isElementAccessExpression(node)) &&
    isProperty(node.expression, 'res'));

const WRITES = new Set([
  typescript.SyntaxKind.EqualsToken,
  typescript.SyntaxKind.PlusEqualsToken,
  typescript.SyntaxKind.MinusEqualsToken,
  typescript.SyntaxKind.AsteriskEqualsToken,
  typescript.SyntaxKind.SlashEqualsToken,
]);

const STEPS = new Set([
  typescript.SyntaxKind.PlusPlusToken,
  typescript.SyntaxKind.MinusMinusToken,
]);

/** `Object.assign(<stock>, …)`. */
function assignsStock(node: typescript.Node): boolean {
  if (!typescript.isCallExpression(node)) return false;
  const [target] = node.arguments;
  return (
    target !== undefined &&
    isProperty(node.expression, 'assign') &&
    nameOf(
      (node.expression as typescript.PropertyAccessExpression).expression,
    ) === 'Object' &&
    isStock(target)
  );
}

/** A write to a stock. */
function writesStock(node: typescript.Node): boolean {
  if (typescript.isBinaryExpression(node))
    return WRITES.has(node.operatorToken.kind) && isStock(node.left);
  if (
    typescript.isPrefixUnaryExpression(node) ||
    typescript.isPostfixUnaryExpression(node)
  )
    return STEPS.has(node.operator) && isStock(node.operand);
  return assignsStock(node);
}

const COMPARES = new Set([
  typescript.SyntaxKind.EqualsEqualsEqualsToken,
  typescript.SyntaxKind.ExclamationEqualsEqualsToken,
  typescript.SyntaxKind.EqualsEqualsToken,
  typescript.SyntaxKind.ExclamationEqualsToken,
]);

/** `switch (mission)` or a comparison of `mission` with a string. */
function branchesOnMission(node: typescript.Node): boolean {
  if (typescript.isSwitchStatement(node))
    return nameOf(node.expression) === 'mission';
  if (
    !typescript.isBinaryExpression(node) ||
    !COMPARES.has(node.operatorToken.kind)
  )
    return false;
  const { left, right } = node;
  return (
    (nameOf(left) === 'mission' && typescript.isStringLiteralLike(right)) ||
    (nameOf(right) === 'mission' && typescript.isStringLiteralLike(left))
  );
}

/** `Math.random`. */
const usesRandom = (node: typescript.Node): boolean =>
  isProperty(node, 'random') &&
  nameOf((node as typescript.PropertyAccessExpression).expression) === 'Math';

/** A place id built or read by hand. */
function handlesPlaceId(node: typescript.Node): boolean {
  if (isCallOf(node, 'split')) {
    const [first] = node.arguments;
    return (
      first !== undefined &&
      typescript.isStringLiteralLike(first) &&
      first.text === '_'
    );
  }
  if (typescript.isTemplateExpression(node))
    return (
      node.templateSpans.filter((span) => span.literal.text === '_').length >= 2
    );
  return (
    typescript.isRegularExpressionLiteral(node) &&
    /\\d/.test(node.text) &&
    node.text.includes('_')
  );
}

/** `ctx.db` or `.prepare(`. */
const usesDatabase = (node: typescript.Node): boolean =>
  (isProperty(node, 'db') &&
    nameOf((node as typescript.PropertyAccessExpression).expression) ===
      'ctx') ||
  isCallOf(node, 'prepare');

/** The text files of pattern 2 and the migrations, which it does not read. */
const isTextFile = (file: string): boolean =>
  /\.de\.ts$|-texts\.ts$/.test(file) ||
  file.startsWith('src/core/lexicon/') ||
  file.startsWith(MIGRATIONS);

/**
 * A split at "_", a template with two "_" between its parts, or a line with
 * a regular expression that holds \d and "_": plain string tests per line,
 * no scan inside a regular expression (the lint of ReDoS refuses one).
 */
function mayHandlePlaceId(text: string): boolean {
  return (
    /split\s*\(\s*['"`]_/.test(text) ||
    text.includes('}_${') ||
    text.includes('}_`') ||
    text.split('\n').some((line) => line.includes('\\d') && line.includes('_'))
  );
}

/** The checked patterns, by the number of their page. */
export const PATTERNS: readonly Pattern[] = [
  {
    number: 2,
    file: 'ratchets/pattern-02-texts.txt',
    what: 'German strings outside the text files',
    reads: (file) => !isTextFile(file),
    prefilter: (text) => MAY_BE_GERMAN.test(text),
    finds: (node) => {
      const text = textOf(node);
      return text !== undefined && GERMAN.test(text);
    },
  },
  {
    number: 3,
    file: 'ratchets/pattern-03-economy.txt',
    what: 'writes to a stock outside the economy and settle',
    reads: (file) => !STOCK_FILES.has(file),
    prefilter: (text) => /\bres\b/.test(text),
    finds: writesStock,
  },
  {
    number: 4,
    file: 'ratchets/pattern-04-missions.txt',
    what: 'branches on the mission outside the mission folders',
    reads: (file) => !file.startsWith('src/features/missions/'),
    prefilter: (text) => text.includes('mission'),
    finds: branchesOnMission,
  },
  {
    number: 5,
    file: 'ratchets/pattern-05-battle.txt',
    what: 'uses of Math.random in the core and the features',
    reads: (file) => /^src\/(core|features)\//.test(file),
    prefilter: (text) => text.includes('random'),
    finds: usesRandom,
  },
  {
    number: 6,
    file: 'ratchets/pattern-06-places.txt',
    what: 'place ids built or read by hand',
    reads: (file) => file !== 'src/core/place.ts',
    prefilter: mayHandlePlaceId,
    finds: handlesPlaceId,
  },
  {
    number: 8,
    file: 'ratchets/pattern-08-store.txt',
    what: 'database accesses outside the repositories and the migrations',
    reads: (file) => !STORE_FOLDERS.some((folder) => file.startsWith(folder)),
    prefilter: (text) => /\bdb\b/.test(text) || text.includes('prepare'),
    finds: usesDatabase,
  },
];

/** Whether a file of src/ is production code the checks read (TypeScript or Svelte). */
export function isProduction(
  file: string,
  tracked: ReadonlySet<string> = new Set(),
): boolean {
  // A `*.gen.ts` that git tracks is written by hand or committed: it counts.
  const generated = /\.gen\.ts$/.test(file) && !tracked.has(file);
  return (
    /\.(ts|svelte)$/.test(file) &&
    !generated &&
    !/\.(test|d)\.ts$/.test(file) &&
    !file.startsWith('src/test/') &&
    file !== 'src/server/test-helpers.ts'
  );
}

/** The production files of src/ under <root>, relative and sorted. */
export function productionFiles(
  root: string,
  tracked: ReadonlySet<string> = trackedFiles(root),
): string[] {
  return readdirSync(path.join(root, 'src'), {
    recursive: true,
    encoding: 'utf8',
  })
    .map((file) => `src/${file.split(path.sep).join('/')}`)
    .filter((file) => isProduction(file, tracked))
    .sort();
}

/** The keys of a Svelte node that hold no text of the page. */
const NOT_TEXT = new Set(['source', 'leadingComments', 'trailingComments']);

/** A text of a Svelte node: a text of the markup, a string or a template part. */
function svelteText(node: Record<string, unknown>): string | undefined {
  if (node.type === 'Text') return String(node.data);
  if (node.type === 'Literal' && typeof node.value === 'string')
    return node.value;
  if (node.type === 'TemplateElement')
    return String((node.value as { cooked?: string }).cooked ?? '');
  return undefined;
}

/**
 * The German texts of a Svelte file (pattern 2): its markup, its attribute
 * values and the strings of its scripts, not the module names of imports.
 */
export function germanInSvelte(text: string): number {
  // The source holds the letters or words, an escape or an entity (&uuml;)
  // of every German text; without one the file is not parsed.
  if (!MAY_BE_GERMAN.test(text) && !/&#?\w+;/.test(text)) return 0;
  let count = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (node.type === 'Comment') return;
    const found = svelteText(node);
    if (found !== undefined && GERMAN.test(found)) count++;
    for (const [field, child] of Object.entries(node))
      if (!NOT_TEXT.has(field)) visit(child);
  };
  visit(parse(text, { modern: true }));
  return count;
}

/** The findings of each pattern in one source text. */
export function findIn(
  file: string,
  text: string,
  patterns: readonly Pattern[] = PATTERNS,
): Map<number, number> {
  const active = patterns.filter(
    (pattern) => pattern.reads(file) && pattern.prefilter(text),
  );
  const counts = new Map<number, number>();
  if (!active.length) return counts;
  const visit = (node: typescript.Node): void => {
    for (const pattern of active)
      if (pattern.finds(node))
        counts.set(pattern.number, (counts.get(pattern.number) ?? 0) + 1);
    typescript.forEachChild(node, visit);
  };
  visit(
    typescript.createSourceFile(
      file,
      text,
      typescript.ScriptTarget.Latest,
      true,
    ),
  );
  return counts;
}

/** The findings per pattern number and file of the checkout at <root>. */
export function findAll(root: string): Map<number, Map<string, number>> {
  const everything = new Map(
    PATTERNS.map((pattern) => [pattern.number, new Map<string, number>()]),
  );
  for (const file of productionFiles(root)) {
    const text = readFileSync(path.join(root, file), 'utf8');
    const counts = file.endsWith('.svelte')
      ? new Map([[2, germanInSvelte(text)]])
      : findIn(file, text);
    for (const [number, count] of counts)
      if (count) everything.get(number)!.set(file, count);
  }
  return everything;
}

/** The ratchet of each pattern; one pass over the files serves them all. */
export function ratchets(): Ratchet[] {
  let found:
    { root: string; everything: Map<number, Map<string, number>> } | undefined;
  const findingsOf = (root: string, number: number): Counts => {
    if (found?.root !== root) found = { root, everything: findAll(root) };
    return found.everything.get(number)!;
  };
  return PATTERNS.map((pattern) => ({
    file: pattern.file,
    what: pattern.what,
    header: [
      `Pattern ${pattern.number} (okf/architecture/patterns/): the ${pattern.what} per file (#546).`,
      'The list may only shrink; only the owner raises a line. Lower it with: node scripts/pattern-checks.ts --write',
    ],
    find: (root) => findingsOf(root, pattern.number),
  }));
}

/** The command: checks (or lowers) every ratchet of the patterns. */
export async function main(
  root: string,
  args: readonly string[],
  onCi: boolean,
  labels?: string,
): Promise<number> {
  let code = 0;
  for (const ratchet of ratchets())
    code = Math.max(
      code,
      await ratchetCommand(ratchet, root, args, onCi, labels),
    );
  return code;
}

if (import.meta.main) await runRatchetCli(main);
