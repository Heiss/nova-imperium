// No pattern for a `<script>` tag in the code (#598): CodeQL reads it as an
// attempt to filter HTML with a regular expression („Bad HTML filtering
// regexp“) and such a pattern is wrong anyway: it misses `</script >` and
// more. A component's scripts come from the compiler (svelte-scripts.ts).
// Only patterns are read, with the TypeScript parser: a regular expression
// literal, and the text given to `new RegExp(...)` or `RegExp(...)`; a string
// that merely contains the tag (a test input) is no pattern.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIRS = ['src', 'scripts', 'e2e'] as const;

// `<`, the slashes and backslashes of an end tag as they stand in the source of a pattern, then the name.
const TAG = /<[\\/]*\s*script/i;

/** Whether a node is a pattern that names a script tag: a regular expression literal, or the text given to `RegExp`. */
function namesScriptTag(node: ts.Node, file: ts.SourceFile): boolean {
  if (ts.isRegularExpressionLiteral(node)) return TAG.test(node.text);
  const isRegExp =
    (ts.isNewExpression(node) || ts.isCallExpression(node)) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'RegExp';
  const first = isRegExp ? node.arguments?.[0] : undefined;
  const text =
    first && (ts.isStringLiteralLike(first) || ts.isTemplateExpression(first));
  return !!text && TAG.test(first.getText(file));
}

/**
 * The lines of the patterns in `code` that name a script tag. A pattern that
 * names the tag holds the text of `TAG`, so a file without it in the whole
 * text is not parsed: one pass over the text instead of a syntax tree.
 */
export function scriptPatterns(code: string): number[] {
  if (!TAG.test(code)) return [];
  const file = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (namesScriptTag(node, file))
      lines.push(
        file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
      );
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

const files = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|js|mjs|cjs)$/.test(f) && !f.includes('node_modules'))
    .map((f) => path.join(dir, f).split(path.sep).join('/'));

describe('no pattern for a script tag (#598)', () => {
  it('finds a literal and the text of RegExp, in any form of the tag, and no plain string', () => {
    const tag = '<' + 'script';
    const end = '<' + '/script';
    expect(
      scriptPatterns(
        [
          `const a = /${tag}[^>]*>/g;`,
          `const b = new RegExp('${end}\\\\s*>', 'i');`,
          `const c = RegExp(\`${tag}\`);`,
          `const d = /<\\/ SCRIPT/i;`,
          `const e = '${tag}>alert(1)</script>';`,
          `expect(html).not.toContain('${tag}>');`,
          'const f = /<style>/;',
        ].join('\n'),
      ),
    ).toEqual([1, 2, 3, 4]);
  });

  it('is true of every file of src/, scripts/ and e2e/', () => {
    const found = DIRS.flatMap((dir) => files(dir)).flatMap((file) =>
      scriptPatterns(readFileSync(path.join(ROOT, file), 'utf8')).map(
        (line) => `${file}:${line}`,
      ),
    );
    expect(found).toEqual([]);
  });
});
