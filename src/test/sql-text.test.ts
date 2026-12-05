// The gate of the SQL text (#720): no value reaches SQL through `${…}`, only
// constants of the code, or a part with a marked reason. The rule is tested
// on its forms, and the repository is held to zero findings.
// No name shorter than four characters (the ratchet of #546).
import { describe, expect, it } from 'vitest';
import { findAll, findings, serverFiles } from '../../scripts/sql-text.ts';

const refused = (code: string): string[] => findings(code, 'a.ts');

describe('values in SQL text (#720)', () => {
  it.each([
    [
      'a parameter of a function',
      'function find(db, name) { return db.prepare(`SELECT * FROM t WHERE n = ${name}`); }',
    ],
    [
      'a property of an input',
      'const run = (db, input) => db.prepare(`DELETE FROM ${input.table}`);',
    ],
    [
      'a call on an input',
      'const run = (db, list) => db.prepare(`SELECT ${list.join(",")} FROM t`);',
    ],
    [
      'a ternary on an input',
      'const run = (db, flag) => db.prepare(`SELECT ${flag ? "a" : "b"} FROM t`);',
    ],
    ['exec', 'const run = (db, name) => db.exec(`DROP TABLE ${name}`);'],
    [
      'a let variable',
      'let table = "a"; table = "b"; db.prepare(`DELETE FROM ${table}`);',
    ],
    [
      'a parameter that shadows a constant',
      'const table = "t"; function run(db, table) { db.prepare(`DELETE FROM ${table}`); }',
    ],
    [
      'a constant built from an input',
      'const run = (db, name) => { const sql = `SELECT ${name}`; db.prepare(`${sql}`); };',
    ],
    [
      'a marker that gives no reason',
      'const run = (db, name) => {\n  // sql-constant:\n  db.prepare(`DELETE FROM ${name}`);\n};',
    ],
  ])('refuses %s', (_form, code) => {
    expect(refused(code)).not.toEqual([]);
  });

  it.each([
    ['a module constant', 'const T = "t"; db.prepare(`SELECT * FROM ${T}`);'],
    [
      'a constant of text with a part',
      'const A = "a"; const B = `${A}, b`; db.prepare(`SELECT ${B} FROM t`);',
    ],
    [
      'a sum of constants',
      'const A = "a"; const B = A + ", b"; db.prepare(`SELECT ${B}`);',
    ],
    ['a number constant', 'const N = 5; db.prepare(`SELECT ${N}`);'],
    [
      'a constant of the function',
      'function run(db) { const over = "SELECT 1"; db.prepare(`SELECT * FROM (${over})`); }',
    ],
    ['a text without a part', 'db.prepare(`SELECT 1`);'],
    ['a placeholder only', 'db.prepare("SELECT * FROM t WHERE a = ?");'],
    [
      'a marked part with its reason',
      'const run = (db, name) => {\n  // sql-constant: name is one of two literals (its type).\n  db.prepare(`DELETE FROM ${name}`);\n};',
    ],
    [
      'a part on a line of its own marked on the line before the statement',
      'const run = (db, name) => {\n  // sql-constant: fixed list of the code.\n  const rows = db\n    .prepare(`DELETE FROM ${name}`)\n    .all();\n};',
    ],
    ['a template that is no SQL call', 'const note = `x ${name}`; log(note);'],
  ])('passes %s', (_form, code) => {
    expect(refused(code)).toEqual([]);
  });

  it('reports the file, the line and the part', () => {
    expect(
      findings('const x = 1;\ndb.prepare(`DELETE FROM ${name}`);', 'src/a.ts'),
    ).toEqual(['src/a.ts:2: ${name}']);
  });

  it('reads the repositories and the migrations, never a test', () => {
    const files = serverFiles('.');
    expect(files).toContain('src/server/db/repos/fleets.ts');
    expect(files).toContain('src/server/db/database.ts');
    expect(files.some((file) => file.includes('/migrations/'))).toBe(true);
    expect(files.some((file) => file.endsWith('.test.ts'))).toBe(false);
  });

  it('finds no value in the SQL text of src/server', () => {
    expect(findAll('.')).toEqual([]);
  });
});
