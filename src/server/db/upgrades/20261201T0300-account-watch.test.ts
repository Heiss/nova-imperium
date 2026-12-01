// Upgrade test of migration 20261201T0300-account-watch (#540): four new
// tables of the account watch; every existing row stays as it was, the new
// tables start empty, refuse what the watch never writes and lose the rows
// of a deleted account.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/540/migrations.ts';

const ID = '20261201T0300-account-watch';
const through = migrationsThrough(ID);
const before = (): Db => databaseAt(through.length - 1);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

const NEW = [
  'access_marks',
  'account_contacts',
  'account_cases',
  'shared_connections',
];

/** Two accounts and a session of one of them, before the migration. */
function players(): Db {
  const db = before();
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1700000000000),
      ('u_Bert', 'Bert', 's', 'h', 1700000500000);
    INSERT INTO sessions (token_hash, user_id, expires) VALUES
      ('t', 'u_Anna', 1800000000000);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('keeps every row and adds the four tables empty', () => {
    expect(migrations.map((migration) => migration.id)).toContain(ID);
    const db = players();
    const old = ['users', 'sessions'].map((table) => all(db, table));
    expect(migrate(db, through)).toBe(1);
    expect(['users', 'sessions'].map((table) => all(db, table))).toEqual(old);
    for (const table of NEW) expect(all(db, table), table).toEqual([]);
  });

  it('refuses a contact with oneself, a pair out of order, an unknown kind and a second open case', () => {
    const db = players();
    migrate(db, through);
    const refused = (sql: string): void =>
      expect(() => db.exec(sql), sql).toThrow();
    refused(
      "INSERT INTO account_contacts (sender, receiver, kind, at) VALUES ('u_Anna', 'u_Anna', 'transport', 1)",
    );
    refused(
      "INSERT INTO shared_connections (low, high, asker, asked) VALUES ('u_Bert', 'u_Anna', 'u_Bert', 1)",
    );
    refused(
      "INSERT INTO shared_connections (low, high, asker, asked) VALUES ('u_Anna', 'u_Bert', 'u_Carl', 1)",
    );
    refused(
      "INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES ('other', 'u_Anna', 1, 1, 1, '{}')",
    );
    refused(
      "INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES ('sharing', 'u_Anna', 1, 1, 0, '{}')",
    );
    db.exec(
      "INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES ('sharing', 'u_Anna', 1, 1, 1, '{}')",
    );
    refused(
      "INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES ('sharing', 'u_Anna', 2, 2, 1, '{}')",
    );
    db.exec('UPDATE account_cases SET closed = 3');
    db.exec(
      "INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES ('sharing', 'u_Anna', 2, 2, 1, '{}')",
    );
    expect(all(db, 'account_cases')).toHaveLength(2);
  });

  it('deletes the marks, contacts and shared connections of a deleted account', () => {
    const db = players();
    migrate(db, through);
    db.exec(`
      INSERT INTO access_marks VALUES ('u_Anna', 60000, 's', 'a', 'd', 'v');
      INSERT INTO account_contacts (sender, receiver, kind, at) VALUES ('u_Bert', 'u_Anna', 'attack', 5);
      INSERT INTO shared_connections (low, high, asker, asked) VALUES ('u_Anna', 'u_Bert', 'u_Anna', 1);
      DELETE FROM sessions;
      DELETE FROM users WHERE id = 'u_Anna';
    `);
    for (const table of [
      'access_marks',
      'account_contacts',
      'shared_connections',
    ])
      expect(all(db, table), table).toEqual([]);
  });
});
