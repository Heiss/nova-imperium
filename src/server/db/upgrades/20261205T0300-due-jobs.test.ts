// Upgrade test of migration 20261205T0300-due-jobs (#377): the table of the
// due jobs of the game clock. It starts empty and no other table changes; a
// job keeps its kind, its due time and its data, and the ids rise.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/377/migrations.ts';

const ID = '20261205T0300-due-jobs';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

function runningRound(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('adds the empty table and keeps every other row', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = runningRound();
    const old = all(db, 'users');
    expect(migrate(db, through)).toBe(1);
    expect(all(db, 'users')).toEqual(old);
    expect(all(db, 'due_jobs')).toEqual([]);
    db.close();
  });

  it('keeps kind, due time and data of a job, with rising ids and an index on the due time', () => {
    const db = runningRound();
    migrate(db, through);
    db.exec(`
      INSERT INTO due_jobs (kind, due, data) VALUES ('vote', 5, '{"id":1}');
      INSERT INTO due_jobs (kind, due) VALUES ('turn', 3);
    `);
    expect(all(db, 'due_jobs')).toEqual([
      { id: 1, kind: 'vote', due: 5, data: '{"id":1}' },
      { id: 2, kind: 'turn', due: 3, data: 'null' },
    ]);
    const indexes = db.prepare(`PRAGMA index_list(due_jobs)`).all() as {
      name: string;
    }[];
    expect(indexes.map((i) => i.name)).toContain('due_jobs_due');
    db.close();
  });
});
