// The gate of the SQL text (#720; owner, 2026-12-04): every value reaches SQL
// through a `?` placeholder of a prepared statement, never through the text.
// A template literal handed to `.prepare(` or `.exec(` in src/server (the
// migrations and the repositories included; tests are not read) may hold
// `${…}` only where each part is a constant of the code:
//
//   - an identifier bound by a `const` of the same file or function to a string, a number
//     or a template or sum of such constants (ERROR_WHERE, DUE_FROM, DAY_MS);
//   - or any part of a statement that carries a comment `// sql-constant: <why
//     this is a constant of the code>` between the line before the statement
//     and the end of the call.
//
// A function parameter, a property of an input, a call on one: refused. The
// check is not a ratchet: there is no budget, the finding count stays zero.
//
//   node scripts/sql-text.ts   (pnpm lint:sql, pnpm check, and the CI)
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import typescript from 'typescript';
import { runCli } from './cli.ts';

/** The marker of a reviewed exception. */
const MARK = /\/\/\s*sql-constant:\s*\S/;

/** The methods that take SQL text. */
const SQL_METHODS = new Set(['prepare', 'exec']);

/** Whether a function takes a parameter of this name. */
function takes(node: typescript.Node, name: string): boolean {
  return (
    typescript.isFunctionLike(node) &&
    node.parameters.some((param) => param.name.getText() === name)
  );
}

/** The initialiser of the `const` among the statements of a scope that binds a name. */
function constIn(
  scope: typescript.SourceFile | typescript.Block | typescript.ModuleBlock,
  name: string,
): typescript.Expression | undefined {
  return scope.statements
    .filter(typescript.isVariableStatement)
    .filter(
      (statement) =>
        statement.declarationList.flags & typescript.NodeFlags.Const,
    )
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(
      (item) => typescript.isIdentifier(item.name) && item.name.text === name,
    )?.initializer;
}

/** Whether a node holds statements of a scope. */
const isScope = (
  node: typescript.Node,
): node is typescript.SourceFile | typescript.Block | typescript.ModuleBlock =>
  typescript.isSourceFile(node) ||
  typescript.isBlock(node) ||
  typescript.isModuleBlock(node);

/** The initialiser of the nearest `const` that binds a name, seen from a node; undefined if a parameter or nothing binds it first. */
function binding(
  name: string,
  from: typescript.Node,
): typescript.Expression | undefined {
  for (let node = from.parent; node; node = node.parent) {
    if (takes(node, name)) return undefined;
    const bound = isScope(node) ? constIn(node, name) : undefined;
    if (bound) return bound;
  }
  return undefined;
}

/** The parts of a node that must be constants themselves for it to be one. */
function partsOf(
  node: typescript.Expression,
): typescript.Expression[] | undefined {
  if (typescript.isParenthesizedExpression(node)) return [node.expression];
  if (typescript.isTemplateExpression(node))
    return node.templateSpans.map((span) => span.expression);
  if (typescript.isBinaryExpression(node)) return [node.left, node.right];
  return undefined;
}

/** Whether an expression is text or a number of the code itself: a literal, a sum or template of such, or a const of such. */
function isConstant(
  node: typescript.Expression,
  seen: Set<string> = new Set(),
): boolean {
  if (
    typescript.isStringLiteralLike(node) ||
    typescript.isNumericLiteral(node) ||
    typescript.isNoSubstitutionTemplateLiteral(node)
  )
    return true;
  const parts = partsOf(node);
  if (parts) return parts.every((part) => isConstant(part, seen));
  if (!typescript.isIdentifier(node) || seen.has(node.text)) return false;
  const bound = binding(node.text, node);
  return bound !== undefined && isConstant(bound, new Set(seen).add(node.text));
}

/** Whether a part of an SQL template may stand there: a constant, or a marked line. */
function isAllowed(
  part: typescript.Expression,
  call: typescript.CallExpression,
  lines: string[],
  source: typescript.SourceFile,
): boolean {
  if (isConstant(part)) return true;
  let statement: typescript.Node = call;
  while (statement.parent && !typescript.isStatement(statement))
    statement = statement.parent;
  const first = source.getLineAndCharacterOfPosition(statement.getStart()).line;
  const last = source.getLineAndCharacterOfPosition(call.getEnd()).line;
  return lines
    .slice(Math.max(first - 1, 0), last + 1)
    .some((text) => MARK.test(text));
}

/** The line (from 0) of a node. */
const lineOf = (node: typescript.Node, source: typescript.SourceFile): number =>
  source.getLineAndCharacterOfPosition(node.getStart()).line;

/** The parts of the template that an `.prepare(` or `.exec(` call takes as its text. */
function templateParts(node: typescript.Node): typescript.Expression[] {
  if (
    !typescript.isCallExpression(node) ||
    !typescript.isPropertyAccessExpression(node.expression) ||
    !SQL_METHODS.has(node.expression.name.text)
  )
    return [];
  const text = node.arguments[0];
  return text && typescript.isTemplateExpression(text)
    ? text.templateSpans.map((span) => span.expression)
    : [];
}

/** The `file:line` of every part of an SQL template that is not a constant. */
export function findings(code: string, file = 'file.ts'): string[] {
  const source = typescript.createSourceFile(
    file,
    code,
    typescript.ScriptTarget.Latest,
    true,
    typescript.ScriptKind.TS,
  );
  const lines = code.split('\n');
  const found: string[] = [];
  const visit = (node: typescript.Node): void => {
    for (const part of templateParts(node))
      if (!isAllowed(part, node as typescript.CallExpression, lines, source))
        found.push(
          `${file}:${lineOf(part, source) + 1}: \${${part.getText()}}`,
        );
    typescript.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The files of src/server that the gate reads: code, no test. */
export function serverFiles(root: string): string[] {
  return readdirSync(path.join(root, 'src/server'), {
    recursive: true,
    encoding: 'utf8',
  })
    .map((file) => `src/server/${file.split(path.sep).join('/')}`)
    .filter((file) => file.endsWith('.ts') && !/\.test\.ts$/.test(file))
    .filter((file) => file !== 'src/server/test-helpers.ts')
    .sort();
}

/** Every finding of the repository under <root>. */
export function findAll(root: string): string[] {
  return serverFiles(root).flatMap((file) => {
    const code = readFileSync(path.join(root, file), 'utf8');
    return code.includes('${') ? findings(code, file) : [];
  });
}

if (import.meta.main)
  runCli(() => {
    const found = findAll('.');
    for (const line of found) console.error(line);
    if (found.length > 0)
      console.error(
        `${found.length} value(s) in SQL text. Pass values through ? placeholders; a constant of the code is a module const of text, or carries "// sql-constant: <why>" (#720).`,
      );
    return found.length > 0 ? 1 : 0;
  });
