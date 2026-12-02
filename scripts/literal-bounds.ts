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

/** A number in a bound attribute of a Svelte component. */
const SVELTE_BOUND = /(?<![\w-])(?:maxlength|minlength|min|max)=["{]?-?\d/g;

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

/** Whether an argument is a number written out: `20`, `1e9`, `-1`. */
const isNumber = (node: typescript.Expression): boolean =>
  typescript.isNumericLiteral(node) ||
  (typescript.isPrefixUnaryExpression(node) &&
    node.operator === typescript.SyntaxKind.MinusToken &&
    typescript.isNumericLiteral(node.operand));

/** The bounds written as numbers in the calls of `str` and `int` below a node. */
function boundsBelow(node: typescript.Node): number {
  let total =
    typescript.isCallExpression(node) &&
    typescript.isIdentifier(node.expression) &&
    BOUNDED.has(node.expression.text)
      ? node.arguments.slice(1).filter(isNumber).length
      : 0;
  typescript.forEachChild(node, (child) => {
    total += boundsBelow(child);
  });
  return total;
}

/** The bounds written as numbers in the calls of `str` and `int` of a script. */
export const countCalls = (code: string): number =>
  boundsBelow(
    typescript.createSourceFile(
      'bounds.ts',
      code,
      typescript.ScriptTarget.Latest,
    ),
  );

/** The bounds written as numbers in a Svelte component. */
export const countSvelte = (text: string): number =>
  text.match(SVELTE_BOUND)?.length ?? 0;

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
