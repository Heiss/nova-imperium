// Migrations with fixed IDs (#213): the order of the IDs, the record of run
// migrations in schema_migrations, the start of that record from the
// user_version of a database written before #213, and repeated runs.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import Database from 'better-sqlite3';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  describeSchema,
  migrationsThrough,
  placeOf,
  plansBefore,
  populate,
  snapshot,
  throughNumber,
} from '../../test/migrations.ts';
import {
  isDatabaseBusy,
  migrate,
  openDatabase,
  pendingMigrations,
  verifyBackup,
  type Db,
} from './database.ts';
import { orderViolation } from './migration-history.ts';
import { MIGRATIONS, type Migration } from './schema.ts';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nova-ids-'));
  file = path.join(dir, 'nova.sqlite');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/**
 * A database as the server before #213 wrote it: the SQL of the migrations
 * numbered 1 to n, each followed by its user_version, and no record of IDs.
 */
function legacyDatabase(
  target: string,
  n: number,
  migrations: readonly Migration[] = MIGRATIONS,
): Db {
  const db = new Database(target);
  db.pragma('foreign_keys = ON');
  const numbered = migrations
    .filter((m) => m.number !== undefined && m.number <= n)
    .toSorted((x, y) => x.number! - y.number!);
  db.transaction(() => {
    for (const m of numbered) {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.number}`);
    }
  })();
  return db;
}

const hasRecord = (db: Db): boolean =>
  db
    .prepare(
      "SELECT count(*) FROM sqlite_master WHERE name = 'schema_migrations'",
    )
    .pluck()
    .get() === 1;

/** The recorded IDs in the order SQLite stored them. */
const recorded = (db: Db): string[] =>
  db
    .prepare('SELECT id FROM schema_migrations ORDER BY rowid')
    .pluck()
    .all() as string[];

const version = (db: Db): number =>
  db.pragma('user_version', { simple: true }) as number;

const backups = (): string[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.bak'))
    .sort();

const ids = (list: readonly Migration[]): string[] => list.map((m) => m.id);

const a = { id: '20261101T0800-a', sql: 'CREATE TABLE t (x INTEGER);' };
const b = { id: '20261102T0900-b', sql: 'ALTER TABLE t ADD COLUMN y INTEGER;' };
const c = { id: '20261103T1000-c', sql: 'UPDATE t SET y = x * 2;' };
const insert = {
  id: '20261101T0900-insert',
  sql: 'INSERT INTO t (x) VALUES (1), (2);',
};
// The same, numbered as the migrations from before #213 are (D2).
const a1 = { ...a, number: 1 };
const insert2 = { ...insert, number: 2 };

describe('the released migrations', () => {
  // The IDs of the migrations released before #213, from the UTC commit
  // time of the commit on main that added each one. They never change.
  it('keep the IDs they got from the history of main', () => {
    const numbered = MIGRATIONS.filter((m) => m.number !== undefined);
    expect(numbered.map((m) => m.number)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    expect(ids(numbered)).toEqual([
      '20261106T2104-first-schema',
      '20261107T0911-account-tokens',
      '20261107T0924-guilds',
      '20261107T0945-push',
      '20261107T1403-achievements',
      '20261107T1417-admin-audit',
      '20261107T1556-announcement-text',
      '20261107T1556-passkeys',
      '20261108T1207-colonization',
      '20261112T1613-explanation-texts',
      '20261112T1652-research-planet',
      '20261112T2219-error-log',
      '20261113T0006-deploy-mission',
      '20261113T1126-planet-fields',
      '20261113T2315-places',
      '20261114T1315-harvest-mission',
      '20261114T1638-push-kinds',
      '20261114T1809-gift-fleet',
      '20261114T1856-guild-ranks',
      '20261115T0952-guild-chat',
    ]);
  });
});

describe('upgrade tests', () => {
  it('name a migration by its ID, not by its place', () => {
    expect(migrationsThrough('20261107T1556-passkeys')).toEqual(
      throughNumber(8),
    );
    expect(migrationsThrough(b.id, [a, b, c])).toEqual([a, b]);
    expect(migrationsThrough(a.id, [a, b, c])).toEqual([a]);
    expect(() => migrationsThrough('20261107T1556-nope')).toThrow(
      'No migration 20261107T1556-nope.',
    );
  });
});

// The upgrade tests of the 20 numbered migrations name their migration by
// its number, so a new migration that sorts between 14 and 20 while they
// are unreleased (the last release holds 13) cannot shift them.
describe('upgrade tests of the numbered migrations', () => {
  // Built from the 20 numbered migrations only, so a real new migration
  // that sorts among them does not move the places this test expects.
  const numbered = MIGRATIONS.filter((m) => m.number !== undefined);
  const fake = { id: '20261114T1400-fake', sql: 'SELECT 1;' };
  const withFake = [...numbered, fake].toSorted((x, y) =>
    x.id < y.id ? -1 : 1,
  );
  const idOf = (n: number): string =>
    MIGRATIONS.find((m) => m.number === n)!.id;

  it('keep the migrations they end at when a new one sorts among them', () => {
    expect(orderViolation(withFake)).toBeNull();
    expect(withFake.indexOf(fake)).toBe(16);
    for (let n = 1; n <= 20; n++) {
      expect(throughNumber(n, withFake).at(-1)!.id, `through ${n}`).toBe(
        idOf(n),
      );
      expect(throughNumber(n, numbered).at(-1)!.id).toBe(idOf(n));
      expect(throughNumber(n).at(-1)!.id).toBe(idOf(n));
      expect(withFake[placeOf(n, withFake) - 1]!.id).toBe(idOf(n));
    }
    // The database before 17 holds the new migration, which sorts before.
    expect(withFake.slice(0, placeOf(17, withFake) - 1).at(-1)).toBe(fake);
    // By place, every prefix from 17 on would end one migration early.
    expect(withFake.slice(0, 17).at(-1)).toBe(fake);
    expect(withFake.slice(0, 20).at(-1)!.id).toBe(idOf(19));
    expect(() => placeOf(21)).toThrow('No migration number 21.');
  });

  it('use numbers, not places', () => {
    const dir = 'src/server/db/upgrades';
    const files = readdirSync(dir).filter((f) =>
      /^migration-\d+\.test\.ts$/.test(f),
    );
    expect(files).toHaveLength(13);
    for (const f of files) {
      const source = readFileSync(path.join(dir, f), 'utf8');
      expect(source, f).not.toMatch(
        /MIGRATIONS\.slice\(|databaseAt\(\d|plansBefore\(\d|upgrade\(\d/,
      );
    }
  });
});

describe('a new database', () => {
  it('runs every migration in the order of the IDs and records each', () => {
    const db = openDatabase(':memory:');
    expect(recorded(db)).toEqual(ids(MIGRATIONS));
    expect(version(db)).toBe(MIGRATIONS.length);
    db.close();
  });

  it('records no migration for an empty list and makes no backup', () => {
    const db = openDatabase(file, []);
    expect(hasRecord(db)).toBe(true);
    expect(recorded(db)).toEqual([]);
    expect(version(db)).toBe(0);
    db.close();
    expect(backups()).toEqual([]);
  });

  it('returns the migrations still to run', () => {
    const db = new Database(':memory:');
    expect(pendingMigrations(db, [a, b])).toEqual([a, b]);
    migrate(db, [a]);
    expect(pendingMigrations(db, [a, b, c])).toEqual([b, c]);
    expect(pendingMigrations(db, [a])).toEqual([]);
    // A database that ran c without b (a database of main, see below).
    migrate(db, [a, { ...c, sql: 'SELECT 1;' }]);
    expect(pendingMigrations(db, [a, b, c])).toEqual([b]);
    db.close();
  });
});

describe('repeated runs', () => {
  it('run nothing twice, change nothing and make no backup', () => {
    openDatabase(file, [a, insert]).close();
    const db = openDatabase(file, [a, insert]);
    expect(migrate(db, [a, insert])).toBe(0);
    expect(db.prepare('SELECT count(*) FROM t').pluck().get()).toBe(2);
    expect(recorded(db)).toEqual([a.id, insert.id]);
    expect(version(db)).toBe(2);
    db.close();
    expect(backups()).toEqual([]);
  });

  it('run only the new migrations and back up before them', () => {
    openDatabase(file, [a, insert]).close();
    const db = openDatabase(file, [a, insert, b]);
    expect(recorded(db)).toEqual([a.id, insert.id, b.id]);
    expect(version(db)).toBe(3);
    expect(db.prepare('SELECT count(*) FROM t').pluck().get()).toBe(2);
    db.close();
    expect(backups()).toEqual(['nova.sqlite.v2.bak']);
  });
});

describe('a database from before #213', () => {
  it.each([0, 1, 7, 8, 19, 20])(
    'at user_version %i has run the first migrations and runs the rest',
    (n) => {
      legacyDatabase(file, n).close();
      // A migration that ran again would fail: its tables exist already.
      const db = openDatabase(file);
      expect(recorded(db)).toEqual(ids(MIGRATIONS));
      expect(version(db)).toBe(MIGRATIONS.length);
      db.close();
      expect(backups()).toEqual(n === 0 ? [] : [`nova.sqlite.v${n}.bak`]);
    },
  );

  it('runs the migrations above its user_version only', () => {
    legacyDatabase(file, 2, [a1, insert2]).close();
    const db = openDatabase(file, [a1, insert2, b, c]);
    expect(db.prepare('SELECT x, y FROM t ORDER BY x').all()).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
    ]);
    expect(recorded(db)).toEqual([a.id, insert.id, b.id, c.id]);
    db.close();
  });

  // D2 counts the numbered migrations, not the places in the list: a new
  // migration may sort between them while they are unreleased.
  it('has run the numbered migrations, wherever a new one sorts', () => {
    legacyDatabase(file, 2, [a1, insert2]).close();
    const mid = { id: '20261101T0830-mid', sql: 'CREATE TABLE m (z INTEGER);' };
    const db = openDatabase(file, [a1, mid, insert2]);
    expect(db.prepare('SELECT count(*) FROM t').pluck().get()).toBe(2);
    expect(db.prepare('SELECT count(*) FROM m').pluck().get()).toBe(0);
    expect(recorded(db)).toEqual([a.id, insert.id, mid.id]);
    expect(version(db)).toBe(3);
    db.close();
  });

  it('is refused when it is newer than the server, and stays as it was', () => {
    legacyDatabase(file, 2, [a1, insert2]).close();
    expect(() => openDatabase(file, [a1])).toThrow(
      'The database has schema version 2, this server knows 1. Use the newer image or restore a backup.',
    );
    // Only the numbered migrations count for a database from before #213.
    expect(() =>
      openDatabase(file, [a1, { ...insert, number: undefined }]),
    ).toThrow('The database has schema version 2, this server knows 1.');
    const db = new Database(file);
    expect(hasRecord(db)).toBe(false);
    expect(version(db)).toBe(2);
    db.close();
    expect(backups()).toEqual([]);
  });

  it('keeps no record when a migration fails', () => {
    legacyDatabase(file, 1, [a1]).close();
    const bad = { id: '20261102T0000-bad', sql: 'INSERT INTO nope VALUES (1)' };
    expect(() => openDatabase(file, [a1, bad])).toThrow(/no such table: nope/);
    const db = new Database(file);
    expect(hasRecord(db)).toBe(false);
    expect(version(db)).toBe(1);
    db.close();
  });

  // A real database of version 20, written as the released server wrote
  // it, with generated data of every table: the new server only starts the
  // record, keeps every row and leaves a backup of version 20.
  // It runs every migration up to 20 on generated data: seconds, and above
  // the default limit of five under the coverage of a mutation run (CI of
  // #306), so its own limit.
  it('of version 20 with data keeps everything and records the 20 IDs', () => {
    const through20 = throughNumber(20);
    const after20 = placeOf(20) + 1;
    for (const plan of fc.sample(plansBefore(after20), {
      numRuns: 5,
      seed: 213,
    })) {
      rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(path.join(tmpdir(), 'nova-ids-'));
      file = path.join(dir, 'nova.sqlite');
      const old = legacyDatabase(file, 20);
      populate(old, describeSchema(old), plan);
      const before = snapshot(old);
      old.close();

      const db = openDatabase(file, through20);
      const after = snapshot(db);
      expect(after.data).toEqual(before.data);
      for (const [name, sql] of before.schema)
        expect(after.schema.get(name), name).toBe(sql);
      expect([...after.schema.keys()].toSorted()).toEqual(
        [...before.schema.keys(), 'schema_migrations'].toSorted(),
      );
      expect(recorded(db)).toEqual(ids(through20));
      expect(version(db)).toBe(20);
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(db.pragma('foreign_key_check')).toEqual([]);
      db.close();

      const bak = path.join(dir, 'nova.sqlite.v20.bak');
      expect(existsSync(bak)).toBe(true);
      const copy = new Database(bak, { readonly: true });
      expect(snapshot(copy)).toEqual(before);
      expect(hasRecord(copy)).toBe(false);
      copy.close();
    }
  }, 60_000);
});

// Two servers start on the same database at once (a restart while the old
// container still runs): the second waits for the write lock of the first
// and then finds the migrations run (BEGIN IMMEDIATE, CodeRabbit on #238).
describe('two connections migrating at once', () => {
  // A worker thread is the second connection: it opens the database while
  // this thread holds the write lock in the middle of the same migration.
  const WORKER = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.module).then(({ openDatabase, verifyBackup }) => {
      parentPort.postMessage({ ready: true });
      // Says that this connection asks for the write lock: the call that waits
      // for the first connection (review of #682).
      const Database = require('better-sqlite3');
      const exec = Database.prototype.exec;
      Database.prototype.exec = function (sql) {
        if (sql === 'BEGIN IMMEDIATE') parentPort.postMessage({ asking: true });
        return exec.call(this, sql);
      };
      // The flag is set before the first connection commits: a copy or a
      // check by this worker before that ran outside the write lock (#677).
      const committed = new Int32Array(workerData.committed);
      const verify = (db, target, version) => {
        if (Atomics.load(committed, 0) !== 1)
          throw new Error('verify ran before the first connection committed');
        verifyBackup(db, target, version);
      };
      try {
        const db = openDatabase(workerData.file, workerData.migrations, verify);
        const ids = db.prepare('SELECT id FROM schema_migrations ORDER BY id').pluck().all();
        const rows = db.prepare('SELECT count(*) FROM t').pluck().get();
        const version = db.pragma('user_version', { simple: true });
        db.close();
        parentPort.postMessage({ ids, rows, version });
      } catch (e) {
        parentPort.postMessage({ error: e.message });
      }
    });
  `;

  it('lets the second ask for the lock before the commit, run after it and run nothing a second time', async () => {
    legacyDatabase(file, 1, [a1]).close();
    const list = [a1, insert];
    const first = new Database(file);
    first.pragma('journal_mode = WAL');
    first.pragma('foreign_keys = ON');
    first.exec('BEGIN IMMEDIATE');
    const committed = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(WORKER, {
      eval: true,
      workerData: {
        module: new URL('./database.ts', import.meta.url).href,
        file,
        migrations: list,
        committed: committed.buffer,
      },
    });
    const messages: Record<string, unknown>[] = [];
    // The messages are kept in a queue: one that arrives before the test asks
    // for it is not lost.
    const inbox: Record<string, unknown>[] = [];
    let failure: unknown;
    let wake: (() => void) | undefined;
    worker.on('message', (message: Record<string, unknown>) => {
      inbox.push(message);
      wake?.();
    });
    worker.on('error', (error) => {
      failure = error;
      wake?.();
    });
    const next = async (): Promise<Record<string, unknown>> => {
      while (inbox.length === 0) {
        if (failure) throw failure;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
      return inbox.shift()!;
    };
    try {
      messages.push(await next());
      messages.push(await next());
      const result = next();
      // No sleep: the worker may be waiting for the lock or not yet at it, and
      // the outcome is the same. What it must never do is copy or check
      // before the first connection committed (its `verify` fails then); the
      // test of the lock itself is the next one, without a second thread.
      expect(migrate(first, list)).toBe(1);
      Atomics.store(committed, 0, 1);
      first.exec('COMMIT');
      messages.push(await result);
    } finally {
      first.close();
      await worker.terminate();
    }
    expect(messages).toEqual([
      { ready: true },
      { asking: true },
      { ids: [a.id, insert.id], rows: 2, version: 2 },
    ]);
  });

  // #677: the copy and its check ran before the write lock, so a second
  // process that migrated in between made a good start fail ("No good
  // backup") or left a copy of the wrong version. The injected check is the
  // moment between the copy and its check: another connection that wants to
  // migrate now must find the lock taken.
  it('holds the write lock from the decision to the end of the migration', () => {
    legacyDatabase(file, 1, [a1]).close();
    const list = [a1, insert];
    const other = new Database(file);
    other.pragma('busy_timeout = 0');
    other.pragma('foreign_keys = ON');
    let refused: unknown;
    const opened = openDatabase(file, list, (live, target, version) => {
      try {
        migrate(other, list);
      } catch (e) {
        refused = e;
      }
      verifyBackup(live, target, version);
    });
    try {
      expect(isDatabaseBusy(refused)).toBe(true);
      expect(
        opened
          .prepare('SELECT id FROM schema_migrations ORDER BY id')
          .pluck()
          .all(),
      ).toEqual([a.id, insert.id]);
      expect(opened.pragma('user_version', { simple: true })).toBe(2);
      expect(existsSync(`${file}.v1.bak`)).toBe(true);
      // The copy has the version it is named for.
      const copy = new Database(`${file}.v1.bak`, { readonly: true });
      expect(copy.pragma('user_version', { simple: true })).toBe(1);
      copy.close();
    } finally {
      opened.close();
      other.close();
    }
  });

  it('does not hold the write lock after the open, or after a refused one', () => {
    legacyDatabase(file, 1, [a1]).close();
    const other = new Database(file);
    other.pragma('busy_timeout = 0');
    try {
      expect(() =>
        openDatabase(file, [a1, insert], () => {
          throw new Error('no copy');
        }),
      ).toThrow('No good backup');
      other.exec('BEGIN IMMEDIATE');
      other.exec('ROLLBACK');
      openDatabase(file, [a1, insert]).close();
      other.exec('BEGIN IMMEDIATE');
      other.exec('ROLLBACK');
    } finally {
      other.close();
    }
  });

  // Review of #682: a failing ROLLBACK must not hide the error that made the
  // open fail, and must not leave the connection (and so the lock) open.
  it('keeps the first error and closes the lock connection when its rollback fails', () => {
    legacyDatabase(file, 1, [a1]).close();
    const other = new Database(file);
    other.pragma('busy_timeout = 0');
    const exec = Database.prototype.exec;
    const failing = vi
      .spyOn(Database.prototype, 'exec')
      .mockImplementation(function (this: Db, statement: string) {
        if (statement === 'ROLLBACK') throw new Error('rollback failed');
        return exec.call(this, statement);
      });
    try {
      expect(() =>
        openDatabase(file, [a1, insert], () => {
          throw new Error('no copy');
        }),
      ).toThrow('No good backup');
      failing.mockRestore();
      // The connection is closed, so SQLite has rolled its transaction back.
      other.exec('BEGIN IMMEDIATE');
      other.exec('ROLLBACK');
    } finally {
      failing.mockRestore();
      other.close();
    }
  });
});

describe('the order of the IDs', () => {
  it('refuses a list out of order before it changes anything', () => {
    const db = new Database(':memory:');
    expect(() => migrate(db, [b, a])).toThrow(
      `Migration ${a.id} does not sort after ${b.id}.`,
    );
    expect(() => migrate(db, [a, { ...b, id: 'b' }])).toThrow(
      /^Migration 2: "b" is no migration ID/,
    );
    expect(hasRecord(db)).toBe(false);
    expect(version(db)).toBe(0);
    db.close();
  });

  // D3: a release upgrades in the order of the IDs, so a new database and
  // one upgraded from any release end the same.
  it('gives the same schema and data on a new and on an upgraded database', () => {
    const fresh = new Database(':memory:');
    migrate(fresh, [a, insert, b, c]);
    for (const start of [1, 2, 3]) {
      const db = new Database(':memory:');
      migrate(db, [a, insert, b, c].slice(0, start));
      migrate(db, [a, insert, b, c]);
      expect(snapshot(db)).toEqual(snapshot(fresh));
      expect(recorded(db)).toEqual(recorded(fresh));
      db.close();
    }
    fresh.close();
  });

  // Acceptance criterion 1 of #213 under the rule of the owner
  // (2026-11-16): after the release [a, insert], one pull request adds p and
  // another the newer q; q is merged first. A database that ran main in
  // between runs p after q; a new database and one upgraded from the
  // release run p before q; all end with the same schema and data.
  it('runs an unreleased migration older than one the database has run', () => {
    const p = {
      id: '20261102T0900-p',
      sql: 'ALTER TABLE t ADD COLUMN y INTEGER;',
    };
    const q = {
      id: '20261103T1000-q',
      sql: 'CREATE TABLE u (z INTEGER) STRICT;',
    };
    const all = [a, insert, p, q];
    const sorted = (db: Db): string[] => recorded(db).toSorted();

    openDatabase(file, [a, insert, q]).close();
    const dev = openDatabase(file, all);
    expect(recorded(dev)).toEqual([a.id, insert.id, q.id, p.id]);
    expect(version(dev)).toBe(4);
    expect(backups()).toEqual(['nova.sqlite.v3.bak']);

    const fresh = openDatabase(':memory:', all);
    const upgraded = new Database(':memory:');
    migrate(upgraded, [a, insert]);
    expect(migrate(upgraded, all)).toBe(2);
    expect(recorded(upgraded)).toEqual(ids(all));
    for (const db of [dev, upgraded]) {
      expect(snapshot(db)).toEqual(snapshot(fresh));
      expect(sorted(db)).toEqual(sorted(fresh));
      db.close();
    }
    fresh.close();
  });

  it('refuses a database that ran a migration this server does not know', () => {
    const unknown = (ran: Migration): string =>
      `The database has run migration ${ran.id}, which this server does not know. Use the newer image or restore a backup.`;
    const db = new Database(':memory:');
    migrate(db, [a, b, c]);
    expect(() => migrate(db, [a, b])).toThrow(unknown(c));
    expect(() => migrate(db, [a, c])).toThrow(unknown(b));
    expect(recorded(db)).toEqual([a.id, b.id, c.id]);
    expect(version(db)).toBe(3);
    db.close();
  });
});
