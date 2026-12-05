// The entry file of the client holds only imports and start calls (#614;
// owner, 2026-12-01: this rule replaces the size ratchet of the file). What
// starts, and in which order, is declared by the modules (src/client/part.ts)
// and walked by src/client/bootstrap.ts, so a condition, a function or a
// declaration in the entry file is logic that belongs in a module.
// src/server/main.ts stays as it is: it loads the configuration, starts and
// registers the signals (owner, 2026-12-01).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import typescript from 'typescript';

const ENTRY_FILES = ['src/client/main.ts'] as const;

/** Why a statement of an entry file is not an import or a plain start call; none when it is one. */
function misplaced(source: string): string[] {
  const file = typescript.createSourceFile(
    'entry.ts',
    source,
    typescript.ScriptTarget.Latest,
  );
  return file.statements.flatMap((statement) => {
    if (typescript.isImportDeclaration(statement)) return [];
    if (typescript.isExpressionStatement(statement)) {
      const call = typescript.isVoidExpression(statement.expression)
        ? statement.expression.expression
        : statement.expression;
      const plain =
        typescript.isCallExpression(call) &&
        call.arguments.every(
          (argument) =>
            typescript.isIdentifier(argument) ||
            typescript.isStringLiteral(argument),
        );
      if (plain) return [];
    }
    return [statement.getText(file)];
  });
}

describe('the entry files (#614)', () => {
  it.each(ENTRY_FILES)('%s holds only imports and start calls', (path) => {
    expect(misplaced(readFileSync(path, 'utf8'))).toEqual([]);
  });

  it('accepts an import, a call and a void call', () => {
    expect(
      misplaced("import { start } from './x.ts';\nstart();\nvoid start();"),
    ).toEqual([]);
  });

  it('finds a declaration, a condition, a function and a call with a function', () => {
    expect(misplaced('const value = 1;')).toHaveLength(1);
    expect(misplaced('if (value) start();')).toHaveLength(1);
    expect(misplaced('function run() {}')).toHaveLength(1);
    expect(misplaced('start(() => 1);')).toHaveLength(1);
    expect(misplaced('await start();')).toHaveLength(1);
  });
});
