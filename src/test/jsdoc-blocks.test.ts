// One doc comment per declaration (#602): a `/** … */` block followed by
// nothing but white space and another `/**` is an old text left in place or
// the doc of a declaration that moved away. Read with the TypeScript parser
// (the script blocks of a Svelte component), so a string is never a comment.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '..');

/** The 1-based lines of every doc block that directly follows another one. */
function doubled(code: string): number[] {
  const file = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const lines = new Set<number>();
  const isDoc = (r: ts.CommentRange): boolean => code.startsWith('/**', r.pos);
  const visit = (node: ts.Node): void => {
    const ranges = ts.getLeadingCommentRanges(code, node.pos) ?? [];
    for (let i = 1; i < ranges.length; i++) {
      const [a, b] = [ranges[i - 1]!, ranges[i]!];
      if (isDoc(a) && isDoc(b) && !code.slice(a.end, b.pos).trim())
        lines.add(file.getLineAndCharacterOfPosition(b.pos).line + 1);
    }
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  return [...lines];
}

/** The code of a file: a component's script blocks, else the whole file. */
const scriptsOf = (file: string, code: string): string[] =>
  file.endsWith('.svelte')
    ? [...code.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    : [code];

describe('the doc comments of the code (#602)', () => {
  it('finds a doc block directly after another, not after a line comment or code', () => {
    const code = [
      '/** old */',
      '/** new */',
      'const a = 1;',
      '// a note',
      '/** b */',
      'const b = "/** not */ /** a comment */";',
      '/** c */',
      'const c = 2;',
      '/** d */ /** e */ const d = 3;',
    ].join('\n');
    expect(doubled(code).sort()).toEqual([2, 9]);
  });

  it('has no doc block directly after another one in src/', () => {
    const found = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|svelte)$/.test(f))
      .flatMap((f) => {
        const code = readFileSync(path.join(SRC, f), 'utf8');
        // Parsed only when the text can hold such a pair: fast.
        if (!/\*\/\s*\/\*\*/.test(code)) return [];
        return scriptsOf(f, code).flatMap((part) =>
          doubled(part).map((line) => `${f}:${line}`),
        );
      });
    expect(found).toEqual([]);
  });
});
