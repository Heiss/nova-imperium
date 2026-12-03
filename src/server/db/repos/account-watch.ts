// The rows of the account watch (#540): the marks of the actions, the
// contacts between players, the cases for the admin and the shared
// connections. Addresses, sessions and devices are keyed hashes only
// (src/server/game/account-device.ts); see migration 20261201T0300.
import type { Db } from '../database.ts';
import type { AccountDeletion } from '../account-deletion.ts';
import type { RepositoryModule } from './contract.ts';
import { GONE } from '../../../core/account-watch-texts.ts';
import type { RoundReset } from '../round-reset.ts';
import {
  isPlain,
  parsePlain,
  readOne,
  readRow,
  readRows,
  type Typed,
} from '../typed-rows.ts';
import { once } from './rows.ts';

/** The hashes of one action of a player in one minute. */
export interface Mark {
  session: string;
  address: string;
  device: string;
}

/** A fleet of one player that reached the planet of another. */
export interface Contact {
  /** The row; none before it is stored. */
  id?: number;
  sender: string;
  receiver: string;
  kind: string;
  moment: number;
}

/** A contact as stored: it has its row. */
type StoredContact = Contact & { id: number };

/** The kinds of a case. */
export type CaseKind = 'sharing' | 'multiple';

/** A case for the admin. */
interface AccountCase {
  id: number;
  kind: CaseKind;
  /** The ids of the accounts, sorted. */
  members: string[];
  first: number;
  last: number;
  times: number;
  /** The details, as saved (the minutes, the contacts). */
  detail: Record<string, unknown>;
  closed: number | null;
}

/** A connection one of the two agreed to: it has the time. */
type AgreedConnection = SharedConnection & { agreed: number };

/** Two players who share a connection; `low` sorts before `high`. */
export interface SharedConnection {
  lower: string;
  high: string;
  asker: string;
  asked: number;
  agreed: number | null;
  confirmed: number | null;
  /** When the other refused it; such a row is no connection, only a lock. */
  refused: number | null;
}

export interface AccountWatch {
  /** Keeps the mark of an action; the same mark in the same minute once. */
  mark(player: string, minute: number, mark: Mark): void;
  /** The marks of a player in one minute. */
  marksAt(player: string, minute: number): Mark[];
  /** Whether the player used the device in a minute from <since> to before <before>. */
  knows(player: string, device: string, since: number, before: number): boolean;
  /** On how many UTC days before <before> the player left marks. */
  daysBefore(player: string, before: number): number;
  /** Keeps a contact between two players. */
  contact(contact: Contact): void;
  /**
   * The contacts not yet in a case, since <since>, between two players who
   * used one address since then, in any order of the two facts.
   */
  sharedContacts(since: number): StoredContact[];
  /** Marks the contacts as held by a case. */
  reported(ids: readonly number[], at: number): void;
  /**
   * Opens a case, or counts the open one of the same kind and accounts
   * again; true when it is new.
   */
  report(
    kind: CaseKind,
    members: readonly string[],
    at: number,
    detail: object,
  ): boolean;
  /** The cases, the open ones first, the newest first. */
  cases(): AccountCase[];
  /** Closes an open case; false when there is none of that id. */
  close(id: number, at: number): boolean;
  /** The shared connection of two players, in any order. */
  connection(one: string, other: string): SharedConnection | undefined;
  /** The shared connections of a player. */
  connectionsOf(player: string): SharedConnection[];
  /** Every shared connection that both players agreed to. */
  agreedConnections(): AgreedConnection[];
  /** Asks for a shared connection; false when the two already have one. */
  request(asker: string, other: string, at: number): boolean;
  /** Sets a time of a shared connection: `agreed` or `confirmed`. */
  stamp(
    one: string,
    other: string,
    field: 'agreed' | 'confirmed',
    at: number,
  ): void;
  /** Ends a shared connection; false when there is none. */
  finish(one: string, other: string): boolean;
  /** The other refused the request: the row stays as a lock on a new request. */
  refuse(one: string, other: string, at: number): void;
  /** The open requests a player asked for (neither agreed nor refused). */
  openAsks(player: string): number;
  /**
   * An account is deleted: its id leaves the open cases (members and the
   * senders of the contacts), marked as `GONE`; a case with fewer than two
   * living accounts is closed at <at>; an open case that becomes equal to
   * another open one is merged into it.
   */
  forget(player: string, at: number): void;
  /** Deletes the marks and contacts before <before>, and the cases closed before it. */
  purge(before: number): void;
  /** The audit lines of cases (`accountCase`) and of confirmed pairs (`confirmSharedConnection`) that name the account, as target or in the detail. */
  caseLines(id: string): CaseLine[];
  /** Rewrites the target and the detail of one such audit line. */
  setCaseLine(line: number, target: string | null, detail: string): void;
}

/** An audit line of a case. */
interface CaseLine {
  id: number;
  target: string | null;
  detail: string;
}

/** A day in milliseconds, for the days of the marks. */
const DAY_MS = 86_400_000;

/** The two players of a pair in their stored order. */
const pair = (first: string, other: string): [string, string] =>
  first < other ? [first, other] : [other, first];

/** The columns of a mark, a contact, a case and a shared connection, as the queries read them. */
const MARK = {
  session: 'string',
  address: 'string',
  device: 'string',
} as const;
const CONTACT = {
  id: 'number',
  sender: 'string',
  receiver: 'string',
  kind: 'string',
  moment: 'number',
} as const;
const CASE_OPEN = {
  id: 'number',
  kind: ['sharing', 'multiple'],
  members: 'string',
  first: 'number',
  last: 'number',
  times: 'number',
  detail: 'string',
} as const;
const CASE = { ...CASE_OPEN, closed: 'number?' } as const;
const TWIN = {
  id: 'number',
  first: 'number',
  last: 'number',
  times: 'number',
  detail: 'string',
} as const;
const CONNECTION = {
  lower: 'string',
  high: 'string',
  asker: 'string',
  asked: 'number',
  agreed: 'number?',
  confirmed: 'number?',
  refused: 'number?',
} as const;

const AGREED = { ...CONNECTION, agreed: 'number' } as const;

type CaseRow = Typed<typeof CASE_OPEN>;

/** The entries of <added> that <saved> does not hold yet: a contact stands in a case once, also when a report is repeated. */
function fresh(
  saved: readonly unknown[],
  added: readonly unknown[],
): unknown[] {
  const known = new Set(saved.map((entry) => JSON.stringify(entry)));
  return added.filter((entry) => {
    const text = JSON.stringify(entry);
    if (known.has(text)) return false;
    known.add(text);
    return true;
  });
}

/**
 * The detail of an open case after another report: a list (the contacts) is
 * continued with the new entries, any other value is the latest one (review
 * of #574: the earlier contacts must not vanish).
 */
function joined(saved: string, added: object): Record<string, unknown> {
  const before = parsePlain(saved);
  const result: Record<string, unknown> = { ...before };
  for (const [name, value] of Object.entries(added)) {
    const previous = before[name];
    result[name] =
      Array.isArray(previous) && Array.isArray(value)
        ? [...previous, ...fresh(previous, value)]
        : value;
  }
  return result;
}

/** The detail of a case with the senders of one account replaced. */
function withoutSender(saved: string, player: string): string {
  const detail = parsePlain(saved);
  const contacts: unknown = detail.contacts;
  if (Array.isArray(contacts))
    detail.contacts = contacts.map((contact: unknown) =>
      isPlain(contact) && contact.sender === player
        ? { ...contact, sender: GONE }
        : contact,
    );
  return JSON.stringify(detail);
}

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly mark = once(() =>
    this.preparing.prepare(
      'INSERT OR IGNORE INTO access_marks VALUES (?, ?, ?, ?, ?)',
    ),
  );
  readonly marksAt = once(() =>
    this.preparing.prepare(`SELECT session, address, device FROM access_marks
         WHERE player = ? AND minute = ? ORDER BY session, address, device`),
  );
  readonly knows = once(() =>
    this.preparing.prepare(
      'SELECT 1 FROM access_marks WHERE player = ? AND device = ? AND minute >= ? AND minute < ? LIMIT 1',
    ),
  );
  readonly contact = once(() =>
    this.preparing.prepare(
      'INSERT INTO account_contacts (sender, receiver, kind, at) VALUES (?, ?, ?, ?)',
    ),
  );
  readonly sharedContacts = once(() =>
    this.preparing
      .prepare(`SELECT rowid AS id, sender, receiver, kind, at AS moment FROM account_contacts AS contact
         WHERE reported IS NULL AND at >= ? AND EXISTS (
           SELECT 1 FROM access_marks AS one
           JOIN access_marks AS other ON other.address = one.address
           WHERE one.player = contact.sender AND other.player = contact.receiver
             AND one.minute >= ? AND other.minute >= ?)
         ORDER BY at, sender, receiver, kind`),
  );
  readonly reported = once(() =>
    this.preparing.prepare(
      'UPDATE account_contacts SET reported = ? WHERE rowid = ?',
    ),
  );
  readonly report = once(() =>
    this.preparing.prepare(
      'SELECT id, detail FROM account_cases WHERE kind = ? AND members = ? AND closed IS NULL',
    ),
  );
  readonly reportSecond = once(() =>
    this.preparing.prepare(
      'UPDATE account_cases SET last = ?, times = times + 1, detail = ? WHERE id = ?',
    ),
  );
  readonly reportThird = once(() =>
    this.preparing.prepare(
      'INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES (?, ?, ?, ?, 1, ?)',
    ),
  );
  readonly cases = once(() =>
    this.preparing.prepare(
      'SELECT * FROM account_cases ORDER BY closed IS NOT NULL, last DESC, id DESC',
    ),
  );
  readonly close = once(() =>
    this.preparing.prepare(
      'UPDATE account_cases SET closed = ? WHERE id = ? AND closed IS NULL',
    ),
  );
  readonly connection = once(() =>
    this.preparing.prepare(
      'SELECT low AS lower, high, asker, asked, agreed, confirmed, refused FROM shared_connections WHERE low = ? AND high = ?',
    ),
  );
  readonly connectionsOf = once(() =>
    this.preparing.prepare(
      'SELECT low AS lower, high, asker, asked, agreed, confirmed, refused FROM shared_connections WHERE (low = ? OR high = ?) AND refused IS NULL ORDER BY asked, low, high',
    ),
  );
  readonly agreedConnections = once(() =>
    this.preparing.prepare(
      'SELECT low AS lower, high, asker, asked, agreed, confirmed, refused FROM shared_connections WHERE agreed IS NOT NULL AND refused IS NULL ORDER BY confirmed IS NOT NULL, agreed, low, high',
    ),
  );
  readonly request = once(() =>
    this.preparing.prepare(
      'INSERT OR IGNORE INTO shared_connections (low, high, asker, asked) VALUES (?, ?, ?, ?)',
    ),
  );
  readonly finish = once(() =>
    this.preparing.prepare(
      'DELETE FROM shared_connections WHERE low = ? AND high = ?',
    ),
  );
  readonly refuse = once(() =>
    this.preparing.prepare(
      'UPDATE shared_connections SET refused = ? WHERE low = ? AND high = ?',
    ),
  );
  readonly openAsks = once(() =>
    this.preparing.prepare(`SELECT COUNT(*) AS open FROM shared_connections
         WHERE asker = ? AND agreed IS NULL AND refused IS NULL`),
  );
  readonly openCases = once(() =>
    this.preparing.prepare(
      'SELECT id, kind, members, first, last, times, detail FROM account_cases WHERE closed IS NULL ORDER BY id',
    ),
  );
  readonly forget = once(() =>
    this.preparing.prepare(
      'SELECT id, first, last, times, detail FROM account_cases WHERE kind = ? AND members = ? AND closed IS NULL AND id <> ?',
    ),
  );
  readonly forgetSecond = once(() =>
    this.preparing.prepare(
      'UPDATE account_cases SET first = ?, last = ?, times = ?, detail = ? WHERE id = ?',
    ),
  );
  readonly forgetThird = once(() =>
    this.preparing.prepare('DELETE FROM account_cases WHERE id = ?'),
  );
  readonly forgetFourth = once(() =>
    this.preparing.prepare(
      'UPDATE account_cases SET members = ?, detail = ?, closed = ? WHERE id = ?',
    ),
  );
  readonly purge = once(() =>
    this.preparing.prepare('DELETE FROM access_marks WHERE minute < ?'),
  );
  readonly purgeSecond = once(() =>
    this.preparing.prepare('DELETE FROM account_contacts WHERE at < ?'),
  );
  readonly purgeThird = once(() =>
    this.preparing.prepare(
      'DELETE FROM account_cases WHERE closed IS NOT NULL AND closed < ?',
    ),
  );
  readonly purgeFourth = once(() =>
    this.preparing.prepare(
      'DELETE FROM shared_connections WHERE refused IS NOT NULL AND refused < ?',
    ),
  );
  readonly caseLines = once(() =>
    this.preparing.prepare(`SELECT id, target, detail FROM audit_events
           WHERE action IN ('accountCase', 'confirmSharedConnection')
             AND (target = ? OR instr(detail, ?) > 0)`),
  );
  readonly setCaseLine = once(() =>
    this.preparing.prepare(
      'UPDATE audit_events SET target = ?, detail = ? WHERE id = ?',
    ),
  );
}

class SqliteAccountWatch implements AccountWatch {
  private readonly database: Db;
  private readonly statements: Statements;

  constructor(database: Db) {
    this.database = database;
    this.statements = new Statements(database);
  }

  mark(player: string, minute: number, mark: Mark): void {
    this.statements
      .mark()
      .run(player, minute, mark.session, mark.address, mark.device);
  }

  marksAt(player: string, minute: number): Mark[] {
    return readRows(this.statements.marksAt().all(player, minute), MARK);
  }

  knows(
    player: string,
    device: string,
    since: number,
    before: number,
  ): boolean {
    return (
      this.statements.knows().get(player, device, since, before) !== undefined
    );
  }

  daysBefore(player: string, before: number): number {
    const record = readOne(
      this.database
        .prepare(
          `SELECT COUNT(DISTINCT minute / ${DAY_MS}) AS days FROM access_marks
         WHERE player = ? AND minute < ?`,
        )
        .get(player, before),
      { days: 'number' },
    );
    return record.days;
  }

  contact(contact: Contact): void {
    this.statements
      .contact()
      .run(contact.sender, contact.receiver, contact.kind, contact.moment);
  }

  sharedContacts(since: number): StoredContact[] {
    return readRows(
      this.statements.sharedContacts().all(since, since, since),
      CONTACT,
    );
  }

  reported(numbers: readonly number[], moment: number): void {
    const mark = this.statements.reported();
    for (const id of numbers) mark.run(moment, id);
  }

  report(
    kind: CaseKind,
    members: readonly string[],
    moment: number,
    detail: object,
  ): boolean {
    const label = [...members].sort().join(' ');
    const text = JSON.stringify(detail);
    const open = readRow(this.statements.report().get(kind, label), {
      id: 'number',
      detail: 'string',
    });
    if (open) {
      this.statements
        .reportSecond()
        .run(moment, JSON.stringify(joined(open.detail, detail)), open.id);
      return false;
    }
    this.statements.reportThird().run(kind, label, moment, moment, text);
    return true;
  }

  cases(): AccountCase[] {
    const rows = readRows(this.statements.cases().all(), CASE);
    return rows.map((record) => ({
      ...record,
      members: record.members.split(' '),
      detail: parsePlain(record.detail),
    }));
  }

  close(id: number, moment: number): boolean {
    return this.statements.close().run(moment, id).changes > 0;
  }

  connection(first: string, other: string): SharedConnection | undefined {
    return readRow(
      this.statements.connection().get(...pair(first, other)),
      CONNECTION,
    );
  }

  connectionsOf(player: string): SharedConnection[] {
    return readRows(
      this.statements.connectionsOf().all(player, player),
      CONNECTION,
    );
  }

  agreedConnections(): AgreedConnection[] {
    return readRows(this.statements.agreedConnections().all(), AGREED);
  }

  request(asker: string, other: string, moment: number): boolean {
    const [lower, high] = pair(asker, other);
    return (
      this.statements.request().run(lower, high, asker, moment).changes > 0
    );
  }

  stamp(
    first: string,
    other: string,
    field: 'agreed' | 'confirmed',
    moment: number,
  ): void {
    // `field` is one of the two column names (its type).
    this.database
      .prepare(
        `UPDATE shared_connections SET ${field} = ? WHERE low = ? AND high = ?`,
      )
      .run(moment, ...pair(first, other));
  }

  finish(first: string, other: string): boolean {
    return this.statements.finish().run(...pair(first, other)).changes > 0;
  }

  refuse(first: string, other: string, moment: number): void {
    this.statements.refuse().run(moment, ...pair(first, other));
  }

  openAsks(player: string): number {
    const record = readOne(this.statements.openAsks().get(player), {
      open: 'number',
    });
    return record.open;
  }

  /** The open cases, oldest first. */
  private openCases(): CaseRow[] {
    return readRows(this.statements.openCases().all(), CASE_OPEN);
  }

  forget(player: string, moment: number): void {
    for (const record of this.openCases()) {
      const members = record.members.split(' ');
      if (!members.includes(player)) continue;
      const rest = members
        .map((member) => (member === player ? GONE : member))
        .sort();
      const living = rest.filter((member) => member !== GONE).length;
      const detail = withoutSender(record.detail, player);
      const twin = readRow(
        this.statements.forget().get(record.kind, rest.join(' '), record.id),
        TWIN,
      );
      if (twin && living >= 2) {
        // Two cases that became one: the counts and the contacts add up.
        const first = Math.min(twin.first, record.first);
        const last = Math.max(twin.last, record.last);
        const merged = joined(twin.detail, parsePlain(detail));
        this.statements
          .forgetSecond()
          .run(
            first,
            last,
            twin.times + record.times,
            JSON.stringify(merged),
            twin.id,
          );
        this.statements.forgetThird().run(record.id);
        continue;
      }
      // A closed twin is no clash: only open cases are unique.
      this.statements
        .forgetFourth()
        .run(rest.join(' '), detail, living < 2 ? moment : null, record.id);
    }
  }

  purge(before: number): void {
    this.statements.purge().run(before);
    this.statements.purgeSecond().run(before);
    this.statements.purgeThird().run(before);
    this.statements.purgeFourth().run(before);
  }

  caseLines(id: string): CaseLine[] {
    return readRows(
      this.statements
        .caseLines()
        // The id as the JSON of the detail writes it, quotes included: one
        // id is never a part of a longer one, and `_` is no wildcard here.
        .all(id, JSON.stringify(id)),
      { id: 'number', target: 'string?', detail: 'string' },
    );
  }

  setCaseLine(line: number, target: string | null, detail: string): void {
    this.statements.setCaseLine().run(target, detail, line);
  }
}

/** The account watch (#540). */
export const repository = {
  key: 'accountWatch',
  make: (database: Db): AccountWatch => new SqliteAccountWatch(database),
} as const satisfies RepositoryModule;

/** What the deletion of an account does to the tables of the account watch (#540, #578). */
export const accountDeletion = [
  {
    table: 'access_marks',
    handling: 'cascade',
    reason: 'the marks of the sessions of the account',
  },
  {
    table: 'account_contacts',
    handling: 'cascade',
    reason: 'the contacts of the account, as sender and as receiver',
  },
  {
    table: 'shared_connections',
    handling: 'cascade',
    reason:
      'the shared connections of the account; the asker is one of the two',
  },
  {
    table: 'account_cases',
    handling: 'keepUntilPurge',
    reason:
      'open cases are anonymised at once (forgetAccount: the id becomes deleted in members and contacts); a closed case keeps the id until its purge 30 days after closing (owner, 2026-12-02: open cases only)',
  },
] satisfies readonly AccountDeletion[];

/** The account watch holds across rounds; its rows go by their age (#540). */
export const roundReset = [
  {
    keeps: [
      'access_marks',
      'account_contacts',
      'account_cases',
      'shared_connections',
    ],
  },
] satisfies readonly RoundReset[];
