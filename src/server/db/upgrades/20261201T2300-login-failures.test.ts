// Upgrade test of migration 20261201T2300-login-failures (#619): the table of
// the wrong second-factor codes per account. It starts empty, no other table
// changes, a row goes with its account, and one account has one row.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/619/migrations.ts';

const ID = '20261201T2300-login-failures';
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
    expect(all(db, 'login_failures')).toEqual([]);
    db.close();
  });

  it('has one row per account, with no lock until set, deleted with the account', () => {
    const db = runningRound();
    migrate(db, through);
    db.exec(
      `INSERT INTO login_failures (user_id, failures, at) VALUES ('u_Anna', 3, 5)`,
    );
    expect(all(db, 'login_failures')).toEqual([
      { user_id: 'u_Anna', failures: 3, at: 5, locked_until: 0 },
    ]);
    expect(() =>
      db.exec(
        `INSERT INTO login_failures (user_id, failures, at) VALUES ('u_Anna', 1, 1)`,
      ),
    ).toThrow(/UNIQUE constraint failed/);
    db.exec(`DELETE FROM users WHERE id = 'u_Anna'`);
    expect(all(db, 'login_failures')).toEqual([]);
    db.close();
  });
});
