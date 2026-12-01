// Upgrade test of migration 20261201T0700-mail-queue (#541): a new, empty
// queue of mails to send again; nothing else changes. A negative count of
// tries is refused.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/541/migrations.ts';

const ID = '20261201T0700-mail-queue';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

describe(`upgrade to migration ${ID}`, () => {
  it('adds an empty queue and keeps the data', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = databaseAt(through.length - 1);
    db.exec(`
      INSERT INTO users (id, name, salt, pw_hash, created) VALUES
        ('u_Anna', 'Anna', 's', 'h', 1700000000000);
    `);
    const users = all(db, 'users');
    expect(migrate(db, through)).toBe(1);
    expect(all(db, 'users')).toEqual(users);
    expect(all(db, 'mail_queue')).toEqual([]);
    const add = db.prepare(
      `INSERT INTO mail_queue (recipient, subject, text, purpose, created, due, attempts)
       VALUES ('a@example.org', 'S', 'T', 'deleteAccount', 1, 1, ?)`,
    );
    add.run(0);
    expect(() => add.run(-1)).toThrow();
    expect(all(db, 'mail_queue')).toEqual([
      {
        id: 1,
        recipient: 'a@example.org',
        subject: 'S',
        text: 'T',
        purpose: 'deleteAccount',
        created: 1,
        due: 1,
        attempts: 0,
      },
    ]);
    db.close();
  });
});
