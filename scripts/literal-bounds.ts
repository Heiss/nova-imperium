// Mutation test (#772): its test runs under Stryker, so every line is mutated.
// The ratchet of the limits written as numbers (#581; owner, 2026-12-01:
// every limit is one constant in src/core, no numeric literal as a bound).
// Counted per file of src/client, src/core, src/features and src/server,
// tests and generated files left out:
//
//   str(v, 20), int(v, 1, 1e9)      a number as the bound of the helpers of
//                                   src/server/game/context.ts (any argument
//                                   after the first)
//   maxlength="20", min={1}         a number in maxlength, minlength, min or
//                                   max of a Svelte component
//
// literal-bounds.txt holds today's findings and may only shrink
// (scripts/ratchet.ts, the mechanics of #546); at zero it is empty and the
// rule is a hard error.
//
//   node scripts/literal-bounds.ts <base>    the CI: the base of the change
//   node scripts/literal-bounds.ts           the merge base with origin/main
//   node scripts/literal-bounds.ts --write   lowers the file to the findings
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import typescript from 'typescript';
import { type Counts, type Ratchet, ratchetCli } from './ratchet.ts';

/** The ratchet file. */
export const FILE = 'literal-bounds.txt';

/** The folders whose files are counted. */
export const ROOTS = ['src/client', 'src/core', 'src/features', 'src/server'];

/** The helpers whose bounds are counted. */
const BOUNDED = new Set(['str', 'int']);

/** The names of the bound attributes of a Svelte component, whatever the case. */
const SVELTE_ATTRIBUTE = /(?<![\w-])(?:maxlength|minlength|min|max)(?=\s*=)/gi;

/** What may stand between the `=` of a bound attribute and its number: quotes, braces, parentheses, signs, spaces. */
const BEFORE_NUMBER = new Set([...'"\'{}()+- \t\r\n']);

/** Whether a file of the repository is counted: code of the roots, no test. */
export function counted(file: string): boolean {
  return (
    (file.endsWith('.ts') || file.endsWith('.svelte')) &&
    !file.endsWith('.test.ts') &&
    !file.endsWith('.gen.ts') &&
    !file.endsWith('/test-helpers.ts') &&
    !file.startsWith('src/test/')
  );
}

/**
 * Whether an expression is a number written out, however it is wrapped:
 * `20`, `1e9`, `(20)`, `-1`, `+20`, `2 * 10`, `20 as number`. An expression
 * with a name in it (`MAX - 1`) is no number: the limit is a constant then.
 */
function isNumber(node: typescript.Node): boolean {
  if (typescript.isNumericLiteral(node)) return true;
  if (
    typescript.isParenthesizedExpression(node) ||
    typescript.isAsExpression(node) ||
    typescript.isNonNullExpression(node) ||
    typescript.isSatisfiesExpression(node)
  )
    return isNumber(node.expression);
  if (typescript.isPrefixUnaryExpression(node)) return isNumber(node.operand);
  if (typescript.isBinaryExpression(node))
    return isNumber(node.left) && isNumber(node.right);
  return false;
}

/** The named imports of a script: the local name and the name it has where it comes from. */
function namedImports(source: typescript.SourceFile): [string, string][] {
  return source.statements
    .filter(typescript.isImportDeclaration)
    .map((statement) => statement.importClause?.namedBindings)
    .filter((bindings) => bindings !== undefined)
    .filter(typescript.isNamedImports)
    .flatMap((bindings) =>
      bindings.elements.map((element): [string, string] => [
        element.name.text,
        (element.propertyName ?? element.name).text,
      ]),
    );
}

/** The local names under which `str` and `int` are imported, by an alias too. */
function importedHelpers(source: typescript.SourceFile): {
  names: Set<string>;
} {
  const names = new Set(BOUNDED);
  for (const [local, original] of namedImports(source))
    if (BOUNDED.has(original)) names.add(local);
  return { names };
}

/** The name a call is made by: `str(…)`, `ctx.str(…)` or `context.str(…)`; undefined for any other callee. */
function calleeOf(node: typescript.CallExpression): string | undefined {
  const callee = node.expression;
  if (typescript.isIdentifier(callee)) return callee.text;
  if (typescript.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

/** Whether the node is a call of `clean(…)`: the typed name that is cut afterwards. */
const isCleanCall = (node: typescript.Node): boolean =>
  typescript.isCallExpression(node) &&
  typescript.isIdentifier(node.expression) &&
  node.expression.text === 'clean';

/**
 * The bounds written as numbers below a node: after the first argument of a
 * call of `str` or `int` (as a function, a method or an import under another
 * name), and the end of the cut `clean(x).slice(0, N)` of a typed name.
 */
function boundsBelow(
  node: typescript.Node,
  helpers: ReturnType<typeof importedHelpers>,
): number {
  let total = typescript.isCallExpression(node)
    ? boundsOfCall(node, helpers)
    : 0;
  typescript.forEachChild(node, (child) => {
    total += boundsBelow(child, helpers);
  });
  return total;
}

/** The bounds written as numbers in one call, not below it. */
function boundsOfCall(
  node: typescript.CallExpression,
  helpers: ReturnType<typeof importedHelpers>,
): number {
  const callee = calleeOf(node);
  if (callee !== undefined && helpers.names.has(callee))
    return node.arguments.slice(1).filter(isNumber).length;
  return callee === 'slice' && isCleanSliceTo(node) ? 1 : 0;
}

/** `clean(x).slice(0, N)`: the end of the cut is a number. */
function isCleanSliceTo(node: typescript.CallExpression): boolean {
  return (
    typescript.isPropertyAccessExpression(node.expression) &&
    isCleanCall(node.expression.expression) &&
    node.arguments[1] !== undefined &&
    isNumber(node.arguments[1])
  );
}

/** The bounds written as numbers in the calls of `str` and `int` of a script. */
export const countCalls = (code: string): number => {
  const source = typescript.createSourceFile(
    'bounds.ts',
    code,
    typescript.ScriptTarget.Latest,
    true,
  );
  return boundsBelow(source, importedHelpers(source));
};

/** The bounds written as numbers in a Svelte component, whatever the spacing, quotes and case. */
export function countSvelte(text: string): number {
  let total = 0;
  for (const found of text.matchAll(SVELTE_ATTRIBUTE)) {
    let cursor = found.index + found[0].length;
    while (/\s/.test(text[cursor] ?? '')) cursor++;
    cursor++; // the "="
    while (BEFORE_NUMBER.has(text[cursor] ?? '')) cursor++;
    if (/\d/.test(text[cursor] ?? '')) total++;
  }
  return total;
}

/** The findings of a file by its name and content. */
export const countFile = (file: string, text: string): number =>
  file.endsWith('.svelte') ? countSvelte(text) : countCalls(text);

/** The counted files under the roots of the checkout at <root>. */
export function files(root: string): string[] {
  return ROOTS.flatMap((folder) =>
    readdirSync(path.join(root, folder), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path
          .relative(root, path.join(entry.parentPath, entry.name))
          .split(path.sep)
          .join('/'),
      ),
  )
    .filter(counted)
    .sort();
}

/** Every file with bounds written as numbers, and how many. */
export function findBounds(root: string): Counts {
  const found = new Map<string, number>();
  for (const file of files(root)) {
    const total = countFile(file, readFileSync(path.join(root, file), 'utf8'));
    if (total) found.set(file, total);
  }
  return found;
}

/** The ratchet of the limits written as numbers. */
export const BOUNDS: Ratchet = {
  file: FILE,
  what: 'bounds written as numbers',
  header: [
    'The bounds written as numbers per file: in str()/int() and in maxlength, minlength, min, max of Svelte (#581).',
    'Use a constant of src/core instead. The list may only shrink; lower it with: node scripts/literal-bounds.ts --write',
  ],
  find: findBounds,
};

if (import.meta.main) await ratchetCli(BOUNDS);
