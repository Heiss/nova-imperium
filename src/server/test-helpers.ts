import { createVault } from './data-key.ts';
// Test setup for the server: a real SQLite database in memory, a clock the
// test moves, a seeded random generator and readable ids.
import Database from 'better-sqlite3';
import { onTestFinished } from 'vitest';
import { seeded } from '../test/fixtures.ts';
import {
  statementCache,
  type StatementCache,
} from '../test/statement-cache.ts';
import { DEFAULT_EXPLAIN } from '../core/explain.ts';
import { DEFAULT_LEVEL_MODE } from '../core/level-overview.ts';
import type { ActionName, Wire } from '../core/actions.ts';
import type { Planet } from '../core/types.ts';
import type { Config } from './config.ts';
import { openDatabase, type Db } from './db/database.ts';
import type { User } from './db/repos/players.ts';
import type { Report } from './db/repos/reports.ts';
import { Store } from './db/store.ts';
import { createCtx, type Ctx } from './game/context.ts';
import { ANNOUNCEMENT_TITLE } from './announcements.ts';
import backfills from './db/migrations/578/migrations.ts';

export interface TestCtx extends Ctx {
  clock: { t: number };
  /** The facade over the same repositories, for the store tests (#117). */
  store: Store;
  /** The statement cache of the database: on for a database of `testCtx`. */
  statements: StatementCache;
}

let template: Buffer | undefined;

/**
 * A new migrated in-memory database. The migrations run once per test file;
 * every further database is a copy of that result with the pragmas of
 * `openDatabase` (about 1 ms instead of about 40 ms).
 */
function memoryDatabase(): Db {
  template ??= openDatabase(':memory:').serialize();
  const db = new Database(template);
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  try {
    // Nothing else closes it: the memory of an open in-memory database is not
    // returned to the system while a long-lived Stryker worker runs.
    onTestFinished(() => {
      if (db.open) db.close();
    });
  } catch {
    // Made outside a test (a `beforeAll`, the top of a file): it lives on.
  }
  return db;
}

/**
 * One migrated in-memory database for a property test that builds a world per
 * generated case. `open()` hands out the database as it was migrated, with
 * the statement cache on, and `rewind()` takes every change of the case back
 * (a savepoint, so the database, its statements and its pragmas stay): a case
 * then costs its own rows, not a new database. A case that ends in an error
 * is rewound by the next `open()`.
 */
export interface CaseDb {
  open(): Db;
  rewind(): void;
}

export function caseDatabase(): CaseDb {
  let db: Db | undefined;
  let open = false;
  const rewind = (): void => {
    if (!db?.open || !open) return;
    db.exec('ROLLBACK TO SAVEPOINT test_case; RELEASE SAVEPOINT test_case');
    open = false;
  };
  return {
    open() {
      // A test that ended closed the database of an earlier test.
      if (!db?.open) {
        db = memoryDatabase();
        open = false;
        statementCache(db).on();
      }
      rewind();
      db.exec('SAVEPOINT test_case');
      open = true;
      return db;
    },
    rewind,
  };
}

/** The input of a test that is on purpose not the declared one: junk a validation test must see refused. */
export const loose = <K extends ActionName>(input: object): Wire<K> =>
  input as Wire<K>;

/** The key of the tests: fixed, never a key of a real server (#620). */
const testDataKey = Buffer.alloc(32, 7);
const testVault = createVault(testDataKey);

/** A name as a whole word, its letters escaped. */
const wholeWord = (name: string): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`,
    'u',
  );

/**
 * Every report a test writes is checked (#578): a player other than its
 * recipient whose name stands in the report must be among its
 * `participants`, so the deletion of that account finds the report, and
 * every participant is a player. A producer that forgets one, or names a
 * wrong one, fails its own tests. A server message is the admin's free
 * text: the deletion rewrites a name in it instead (announcements.ts, #590).
 */
function guardParticipants(store: Store): void {
  const reports = store.repos.reports;
  const append = reports.addReport.bind(reports);
  reports.addReport = (userId, report, keep) => {
    const { participants = [], ...rest } = report as typeof report & {
      participants?: readonly string[];
    };
    const words =
      report.title === ANNOUNCEMENT_TITLE ? '' : JSON.stringify(rest);
    const players = store.repos.players.all();
    const unknown = participants.filter(
      (id) => !players.some((player) => player.id === id),
    );
    if (unknown.length)
      throw new Error(
        `The report „${report.title}“ to ${userId} has participants that are no players: ${unknown.join(', ')} (#578).`,
      );
    for (const player of players)
      if (
        player.id !== userId &&
        !participants.includes(player.id) &&
        wholeWord(player.name).test(words)
      )
        throw new Error(
          `The report „${report.title}“ to ${userId} names ${player.name} (${player.id}) without them in participants (#578).`,
        );
    // The reports of the kind that were stored before #578 get their
    // participants from the migration once: it must find every player this
    // one names (a kind the migration misses leaves its old reports behind
    // when an account is deleted).
    if (
      words &&
      !NEW_REPORT_KINDS.some((token) => report.title.startsWith(token))
    )
      backfilled(store.db, userId, report);
    append(userId, report, keep);
  };
}

/**
 * The titles (their beginnings) of the kinds of report written only after
 * the backfill of #578 was on main: no stored report of such a kind lacks its
 * participants, so the backfill need not know it. A kind is added here by the
 * author of the change that introduces it; the migration itself is not changed
 * once it is on main (okf/architecture/patterns/15-repositories-and-round-reset.md).
 */
export const NEW_REPORT_KINDS: string[] = [];

/** The tables the migration of #578 reads, as small as it needs them (#684). */
const SMALL_SCHEMA = `
  CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE planets (g INTEGER, s INTEGER, p INTEGER, kind TEXT, owner TEXT);
  CREATE TABLE reports (id TEXT, user_id TEXT, time INTEGER, type TEXT, title TEXT, body TEXT);
`;

let small: Db | undefined;

/**
 * The participants the migration of #578 gives a report that was stored
 * without them (#684; owner, 2026-12-03). The migration runs on a small
 * database of its own that holds only the report, the recipient, the players
 * whose name stands in the report and the places whose coordinates stand in
 * its title: its UPDATE over the whole table of reports, once for every report
 * a test writes, was a cost that grew with the square of the reports. An
 * equivalence test per kind of report compares it with the real migration
 * (report-backfill-small.test.ts).
 */
export function backfilledParticipants(
  database: Db,
  userId: string,
  report: Report,
): string[] {
  const { id, time, type, title, ...rest } = report;
  const stored: Record<string, unknown> = { ...rest };
  delete stored.participants;
  const text = `${title}${JSON.stringify(stored)}`;
  small ??= new Database(':memory:').exec(SMALL_SCHEMA);
  small.exec('DELETE FROM users; DELETE FROM planets; DELETE FROM reports');
  const insert = small.prepare('INSERT INTO users VALUES (?, ?)');
  const named = database.prepare('SELECT id, name FROM users').all() as {
    id: string;
    name: string;
  }[];
  for (const player of named)
    if (player.id === userId || text.includes(player.name))
      insert.run(player.id, player.name);
  const places = database
    .prepare(
      "SELECT g, s, p, kind, owner FROM planets WHERE instr(?, '[' || g || ':' || s || ':' || p || ']') > 0",
    )
    .all(title) as {
    g: number;
    s: number;
    p: number;
    kind: string;
    owner: string;
  }[];
  const place = small.prepare('INSERT INTO planets VALUES (?, ?, ?, ?, ?)');
  for (const found of places)
    place.run(found.g, found.s, found.p, found.kind, found.owner);
  small
    .prepare('INSERT INTO reports VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, time, type, title, JSON.stringify(stored));
  for (const migration of backfills) small.exec(migration.sql);
  const record = small
    .prepare(
      "SELECT json_extract(body, '$.participants') AS found FROM reports",
    )
    .get() as { found: string | null };
  return record.found ? (JSON.parse(record.found) as string[]) : [];
}

/**
 * The report as it would have been stored before #578 (without
 * `participants`) goes through the backfill of the migration of #578; every
 * player it names must be among the participants the backfill gives it.
 */
function backfilled(database: Db, userId: string, report: Report): void {
  const given = backfilledParticipants(database, userId, report);
  const previous = { ...report } as Report & { participants?: unknown };
  delete previous.participants;
  const words = JSON.stringify(previous);
  for (const player of database.prepare('SELECT id, name FROM users').all() as {
    id: string;
    name: string;
  }[])
    if (
      player.id !== userId &&
      !given.includes(player.id) &&
      wholeWord(player.name).test(words)
    )
      throw new Error(
        `The report „${report.title}“ to ${userId} names ${player.name} (${player.id}), and the backfill of migration ${backfills[0]!.id} would not record them as a participant: stored before #578 it stays after their deletion (#578). Extend the migration.`,
      );
}

export function testCtx(start = 1_000_000, seed = 42, db?: Db): TestCtx {
  const clock = { t: start };
  let n = 0;
  const own = db === undefined;
  db ??= memoryDatabase();
  const statements = statementCache(db);
  if (own) statements.on();
  const store = new Store(db);
  guardParticipants(store);
  return {
    ...createCtx(store, {
      now: () => clock.t,
      rng: seeded(seed),
      id: () => `id${++n}`,
      vault: testVault,
    }),
    store,
    clock,
    statements,
  };
}

/**
 * Sets the clock of the test context. The field is named `t` and many tests
 * write it; new tests go through here (names of 4 letters, #546).
 */
export function setClock(context: TestCtx, time: number): void {
  Reflect.set(context.clock, 't', time);
}

export const testConfig = (over: Partial<Config> = {}): Config => ({
  instance: 'production',
  host: '127.0.0.1',
  port: 0,
  dataDir: './data',
  publicUrl: 'http://localhost:8080',
  secureCookies: false,
  trustProxy: false,
  sessionDays: 30,
  passwordMinLength: 15,
  inviteDays: 7,
  rateLimitAttempts: 20,
  rateLimitMinutes: 10,
  emailLoginCodes: false,
  webPush: false,
  smtp: null,
  dataKey: testDataKey,
  ...over,
});

/**
 * `hashPassword('secret1', 'salt')`, written out: computing it costs about
 * 0.2 s, in every test file that adds a user. test-helpers.test.ts fails when
 * the scrypt profile changes and this value has to be written again.
 */
export const TEST_PASSWORD_HASH =
  'scrypt-v2:33b01be12e07578cf2d18c7cff640cc80aae13f705d21234572a4c3d4dabea1af9254006ba8bb28bb969fda9a88d38935aa7e768a859756eaee41ad1cabf3090';

export function addUser(
  ctx: Ctx,
  name: string,
  over: Partial<User> = {},
): User {
  const u: User = {
    id: `u_${name}`,
    name,
    email: `${name.toLowerCase()}@example.org`,
    salt: 'salt',
    pw: TEST_PASSWORD_HASH,
    admin: false,
    probes: 1,
    explain: DEFAULT_EXPLAIN,
    levelTable: DEFAULT_LEVEL_MODE,
    readAt: 0,
    created: ctx.now(),
    research: {},
    rq: null,
    mainPlanet: null,
    mainSwitched: null,
    mainLockEnd: null,
    vacation: null,
    ...over,
  };
  ctx.players.save(u);
  return u;
}

export function addPlanet(
  ctx: Ctx,
  owner: string,
  over: Partial<Planet> = {},
): Planet {
  const g = over.g ?? 1;
  const s = over.s ?? 1;
  const p = over.p ?? 5;
  const planet: Planet = {
    id: `p${g}_${s}_${p}`,
    kind: 'planet',
    owner,
    name: `Planet ${owner}`,
    g,
    s,
    p,
    temp: 50,
    diameter: 12800,
    unlimited: false,
    res: { m: 100000, c: 100000, d: 100000 },
    b: {},
    ships: {},
    def: {},
    bq: null,
    sq: [],
    sqT: null,
    pct: {},
    t: ctx.now(),
    created: ctx.now(),
    ...over,
  };
  ctx.planets.save(planet);
  return planet;
}

/** A push device of a player (#192), written without the browser's keys check. */
export function subscribePush(ctx: Ctx, uid: string, device = 1): string {
  const endpoint = `https://fcm.googleapis.com/fcm/send/${uid}-${device}`;
  ctx.db
    .prepare('INSERT INTO push_subscriptions VALUES (?, ?, ?, ?)')
    .run(endpoint, uid, 'p256dh', 'auth');
  return endpoint;
}

/** The queued pushes: player, view and kind, in the order they were queued. */
export function queuedPushes(
  ctx: Ctx,
): { user: string; kind: string; topic: string | null }[] {
  return ctx.db
    .prepare(
      `SELECT s.user_id AS user, j.kind, j.topic FROM push_jobs j
       JOIN push_subscriptions s USING (endpoint) ORDER BY j.rowid`,
    )
    .all() as { user: string; kind: string; topic: string | null }[];
}
