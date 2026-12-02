// Where the code writes HTML into the page (#623): `innerHTML`,
// `outerHTML`, `insertAdjacentHTML`, `createContextualFragment`,
// `document.write` in TypeScript, and `{@html …}` in a component. Every one
// takes a string the author had to escape by hand, so each file that has one
// is listed in html-sinks.json with its sinks and why; a new sink is a
// decision, not an accident. The list is read by the ESLint rule too.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

const PROPERTIES = new Set(['innerHTML', 'outerHTML']);
const CALLS = new Set(['insertAdjacentHTML', 'createContextualFragment']);

/** The name of a property access `a.b` or `a['b']`, or undefined. */
function propertyName(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteral(node.argumentExpression)
  )
    return node.argumentExpression.text;
  return undefined;
}

/** The sink of an assignment to `innerHTML` or `outerHTML`, or undefined. */
function assignedSink(node: ts.Node): string | undefined {
  if (
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
    node.operatorToken.kind > ts.SyntaxKind.LastAssignment
  )
    return undefined;
  const name = propertyName(node.left);
  return name && PROPERTIES.has(name) ? name : undefined;
}

/** The sink of a call of `insertAdjacentHTML`, `createContextualFragment`, `document.write`, or undefined. */
function calledSink(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  const name = propertyName(node.expression);
  if (name && CALLS.has(name)) return name;
  const target = ts.isPropertyAccessExpression(node.expression)
    ? node.expression
    : undefined;
  const isDocument =
    target &&
    ts.isIdentifier(target.expression) &&
    target.expression.text === 'document';
  return isDocument && /^write(ln)?$/.test(target.name.text)
    ? `document.${target.name.text}`
    : undefined;
}

/** The sink a node of TypeScript is, or undefined. */
const sinkOf = (node: ts.Node): string | undefined =>
  assignedSink(node) ?? calledSink(node);

/** The sinks of TypeScript code, in source order. */
export function tsSinks(code: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    const sink = sinkOf(node);
    if (sink) out.push(sink);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true));
  return out;
}

/** A script of a component in the syntax tree: where its code starts and ends. */
interface ScriptNode {
  content: { start: number; end: number };
}

/** The sinks of a component: its `{@html …}` tags as `{@html expression}`, and those of its scripts. */
export function svelteSinks(code: string): string[] {
  const out: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    const n = node as Record<string, unknown>;
    if (n.type === 'HtmlTag') {
      const e = n.expression as { start: number; end: number };
      out.push(`{@html ${code.slice(e.start, e.end)}}`);
    }
    for (const [key, child] of Object.entries(n))
      if (key !== 'parent') visit(child);
  };
  const root = parse(code, { modern: true }) as unknown as {
    instance?: ScriptNode | null;
    module?: ScriptNode | null;
  };
  visit(root);
  // The code of the scripts comes from the syntax tree, not from a pattern
  // for the tags: the compiler decides what a script is (`</script >` and
  // other forms a pattern misses; CodeQL on #634).
  const scripts = [root.instance, root.module].flatMap((script) =>
    script ? [code.slice(script.content.start, script.content.end)] : [],
  );
  return [...out, ...scripts.flatMap((script) => tsSinks(script))];
}

/** The code of the game below `dir`: no test, no test helper. */
function sourceFiles(root: string, dir: string): string[] {
  return readdirSync(path.join(root, dir), {
    recursive: true,
    encoding: 'utf8',
  })
    .map((f) => path.join(dir, f).split(path.sep).join('/'))
    .filter(
      (f) =>
        /\.(ts|svelte)$/.test(f) &&
        !/\.test\.ts$/.test(f) &&
        !f.startsWith('src/test/'),
    );
}

/** The sinks of every file below `src/`, by file; a file without one is left out. */
export function sinksByFile(root: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const file of sourceFiles(root, 'src')) {
    const code = readFileSync(path.join(root, file), 'utf8');
    const sinks = file.endsWith('.svelte') ? svelteSinks(code) : tsSinks(code);
    if (sinks.length) out[file] = sinks;
  }
  return out;
}
