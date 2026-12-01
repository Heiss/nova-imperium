// The ratchet of the type escapes (#560; owner, 2026-12-01): the escapes that
// switch the compiler's check off may not grow in src/client (with the
// .svelte files), src/server and src/core, file by file, against the base the
// change goes into, like scripts/size-ratchet.ts. Counted per file:
//
//   x as T         a type assertion, except `as const`; also `<T>x`
//   x!             a non-null assertion
//   any            the type `any`
//   a switched-off check: the words @ts-ignore, @ts-expect-error, the
//                  one of no check and eslint-disable, wherever they stand
//                  (SWITCHED_OFF below)
//
// Tests are not counted (`*.test.ts`, src/test/, test-helpers.ts, generated
// files). A file with fewer escapes than on its base lowers its own limit
// once it is on main; a new file starts at none. Of a .svelte file only the
// <script> blocks are counted; the markup comes with the lint of part 6 [V].
//
//   node scripts/type-escapes.ts <base>   the CI: the base of the pull request
//   node scripts/type-escapes.ts          the merge base with origin/main
//                                         (pnpm lint:escapes, pnpm check)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { runCli } from './cli.ts';
import { baseOf, git, ratchetMain } from './size-ratchet.ts';

/** The folders whose files are counted. */
export const ROOTS = ['src/client/', 'src/server/', 'src/core/'];

/** The words of a switched-off check. */
const SWITCHED_OFF = /@ts-(?:ignore|expect-error|nocheck)|eslint-disable/g;

/** Whether a file of the repository is counted: code of the roots, no test. */
export function counted(file: string): boolean {
  return (
    ROOTS.some((root) => file.startsWith(root)) &&
    (file.endsWith('.ts') || file.endsWith('.svelte')) &&
    !file.endsWith('.test.ts') &&
    !file.endsWith('.gen.ts') &&
    !file.startsWith('src/test/') &&
    !file.endsWith('/test-helpers.ts')
  );
}

/** The content of the <script> blocks of a Svelte component, one after the other. */
export function scriptsOf(svelte: string): string {
  const parts: string[] = [];
  let at = svelte.indexOf('<script');
  while (at !== -1) {
    const open = svelte.indexOf('>', at);
    const close = svelte.indexOf('</script>', open);
    if (open === -1 || close === -1) break;
    parts.push(svelte.slice(open + 1, close));
    at = svelte.indexOf('<script', close);
  }
  return parts.join('\n');
}

/** Whether a node of the syntax tree is an escape. */
function isEscape(node: ts.Node): boolean {
  if (ts.isAsExpression(node))
    return !(
      ts.isTypeReferenceNode(node.type) &&
      ts.isIdentifier(node.type.typeName) &&
      node.type.typeName.text === 'const'
    );
  return (
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node) ||
    node.kind === ts.SyntaxKind.AnyKeyword
  );
}

/** The escapes of the code of a TypeScript file. */
export function countCode(code: string): number {
  const source = ts.createSourceFile(
    'file.ts',
    code,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  let n = 0;
  const visit = (node: ts.Node): void => {
    if (isEscape(node)) n++;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return n + (code.match(SWITCHED_OFF)?.length ?? 0);
}

/** The escapes of a file of the repository, by its name and content. */
export const countFile = (file: string, text: string): number =>
  countCode(file.endsWith('.svelte') ? scriptsOf(text) : text);

/** A counted file that differs from the base, with its name on the base. */
export interface Changed {
  file: string;
  /** Its name on the base; undefined for a new file. */
  before: string | undefined;
}

/** The status lines of `git diff --name-status -z` as changed files. */
export function parseStatus(out: string): Changed[] {
  const fields = out.split('\0');
  const changed: Changed[] = [];
  for (let i = 0; i < fields.length && fields[i];) {
    const status = fields[i]!;
    if (status.startsWith('R') || status.startsWith('C')) {
      changed.push({ file: fields[i + 2]!, before: fields[i + 1] });
      i += 3;
      continue;
    }
    if (!status.startsWith('D'))
      changed.push({
        file: fields[i + 1]!,
        before: status.startsWith('A') ? undefined : fields[i + 1],
      });
    i += 2;
  }
  return changed;
}

/** The counted files that differ from the base, with the new ones not yet in git. */
export function changedFiles(root: string, base: string): Changed[] {
  const diff = git(root, ['diff', '--name-status', '-M', '-z', base, '--']);
  if (diff.status) throw new Error(`git diff against ${base} failed.`);
  const fresh = git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  const added = fresh.out
    .split('\0')
    .filter(Boolean)
    .map((file) => ({ file, before: undefined }));
  return [...parseStatus(diff.out), ...added].filter((c) => counted(c.file));
}

/** The escapes of a file on the base: none for a file that was not there. */
export function baseCount(root: string, base: string, change: Changed): number {
  if (change.before === undefined) return 0;
  const shown = git(root, ['cat-file', 'blob', `${base}:${change.before}`]);
  return shown.status ? 0 : countFile(change.before, shown.out);
}

/** One file with more escapes than on its base. */
export interface Grown {
  file: string;
  count: number;
  base: number;
}

/** The files of a change that have more escapes than on the base. */
export function grown(root: string, base: string): Grown[] {
  return changedFiles(root, base).flatMap((change) => {
    const full = path.join(root, change.file);
    if (!existsSync(full)) return [];
    const count = countFile(change.file, readFileSync(full, 'utf8'));
    const before = baseCount(root, base, change);
    return count > before ? [{ file: change.file, count, base: before }] : [];
  });
}

/** The message of the files that grew. */
export const report = (files: Grown[]): string =>
  files
    .map(
      (g) =>
        `${g.file} has ${g.count} type escapes, ${g.count - g.base} more than on its base (${g.base}). Type it instead: no \`as\` but \`as const\`, no \`!\`, no \`any\`, no switched-off check (#560).`,
    )
    .join('\n');

/** The check of the repository at root: its exit code and its message. */
export function run(
  root: string,
  ci: boolean,
  arg?: string,
): { code: number; text: string } {
  if (ci && arg === undefined)
    throw new Error('The CI passes the base commit: type-escapes.ts <base>.');
  const base = baseOf(root, arg, false);
  if (base === undefined)
    return {
      code: 0,
      text: 'Type escapes: no base to compare with (skipped).',
    };
  const files = grown(root, base);
  if (files.length) return { code: 1, text: report(files) };
  return { code: 0, text: 'Type escapes: no file has more than on its base.' };
}

if (import.meta.main) runCli(() => ratchetMain(run));
