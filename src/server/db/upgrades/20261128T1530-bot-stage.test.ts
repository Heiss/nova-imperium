// Upgrade test of migration 20261128T1530-bot-stage (#468): a check that is
// on becomes the stage „Prüfen“ and keeps its start; everything else stays.
// A stage outside 1 to 3 is refused, and the row still goes with its account.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/468/migrations.ts';

const ID = '20261128T1530-bot-stage';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

function running(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1700000000000),
      ('u_Bert', 'Bert', 's', 'h', 1700000500000);
    INSERT INTO settings (key, value) VALUES ('round', 3);
    INSERT INTO bot_checks (player, since) VALUES ('u_Anna', 1763700000000);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('turns a check that is on into „Prüfen“ and keeps the data', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = running();
    const old = ['users', 'settings'].map((t) => all(db, t));
    expect(migrate(db, through)).toBe(1);
    expect(['users', 'settings'].map((t) => all(db, t))).toEqual(old);
    expect(all(db, 'bot_checks')).toEqual([
      { player: 'u_Anna', since: 1763700000000, stage: 1 },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('refuses a stage outside 1 to 3 and drops the row with the account', () => {
    const db = running();
    migrate(db, through);
    const insert = db.prepare(
      'INSERT INTO bot_checks (player, since, stage) VALUES (?, ?, ?)',
    );
    expect(() => insert.run('u_Bert', 1, 0)).toThrow();
    expect(() => insert.run('u_Bert', 1, 4)).toThrow();
    insert.run('u_Bert', 1, 3);
    db.prepare('DELETE FROM users WHERE id = ?').run('u_Anna');
    db.prepare('DELETE FROM users WHERE id = ?').run('u_Bert');
    expect(all(db, 'bot_checks')).toEqual([]);
    db.close();
  });
});
