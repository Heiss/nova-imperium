// Upgrade test of migration 20261205T0300-due-jobs (#377): the table of the
// due jobs of the game clock. It starts empty and no other table changes; a
// job keeps its kind, its due time and its data, and the ids rise.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/377/migrations.ts';

const MIGRATION = '20261205T0300-due-jobs';
const through = migrationsThrough(MIGRATION);

type Rows = Record<string, unknown>[];
const rows = (database: Db, table: string): Rows =>
  database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

function runningRound(): Db {
  const database = databaseAt(through.length - 1);
  database.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1);
  `);
  return database;
}

describe(`upgrade to migration ${MIGRATION}`, () => {
  it('adds the empty table and keeps every other row', () => {
    expect(migrations.map((entry) => entry.id)).toContain(MIGRATION);
    const database = runningRound();
    const before = rows(database, 'users');
    expect(migrate(database, through)).toBe(1);
    expect(rows(database, 'users')).toEqual(before);
    expect(rows(database, 'due_jobs')).toEqual([]);
    database.close();
  });

  it('keeps kind, due time and data of a job, with rising ids and an index on the due time', () => {
    const database = runningRound();
    migrate(database, through);
    database.exec(`
      INSERT INTO due_jobs (kind, due_at, data) VALUES ('vote', 5, '{"id":1}');
      INSERT INTO due_jobs (kind, due_at) VALUES ('turn', 3);
    `);
    expect(rows(database, 'due_jobs')).toEqual([
      { id: 1, kind: 'vote', due_at: 5, data: '{"id":1}' },
      { id: 2, kind: 'turn', due_at: 3, data: 'null' },
    ]);
    const indexes = database.prepare(`PRAGMA index_list(due_jobs)`).all() as {
      name: string;
    }[];
    expect(indexes.map((i) => i.name)).toContain('due_jobs_due');
    database.close();
  });
});
