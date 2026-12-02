// Upgrade test of migration 20261201T0700-mail-queue (#541): a new, empty
// queue of mails to send again; nothing else changes. A negative count of
// tries is refused.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/541/migrations.ts';

const UPGRADE_ID = '20261201T0700-mail-queue';
const through = migrationsThrough(UPGRADE_ID);

type Rows = Record<string, unknown>[];
const rows = (database: Db, table: string): Rows =>
  database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

describe(`upgrade to migration ${UPGRADE_ID}`, () => {
  it('adds an empty queue and keeps the data', () => {
    expect(migrations.map((member) => member.id)).toContain(UPGRADE_ID);
    const database = databaseAt(through.length - 1);
    database.exec(`
      INSERT INTO users (id, name, salt, pw_hash, created) VALUES
        ('u_Anna', 'Anna', 's', 'h', 1700000000000);
    `);
    const users = rows(database, 'users');
    expect(migrate(database, through)).toBe(1);
    expect(rows(database, 'users')).toEqual(users);
    expect(rows(database, 'mail_queue')).toEqual([]);
    const append = database.prepare(
      `INSERT INTO mail_queue (recipient, subject, text, purpose, created, due, attempts)
       VALUES ('a@example.org', 'S', 'T', 'deleteAccount', 1, 1, ?)`,
    );
    append.run(0);
    expect(() => append.run(-1)).toThrow();
    expect(rows(database, 'mail_queue')).toEqual([
      {
        id: 1,
        recipient: 'a@example.org',
        subject: 'S',
        text: 'T',
        purpose: 'deleteAccount',
        created: 1,
        ['due']: 1,
        attempts: 0,
      },
    ]);
    database.close();
  });
});
