// The comparison of the upgrade test of a migration (#653, layer 1): it allows
// the differences a migration declares and no other. Each case runs a small
// migration on a database of the version before it, as an upgrade test does.
import { describe, expect, it } from 'vitest';
import type { Change, Migration } from '../server/db/migration-files.ts';
import { dumpOf, unexplained } from './migration-changes.ts';
import { type Plan, upgradeWith } from './migrations.ts';

/** A migration of this test (the key of its text is written as a string: the name is a contract). */
function step(
  id: string,
  script: string,
  changes?: readonly Change[],
): Migration {
  return { id, ['sql']: script, ...(changes && { changes }) };
}

/** The first migration: three tables, one without a primary key. */
const FIRST: Migration = step(
  '20260101T0000-first',
  `
    CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL, mood TEXT NOT NULL) STRICT;
    CREATE TABLE old_things (id INTEGER PRIMARY KEY, label TEXT NOT NULL) STRICT;
    CREATE TABLE ties (left_id INTEGER NOT NULL, right_id INTEGER NOT NULL) STRICT;
  `,
);

const PLAN: Plan = {
  notes: [
    { id: 1, body: 'one', mood: 'a' },
    { id: 2, body: 'two', mood: 'b' },
  ],
  old_things: [{ id: 1, label: 'thing' }],
  ties: [
    { left_id: 1, right_id: 10 },
    { left_id: 2, right_id: 20 },
  ],
};

/** What the second migration leaves unexplained, given its SQL and its declarations. */
function after(script: string, changes: readonly Change[]): string[] {
  const second = step('20260102T0000-second', script, changes);
  const result = upgradeWith(2, PLAN, [FIRST, second], dumpOf);
  return unexplained(result.before, result.after, changes);
}

const says = (text: string, ...parts: string[]): boolean =>
  parts.every((part) => text.includes(part));

describe('what a migration may leave different (#653, layer 1)', () => {
  it('allows what is new without a declaration', () => {
    expect(
      after(
        `ALTER TABLE notes ADD COLUMN flag INTEGER NOT NULL DEFAULT 0;
         CREATE TABLE extras (id INTEGER PRIMARY KEY) STRICT;
         INSERT INTO notes (id, body, mood) VALUES (9, 'new', 'c');`,
        [],
      ),
    ).toEqual([]);
  });

  it('fails a row that is lost and passes it once declared', () => {
    const script = 'DELETE FROM notes WHERE id = 2;';
    const found = after(script, []);
    expect(found).toHaveLength(1);
    expect(says(found[0]!, 'notes', '1 rows are lost', '{"id":2}')).toBe(true);
    expect(
      after(script, [{ table: 'notes', kind: 'remove', reason: 'obsolete' }]),
    ).toEqual([]);
  });

  it('fails a value that changes, names the column, and passes it once declared', () => {
    const script = 'UPDATE notes SET body = upper(body);';
    const found = after(script, []);
    expect(
      says(found.join(), 'notes', '2 rows have other values', 'body'),
    ).toBe(true);
    expect(
      after(script, [
        {
          table: 'notes',
          kind: 'transform',
          columns: ['body'],
          reason: 'caps',
        },
      ]),
    ).toEqual([]);
    // Another column than the declared one still fails.
    expect(
      after("UPDATE notes SET mood = 'z';", [
        {
          table: 'notes',
          kind: 'transform',
          columns: ['body'],
          reason: 'caps',
        },
      ]).join(),
    ).toContain('mood');
  });

  it('fails a table that goes, and a column, and passes them once declared', () => {
    expect(after('DROP TABLE old_things;', []).join()).toContain(
      "old_things: the table is gone; declare { table: 'old_things', kind: 'drop' }",
    );
    expect(
      after('DROP TABLE old_things;', [
        { table: 'old_things', kind: 'drop', reason: 'unused' },
      ]),
    ).toEqual([]);
    expect(after('ALTER TABLE notes DROP COLUMN mood;', []).join()).toContain(
      'the column mood is gone',
    );
    expect(
      after('ALTER TABLE notes DROP COLUMN mood;', [
        { table: 'notes', kind: 'drop', columns: ['mood'], reason: 'unused' },
      ]),
    ).toEqual([]);
  });

  it('follows a table that is renamed, and fails it without the declaration', () => {
    const script = 'ALTER TABLE old_things RENAME TO kept_things;';
    expect(after(script, []).join()).toContain('the table is gone');
    expect(
      after(script, [
        {
          table: 'old_things',
          kind: 'rename',
          into: 'kept_things',
          reason: 'name',
        },
      ]),
    ).toEqual([]);
    // The renamed table is compared too: a lost row is still an error.
    expect(
      after(`${script} DELETE FROM kept_things;`, [
        {
          table: 'old_things',
          kind: 'rename',
          into: 'kept_things',
          reason: 'name',
        },
      ]).join(),
    ).toContain('rows are lost');
  });

  it('compares a table without a primary key by the values that may not change', () => {
    expect(after('DELETE FROM ties WHERE left_id = 1;', []).join()).toContain(
      'ties: 1 rows are lost',
    );
    // A changed value of a table without a key is a lost row, unless declared.
    expect(
      after('UPDATE ties SET right_id = right_id + 1;', []).join(),
    ).toContain('rows are lost');
    expect(
      after('UPDATE ties SET right_id = right_id + 1;', [
        {
          table: 'ties',
          kind: 'transform',
          columns: ['right_id'],
          reason: 'shift',
        },
      ]),
    ).toEqual([]);
  });

  it('fails a declaration for a table that does not exist', () => {
    expect(
      after('SELECT 1;', [
        { table: 'missing', kind: 'drop', reason: 'typo' },
      ]).join(),
    ).toContain('missing: declared (drop), but the table does not exist');
  });

  it('a migration that changes nothing passes with an empty list', () => {
    expect(after('SELECT 1;', [])).toEqual([]);
  });
});
