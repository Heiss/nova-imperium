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

describe('the answers of the actions and the table of action keys (#551)', () => {
  it('knows for every action that answers data whether the table keeps it', () => {
    expect(dataActions()).toEqual([...KEEPS_DATA, ...READS_WITH_DATA].sort());
  });

  it('keeps the answer of every admin write', () => {
    const source = parse('src/server/http/admin.ts');
    const keys: string[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText() === 'sealed' &&
        node.arguments[1] &&
        ts.isObjectLiteralExpression(node.arguments[1])
      ) {
        for (const prop of node.arguments[1].properties) {
          if (
            ts.isPropertyAssignment(prop) &&
            prop.name.getText() === 'json' &&
            ts.isObjectLiteralExpression(prop.initializer)
          )
            for (const field of prop.initializer.properties)
              if (field.name) keys.push(field.name.getText());
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((k) => !STORED_FIELDS.has(k))).toEqual([]);
  });
});
