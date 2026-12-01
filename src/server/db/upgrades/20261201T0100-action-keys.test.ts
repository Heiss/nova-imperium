// Upgrade test of migration 20261201T0100-action-keys (#551): the table of
// the stored action keys. A running server has none stored: the table starts
// empty and no other table changes; the repository then keeps one row per
// player, route and key, and a deleted account takes its keys with it.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/551/migrations.ts';
import { Store } from '../store.ts';

const ID = '20261201T0100-action-keys';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

/** A running server: Anna with her planet. */
function running(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_5', 'u_Anna', 'Heimat', 1, 1, 5, 40, 900, 100, 50, 10, 1, 'planet');
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('adds the empty table and keeps every other row', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = running();
    const old = ['users', 'planets'].map((t) => all(db, t));
    expect(migrate(db, through)).toBe(1);
    expect(['users', 'planets'].map((t) => all(db, t))).toEqual(old);
    expect(all(db, 'action_keys')).toEqual([]);
    db.close();
  });

  it('keeps one outcome per player, route and key, purges the old ones, and goes with the account', () => {
    const db = running();
    migrate(db, through);
    const keys = new Store(db).repos.actionKeys;
    keys.put('u_Anna', '/api/action', 'k', '{"a":1}', 100, 10);
    keys.put('u_Anna', '/api/action', 'k', '{"a":2}', 200, 10);
    keys.put('u_Anna', '/api/admin/x', 'k', '{"b":1}', 50, 10);
    expect(keys.get('u_Anna', '/api/action', 'k', 0)).toBe('{"a":2}');
    expect(keys.get('u_Anna', '/api/action', 'k', 201)).toBeNull();
    expect(keys.get('u_Bert', '/api/action', 'k', 0)).toBeNull();
    expect(keys.purge(100)).toBe(1);
    expect(keys.get('u_Anna', '/api/admin/x', 'k', 0)).toBeNull();
    expect(() =>
      keys.put('u_Nobody', '/api/action', 'k', '{}', 1, 10),
    ).toThrow();
    // At most `max` rows per player, the newest (review of #557).
    for (let i = 0; i < 5; i++)
      keys.put('u_Anna', '/api/action', `n${i}`, '{}', 1000 + i, 3);
    expect(
      (all(db, 'action_keys') as { key: string }[]).map((r) => r.key).sort(),
    ).toEqual(['n2', 'n3', 'n4']);
    db.pragma('foreign_keys = ON');
    db.prepare('DELETE FROM users WHERE id = ?').run('u_Anna');
    expect(all(db, 'action_keys')).toEqual([]);
    db.close();
  });
});
