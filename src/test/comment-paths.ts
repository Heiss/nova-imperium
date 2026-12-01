// The paths a code comment names (#598): every repository path in a `//` or
// `/* */` comment of the code must exist, so a comment cannot point to a file
// that was renamed or never written. Strings are not read: a path in a fixture
// is no reference.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** The directories that are read, relative to the root of the repository. */
const SOURCE_DIRS = ['src', 'scripts', 'e2e'] as const;

/** The comments of TypeScript code, read by its parser. */
export function comments(code: string): string[] {
  const file = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const seen = new Map<number, string>();
  const take = (ranges: ts.CommentRange[] | undefined): void => {
    for (const r of ranges ?? []) seen.set(r.pos, code.slice(r.pos, r.end));
  };
  const visit = (node: ts.Node): void => {
    take(ts.getLeadingCommentRanges(code, node.pos));
    take(ts.getTrailingCommentRanges(code, node.end));
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  return [...seen.entries()].sort(([a], [b]) => a - b).map(([, c]) => c);
}

/** The code of the `<script>` blocks of a Svelte component. */
export const scripts = (code: string): string[] =>
  [...code.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);

/**
 * The paths a comment names: from the root of the repository (its first part
 * is one of `roots`), or relative to the file (`./`, `../`). A pattern with
 * `*`, `<` or `{` names no single file and is left out.
 */
export function namedPaths(text: string, roots: readonly string[]): string[] {
  const out: string[] = [];
  for (const [p] of text.matchAll(/(?:\.{1,2}\/|[\w.-]+\/)[\w.*<>{}/-]*\w/g)) {
    if (/[*<>{}]/.test(p)) continue;
    const first = p.split('/')[0]!;
    if (first === '.' || first === '..' || roots.includes(first)) out.push(p);
  }
  return out;
}

/** The files of the code below `dir` (TypeScript and Svelte), relative to `root`. */
function files(root: string, dir: string): string[] {
  return readdirSync(path.join(root, dir), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((f) => /\.(ts|svelte)$/.test(f) && !f.includes('node_modules'))
    .map((f) => path.join(dir, f));
}

/** Every path a comment of the code names that does not exist, as `file: path`. */
export function danglingPaths(root: string): string[] {
  // The top directories git keeps: `reports/` and the like are written by a run.
  const roots = [
    ...new Set(
      execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
        .split('\n')
        .filter((f) => f.includes('/'))
        .map((f) => f.split('/')[0]!),
    ),
  ];
  const missing = (file: string, text: string): string[] =>
    namedPaths(text, roots).filter((p) => {
      const rel = p.startsWith('./') || p.startsWith('../');
      return !existsSync(path.join(root, rel ? path.dirname(file) : '', p));
    });
  const out: string[] = [];
  for (const file of SOURCE_DIRS.flatMap((d) => files(root, d))) {
    const code = readFileSync(path.join(root, file), 'utf8');
    // Parsed only when the text names a missing path somewhere: fast.
    if (!missing(file, code).length) continue;
    const parts = file.endsWith('.svelte') ? scripts(code) : [code];
    for (const text of parts.flatMap(comments))
      out.push(...missing(file, text).map((p) => `${file}: ${p}`));
  }
  return out;
}
