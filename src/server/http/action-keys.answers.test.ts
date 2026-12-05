// Every answer of an action that changes state can be stored (#551, review of
// #557): the table keeps the answer of an action key so that a repeat after
// a restart runs nothing twice, but only answers it knows how to keep. These
// gates read the source: an action that answers `data` must say whether the
// table keeps it, and every answer of an admin write must be one the table
// keeps. A new action or write with another answer fails here first.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { KEEPS_DATA, STORED_FIELDS } from './action-keys.ts';

/** The actions that answer `data` and only read: their answer is never kept. */
const READS_WITH_DATA = [
  'olderPrivateMessages',
  'openPrivateConversation',
  'sentPrivateMessages',
  'roundArchive',
  'roundReport',
  'roundRewind',
  'roundParticipant',
  'roundHistory',
  'sonarScan',
];

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );

const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );

/** The names of the actions whose handler writes `data: …` into its answer. */
function dataActions(): string[] {
  const found: string[] = [];
  for (const file of files('src/server/game').filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
  )) {
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        node.type &&
        ts.isTypeReferenceNode(node.type) &&
        node.type.typeName.getText() === 'Handler' &&
        node.initializer
      ) {
        const name = node.type.typeArguments?.[0]
          ?.getText()
          .replaceAll("'", '');
        let answersData = false;
        const inner = (child: ts.Node): void => {
          if (
            ts.isPropertyAssignment(child) &&
            child.name.getText() === 'data' &&
            ts.isObjectLiteralExpression(child.parent)
          )
            answersData = true;
          ts.forEachChild(child, inner);
        };
        inner(node.initializer);
        if (answersData && name) found.push(name);
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(file));
  }
  return found.sort();
}

/**
 * The object literals an expression can be: itself, or either branch of a
 * conditional or comma list (the shape a mutation run gives an object in the
 * sandbox, where every expression is wrapped in a switch of mutants).
 */
function objects(node: ts.Node | undefined): ts.ObjectLiteralExpression[] {
  if (!node) return [];
  if (ts.isObjectLiteralExpression(node)) return [node];
  if (ts.isParenthesizedExpression(node)) return objects(node.expression);
  // The coverage call of an instrumented file: `(stryCov("1"), { … })`.
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.CommaToken
  )
    return objects(node.right);
  if (ts.isConditionalExpression(node))
    return [...objects(node.whenTrue), ...objects(node.whenFalse)];
  return [];
}

/** The fields of the `json` of the answer of one call of `sealed`. */
function answerFields(answer: ts.ObjectLiteralExpression): string[] {
  return answer.properties
    .filter(
      (p): p is ts.PropertyAssignment =>
        ts.isPropertyAssignment(p) && p.name.getText() === 'json',
    )
    .flatMap((p) => objects(p.initializer))
    .flatMap((json) => json.properties.map((f) => f.name?.getText() ?? ''));
}

/** The fields of the `json` of every `sealed(seal, { json: { … } })` in a file. */
function sealedKeys(source: ts.SourceFile): string[] {
  const keys: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'sealed')
      keys.push(...objects(node.arguments[1]).flatMap(answerFields));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

describe('the answers of the actions and the table of action keys (#551)', () => {
  it('knows for every action that answers data whether the table keeps it', () => {
    expect(dataActions()).toEqual([...KEEPS_DATA, ...READS_WITH_DATA].sort());
  });

  it('keeps the answer of every admin write', () => {
    const keys = sealedKeys(parse('src/server/http/admin.ts'));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((k) => !STORED_FIELDS.has(k))).toEqual([]);
  });
});
