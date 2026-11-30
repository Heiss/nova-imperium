// Upgrade test of migration 20261128T1700-bot-list (#468, S2): a check keeps
// its stage and learns that the admin set it (`auto` 0); the new, empty list
// takes one row per player, refuses an unknown one and goes with the account.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/468/migrations.ts';

const ID = '20261128T1700-bot-list';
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
    INSERT INTO bot_checks (player, since, stage) VALUES ('u_Anna', 1763700000000, 2);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('keeps the checks as the admin set them and adds an empty list', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = running();
    const old = ['users', 'settings'].map((t) => all(db, t));
    expect(migrate(db, through)).toBe(1);
    expect(['users', 'settings'].map((t) => all(db, t))).toEqual(old);
    expect(all(db, 'bot_checks')).toEqual([
      { player: 'u_Anna', since: 1763700000000, stage: 2, auto: 0 },
    ]);
    expect(all(db, 'bot_list')).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('refuses a flag that is no flag, one row per player and an unknown player, and drops the rows with the account', () => {
    const db = running();
    migrate(db, through);
    expect(() =>
      db
        .prepare(
          'INSERT INTO bot_checks (player, since, stage, auto) VALUES (?, ?, ?, ?)',
        )
        .run('u_Bert', 1, 1, 2),
    ).toThrow();
    const list = db.prepare(
      'INSERT INTO bot_list (player, since, signals) VALUES (?, ?, ?)',
    );
    list.run('u_Anna', 5, '[]');
    expect(() => list.run('u_Anna', 6, '[]')).toThrow();
    expect(() => list.run('u_Nobody', 6, '[]')).toThrow();
    db.prepare('DELETE FROM users WHERE id = ?').run('u_Anna');
    expect(all(db, 'bot_list')).toEqual([]);
    expect(all(db, 'bot_checks')).toEqual([]);
    db.close();
  });
});
