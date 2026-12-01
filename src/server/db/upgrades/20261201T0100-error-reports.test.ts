// Upgrade test of migration 20261201T0100-error-reports (#549): three new,
// empty tables; everything else stays. One connection and one mark at most;
// the connection outlives the account that made it.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/549/migrations.ts';

const ID = '20261201T0100-error-reports';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

function running(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1700000000000);
    INSERT INTO settings (key, value) VALUES ('round', 3);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('adds three empty tables and keeps the data', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = running();
    const old = ['users', 'settings'].map((t) => all(db, t));
    expect(migrate(db, through)).toBe(1);
    expect(['users', 'settings'].map((t) => all(db, t))).toEqual(old);
    for (const t of ['github_connection', 'error_reports', 'instance_mark'])
      expect(all(db, t)).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('holds one connection and one mark, and keeps the connection without its account', () => {
    const db = running();
    migrate(db, through);
    const connect = db.prepare(
      'INSERT INTO github_connection (id, tokens, expires, by, since) VALUES (?, ?, ?, ?, ?)',
    );
    connect.run(1, 'sealed', null, 'u_Anna', 5);
    expect(() => connect.run(2, 'sealed', null, 'u_Anna', 5)).toThrow();
    expect(() => connect.run(1, 'sealed', null, 'u_Anna', 5)).toThrow();
    expect(() => connect.run(1, 'x', null, 'u_Nobody', 5)).toThrow();
    const mark = db.prepare(
      'INSERT INTO instance_mark (id, mark) VALUES (?, ?)',
    );
    mark.run(1, 'abc');
    expect(() => mark.run(2, 'def')).toThrow();
    db.prepare('DELETE FROM users WHERE id = ?').run('u_Anna');
    expect(all(db, 'github_connection')).toEqual([
      { id: 1, tokens: 'sealed', expires: null, by: null, since: 5 },
    ]);
    const report = db.prepare(
      'INSERT INTO error_reports (fingerprint, issue, first, covered, written) VALUES (?, ?, ?, ?, ?)',
    );
    report.run('fp', 7, 1, 2, 3);
    expect(() => report.run('fp', 8, 1, 2, 3)).toThrow();
    db.close();
  });
});
