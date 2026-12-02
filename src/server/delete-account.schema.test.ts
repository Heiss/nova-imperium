// What the deletion of an account leaves behind, over the whole schema
// (#578; owner, 2026-12-01). Every table of the schema gets a marked row of
// the deleted account (its links to `users`, and the columns its module
// declares as holding a player); after the deletion no row may still hold
// the account unless its table keeps it until the end of the round. The
// test names no table: a table a feature adds is seeded and checked without
// a line here, and has to declare what the deletion does to it.
import { describe, expect, it, vi } from 'vitest';
import { ACCOUNT_DELETIONS } from './account-deletion.gen.ts';
import {
  type AccountDeletion,
  declarationsOf,
  type Holds,
} from './db/account-deletion.ts';
import { runDeletion } from './db/repos/account-deletions.ts';
import type { Db } from './db/database.ts';
import { deleteAccount } from './delete-account.ts';
import { addPlanet, addUser, testCtx } from './test-helpers.ts';
import { linksOf, seedMarkers, tablesOf } from '../test/schema-seed.ts';

vi.mock('node:crypto', async (original) =>
  (await import('../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

const GONE = { id: 'u_Gone', name: 'Gone', email: 'gone@example.org' };

const declared = (): Map<string, AccountDeletion> =>
  new Map(declarationsOf(ACCOUNT_DELETIONS).map((d) => [d.table, d]));

/** The value a column that holds the player gets in the marked row. */
function holder(table: string, column: string): unknown {
  const kind = declared().get(table)?.holds?.[column];
  if (kind === 'participants')
    return JSON.stringify({ participants: [GONE.id] });
  return kind === undefined ? undefined : GONE[kind];
}

/** A condition that a row of `table` holds the deleted account. */
function holdsAccount(db: Db, table: string, holds: Holds): string {
  const terms = linksOf(db, table)
    .filter((link) => link.table === 'users')
    .map((link) => `${link.from} = @id`);
  for (const [column, kind] of Object.entries(holds))
    terms.push(
      kind === 'participants'
        ? `EXISTS (SELECT 1 FROM json_each(${column}, '$.participants') WHERE value = @id)`
        : `${column} = @${kind}`,
    );
  return terms.length ? terms.join(' OR ') : '0';
}

/**
 * Two players with a planet, a marked row in every table: its links to
 * `users` name the account to delete, or with `others` the other player,
 * so only the columns that hold a player without a link name it.
 */
function world(others = false) {
  const ctx = testCtx();
  const gone = addUser(ctx, 'Gone');
  ctx.db
    .prepare('UPDATE users SET email = ? WHERE id = ?')
    .run(GONE.email, gone.id);
  const stay = addUser(ctx, 'Stay');
  addPlanet(ctx, gone.id, { p: 4 });
  addPlanet(ctx, stay.id, { p: 9 });
  seedMarkers(ctx.db, others ? stay.id : gone.id, holder);
  return { ctx, gone: ctx.players.get(gone.id)!, stay };
}

/** The tables, besides the accounts themselves, that still hold the deleted account. */
function holding(db: Db): string[] {
  const all = declared();
  return tablesOf(db).filter((table) => {
    const where = holdsAccount(db, table, all.get(table)?.holds ?? {});
    return (
      db.prepare(`SELECT 1 FROM ${table} WHERE ${where} LIMIT 1`).get(GONE) !==
      undefined
    );
  });
}

describe('the deletion of an account over the whole schema (#578)', () => {
  it('has one declaration for every table of the schema', () => {
    const { ctx } = world();
    const tables = tablesOf(ctx.db);
    const missing = tables.filter((table) => !declared().has(table));
    expect(
      missing.map(
        (table) =>
          `${table}: declare accountDeletion in the module of the table`,
      ),
    ).toEqual([]);
    expect([...declared().keys()].sort()).toEqual(tables);
  });

  it.each([
    ['its links', false],
    ['the columns that hold it without a link', true],
  ])(
    'leaves no row of the account, named by %s, but in a table that keeps it until the round ends',
    (_, others) => {
      const { ctx, gone } = world(others);
      // Many tables hold the account before.
      expect(holding(ctx.db).length).toBeGreaterThan(others ? 5 : 20);
      deleteAccount(ctx, gone, 'secret1');
      const kept = (table: string) =>
        declared().get(table)?.how === 'keepUntilRoundEnd';
      expect(
        holding(ctx.db)
          .filter((table) => !kept(table))
          .map(
            (table) =>
              `table ${table} still holds a row of the deleted account; declare accountDeletion in its module`,
          ),
      ).toEqual([]);
      expect(ctx.players.get(gone.id)).toBeNull();
    },
  );

  it('declares the columns that hold a player, as pinned', () => {
    // The columns a table holds a player in without a foreign key are what
    // the schema-wide test seeds a marker in; one declaration lost leaves the
    // column unchecked and nothing else notices, so the list is pinned by hand.
    const HOLDS: Record<string, Record<string, string>> = {
      audit_events: { actor: 'id', target: 'id' },
      invitations: { email: 'email' },
      last_targets: { owner: 'id' },
      mail_queue: { recipient: 'email' },
      reports: { body: 'participants' },
      round_participants: { player: 'id', name: 'name' },
      score_pass: { pass: 'id' },
    };
    const found = Object.fromEntries(
      [...declared().values()]
        .filter((d) => d.holds !== undefined)
        .map((d) => [d.table, d.holds]),
    );
    expect(found).toEqual(HOLDS);
  });

  it('names a known way for every declaration', () => {
    // The five ways are pinned by hand: a way a typo or a change turned into
    // another word would still run (a cascade by the foreign key deletes the
    // rows whatever the word says), so nothing else tells it.
    const ways = [
      'cascade',
      'setNull',
      'deleteWhere',
      'keepUntilRoundEnd',
      'keepAnonymised',
    ];
    const unknown = [...declared().values()]
      .filter((d) => !ways.includes(d.how))
      .map((d) => `${d.table}: ${d.how}`);
    expect(unknown).toEqual([]);
  });

  it('says why of every declaration, in words', () => {
    // The text is what a reader of the module learns of the deletion: a
    // declaration with an empty one, or only a word, tells nothing.
    const thin = [...declared().values()]
      .filter((d) => d.why.trim().split(/\s+/).length < 2)
      .map((d) => d.table);
    expect(thin).toEqual([]);
  });

  it('keeps the rows of the other player', () => {
    const { ctx, gone, stay } = world();
    deleteAccount(ctx, gone, 'secret1');
    expect(ctx.players.get(stay.id)).not.toBeNull();
    expect(ctx.planets.home(stay.id)).not.toBeNull();
  });
});

describe('the declarations (#578)', () => {
  const one = (
    name: string,
    ...list: AccountDeletion[]
  ): (typeof ACCOUNT_DELETIONS)[number] =>
    [name, list] as unknown as (typeof ACCOUNT_DELETIONS)[number];

  it('throw for a table declared twice, naming both files', () => {
    expect(() =>
      declarationsOf([
        one('a', { table: 't', how: 'cascade', why: '' }),
        one('b', { table: 't', how: 'keepAnonymised', why: '' }),
      ]),
    ).toThrow(
      'account deletion table "t" is defined in src/server/a.ts and in src/server/b.ts.',
    );
  });

  it('throw for an order used twice and for a name that is no table or column', () => {
    expect(() =>
      declarationsOf([
        one('a', {
          table: 't',
          how: 'deleteWhere',
          order: 1,
          where: '1',
          why: '',
        }),
        one('b', {
          table: 'u',
          how: 'deleteWhere',
          order: 1,
          where: '1',
          why: '',
        }),
      ]),
    ).toThrow(
      'account deletion order "1" is defined in src/server/a.ts and in src/server/b.ts.',
    );
    expect(() =>
      declarationsOf([
        one('a', { table: 't; DROP TABLE x', how: 'cascade', why: '' }),
      ]),
    ).toThrow(
      'src/server/a.ts: "t; DROP TABLE x" is not a table or column name.',
    );
    expect(() =>
      declarationsOf([
        one('a', { table: 't', how: 'setNull', columns: ['a b'], why: '' }),
      ]),
    ).toThrow('src/server/a.ts: "a b" is not a table or column name.');
    expect(() =>
      declarationsOf([
        one('a', {
          table: 't',
          how: 'cascade',
          holds: { 'x-y': 'id' },
          why: '',
        }),
      ]),
    ).toThrow('src/server/a.ts: "x-y" is not a table or column name.');
  });

  it('run the deletions by their order, then the columns set to NULL', () => {
    const ctx = testCtx();
    const db = ctx.db;
    db.exec(`
      CREATE TABLE da (who TEXT); CREATE TABLE db2 (who TEXT); CREATE TABLE dc (who TEXT, mail TEXT);
      INSERT INTO da VALUES ('u_X'), ('u_Y');
      INSERT INTO db2 VALUES ('u_X');
      INSERT INTO dc VALUES ('u_X', 'x@example.org'), ('u_Y', 'x@example.org');
    `);
    const seen: string[] = [];
    const prepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => (seen.push(sql), prepare(sql))) as never;
    runDeletion(
      db,
      [
        one(
          'late',
          {
            table: 'db2',
            how: 'deleteWhere',
            order: 20,
            where: 'who = @id',
            why: '',
          },
          { table: 'dc', how: 'setNull', columns: ['who'], why: '' },
        ),
        one('early', {
          table: 'da',
          how: 'deleteWhere',
          order: 10,
          where: 'who = @id',
          why: '',
        }),
      ],
      { id: 'u_X', name: 'X', email: 'x@example.org' },
    );
    delete (db as Partial<Db>).prepare;
    expect(seen).toEqual([
      'DELETE FROM da WHERE who = @id',
      'DELETE FROM db2 WHERE who = @id',
      'UPDATE dc SET who = NULL WHERE who = ?',
    ]);
    expect(db.prepare('SELECT who FROM da').pluck().all()).toEqual(['u_Y']);
    expect(db.prepare('SELECT who FROM dc ORDER BY who').pluck().all()).toEqual(
      [null, 'u_Y'],
    );
  });
});
