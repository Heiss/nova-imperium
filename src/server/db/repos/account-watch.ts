// The rows of the account watch (#540): the marks of the actions, the
// contacts between players, the cases for the admin and the shared
// connections. Addresses, sessions and devices are keyed hashes only
// (src/server/game/account-device.ts); see migration 20261201T0300.
import type { Db } from '../database.ts';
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
  at: number;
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
  low: string;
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
  ask(asker: string, other: string, at: number): boolean;
  /** Sets a time of a shared connection: `agreed` or `confirmed`. */
  stamp(
    one: string,
    other: string,
    field: 'agreed' | 'confirmed',
    at: number,
  ): void;
  /** Ends a shared connection; false when there is none. */
  end(one: string, other: string): boolean;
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
  /** The audit lines of cases (`accountCase`) that name the account, as target or in the detail. */
  caseLines(id: string): CaseLine[];
  /** Rewrites the target and the detail of one such audit line. */
  setCaseLine(line: number, target: string | null, detail: string): void;
}

/** An audit line of a case. */
export interface CaseLine {
  id: number;
  target: string | null;
  detail: string;
}

/** A day in milliseconds, for the days of the marks. */
const DAY_MS = 86_400_000;

/** The two players of a pair in their stored order. */
const pair = (one: string, other: string): [string, string] =>
  one < other ? [one, other] : [other, one];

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
  at: 'number',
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
  low: 'string',
  high: 'string',
  asker: 'string',
  asked: 'number',
  agreed: 'number?',
  confirmed: 'number?',
  refused: 'number?',
} as const;

const AGREED = { ...CONNECTION, agreed: 'number' } as const;

type CaseRow = Typed<typeof CASE_OPEN>;

/**
 * The detail of an open case after another report: a list (the contacts) is
 * continued with the new entries, any other value is the latest one (review
 * of #574: the earlier contacts must not vanish).
 */
function joined(saved: string, added: object): Record<string, unknown> {
  const before = parsePlain(saved);
  const out: Record<string, unknown> = { ...before };
  for (const [name, value] of Object.entries(added)) {
    const old = before[name];
    out[name] =
      Array.isArray(old) && Array.isArray(value) ? [...old, ...value] : value;
  }
  return out;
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

class SqliteAccountWatch implements AccountWatch {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  mark(player: string, minute: number, mark: Mark): void {
    this.db
      .prepare('INSERT OR IGNORE INTO access_marks VALUES (?, ?, ?, ?, ?)')
      .run(player, minute, mark.session, mark.address, mark.device);
  }

  marksAt(player: string, minute: number): Mark[] {
    return readRows(
      this.db
        .prepare(
          `SELECT session, address, device FROM access_marks
         WHERE player = ? AND minute = ? ORDER BY session, address, device`,
        )
        .all(player, minute),
      MARK,
    );
  }

  knows(
    player: string,
    device: string,
    since: number,
    before: number,
  ): boolean {
    return (
      this.db
        .prepare(
          'SELECT 1 FROM access_marks WHERE player = ? AND device = ? AND minute >= ? AND minute < ? LIMIT 1',
        )
        .get(player, device, since, before) !== undefined
    );
  }

  daysBefore(player: string, before: number): number {
    const row = readOne(
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT minute / ${DAY_MS}) AS days FROM access_marks
         WHERE player = ? AND minute < ?`,
        )
        .get(player, before),
      { days: 'number' },
    );
    return row.days;
  }

  contact(contact: Contact): void {
    this.db
      .prepare(
        'INSERT INTO account_contacts (sender, receiver, kind, at) VALUES (?, ?, ?, ?)',
      )
      .run(contact.sender, contact.receiver, contact.kind, contact.at);
  }

  sharedContacts(since: number): StoredContact[] {
    return readRows(
      this.db
        .prepare(
          `SELECT rowid AS id, sender, receiver, kind, at FROM account_contacts AS contact
         WHERE reported IS NULL AND at >= ? AND EXISTS (
           SELECT 1 FROM access_marks AS one
           JOIN access_marks AS other ON other.address = one.address
           WHERE one.player = contact.sender AND other.player = contact.receiver
             AND one.minute >= ? AND other.minute >= ?)
         ORDER BY at, sender, receiver, kind`,
        )
        .all(since, since, since),
      CONTACT,
    );
  }

  reported(ids: readonly number[], at: number): void {
    const mark = this.db.prepare(
      'UPDATE account_contacts SET reported = ? WHERE rowid = ?',
    );
    for (const id of ids) mark.run(at, id);
  }

  report(
    kind: CaseKind,
    members: readonly string[],
    at: number,
    detail: object,
  ): boolean {
    const key = [...members].sort().join(' ');
    const text = JSON.stringify(detail);
    const open = readRow(
      this.db
        .prepare(
          'SELECT id, detail FROM account_cases WHERE kind = ? AND members = ? AND closed IS NULL',
        )
        .get(kind, key),
      { id: 'number', detail: 'string' },
    );
    if (open) {
      this.db
        .prepare(
          'UPDATE account_cases SET last = ?, times = times + 1, detail = ? WHERE id = ?',
        )
        .run(at, JSON.stringify(joined(open.detail, detail)), open.id);
      return false;
    }
    this.db
      .prepare(
        'INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES (?, ?, ?, ?, 1, ?)',
      )
      .run(kind, key, at, at, text);
    return true;
  }

  cases(): AccountCase[] {
    const rows = readRows(
      this.db
        .prepare(
          'SELECT * FROM account_cases ORDER BY closed IS NOT NULL, last DESC, id DESC',
        )
        .all(),
      CASE,
    );
    return rows.map((row) => ({
      ...row,
      members: row.members.split(' '),
      detail: parsePlain(row.detail),
    }));
  }

  close(id: number, at: number): boolean {
    return (
      this.db
        .prepare(
          'UPDATE account_cases SET closed = ? WHERE id = ? AND closed IS NULL',
        )
        .run(at, id).changes > 0
    );
  }

  connection(one: string, other: string): SharedConnection | undefined {
    return readRow(
      this.db
        .prepare('SELECT * FROM shared_connections WHERE low = ? AND high = ?')
        .get(...pair(one, other)),
      CONNECTION,
    );
  }

  connectionsOf(player: string): SharedConnection[] {
    return readRows(
      this.db
        .prepare(
          'SELECT * FROM shared_connections WHERE (low = ? OR high = ?) AND refused IS NULL ORDER BY asked, low, high',
        )
        .all(player, player),
      CONNECTION,
    );
  }

  agreedConnections(): AgreedConnection[] {
    return readRows(
      this.db
        .prepare(
          'SELECT * FROM shared_connections WHERE agreed IS NOT NULL AND refused IS NULL ORDER BY confirmed IS NOT NULL, agreed, low, high',
        )
        .all(),
      AGREED,
    );
  }

  ask(asker: string, other: string, at: number): boolean {
    const [low, high] = pair(asker, other);
    return (
      this.db
        .prepare(
          'INSERT OR IGNORE INTO shared_connections (low, high, asker, asked) VALUES (?, ?, ?, ?)',
        )
        .run(low, high, asker, at).changes > 0
    );
  }

  stamp(
    one: string,
    other: string,
    field: 'agreed' | 'confirmed',
    at: number,
  ): void {
    // `field` is one of the two column names (its type).
    this.db
      .prepare(
        `UPDATE shared_connections SET ${field} = ? WHERE low = ? AND high = ?`,
      )
      .run(at, ...pair(one, other));
  }

  end(one: string, other: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM shared_connections WHERE low = ? AND high = ?')
        .run(...pair(one, other)).changes > 0
    );
  }

  refuse(one: string, other: string, at: number): void {
    this.db
      .prepare(
        'UPDATE shared_connections SET refused = ? WHERE low = ? AND high = ?',
      )
      .run(at, ...pair(one, other));
  }

  openAsks(player: string): number {
    const row = readOne(
      this.db
        .prepare(
          `SELECT COUNT(*) AS open FROM shared_connections
         WHERE asker = ? AND agreed IS NULL AND refused IS NULL`,
        )
        .get(player),
      { open: 'number' },
    );
    return row.open;
  }

  forget(player: string, at: number): void {
    const open: CaseRow[] = readRows(
      this.db
        .prepare(
          'SELECT id, kind, members, first, last, times, detail FROM account_cases WHERE closed IS NULL ORDER BY id',
        )
        .all(),
      CASE_OPEN,
    );
    for (const row of open) {
      const members = row.members.split(' ');
      if (!members.includes(player)) continue;
      const rest = members.map((m) => (m === player ? GONE : m)).sort();
      const living = rest.filter((m) => m !== GONE).length;
      const detail = withoutSender(row.detail, player);
      const twin = readRow(
        this.db
          .prepare(
            'SELECT id, first, last, times, detail FROM account_cases WHERE kind = ? AND members = ? AND closed IS NULL AND id <> ?',
          )
          .get(row.kind, rest.join(' '), row.id),
        TWIN,
      );
      if (twin && living >= 2) {
        // Two cases that became one: the counts and the contacts add up.
        const first = Math.min(twin.first, row.first);
        const last = Math.max(twin.last, row.last);
        const merged = joined(twin.detail, parsePlain(detail));
        this.db
          .prepare(
            'UPDATE account_cases SET first = ?, last = ?, times = ?, detail = ? WHERE id = ?',
          )
          .run(
            first,
            last,
            twin.times + row.times,
            JSON.stringify(merged),
            twin.id,
          );
        this.db.prepare('DELETE FROM account_cases WHERE id = ?').run(row.id);
        continue;
      }
      // A closed twin is no clash: only open cases are unique.
      this.db
        .prepare(
          'UPDATE account_cases SET members = ?, detail = ?, closed = ? WHERE id = ?',
        )
        .run(rest.join(' '), detail, living < 2 ? at : null, row.id);
    }
  }

  purge(before: number): void {
    this.db.prepare('DELETE FROM access_marks WHERE minute < ?').run(before);
    this.db.prepare('DELETE FROM account_contacts WHERE at < ?').run(before);
    this.db
      .prepare(
        'DELETE FROM account_cases WHERE closed IS NOT NULL AND closed < ?',
      )
      .run(before);
    this.db
      .prepare(
        'DELETE FROM shared_connections WHERE refused IS NOT NULL AND refused < ?',
      )
      .run(before);
  }

  caseLines(id: string): CaseLine[] {
    return readRows(
      this.db
        .prepare(
          "SELECT id, target, detail FROM audit_events WHERE action = 'accountCase' AND (target = ? OR detail LIKE ?)",
        )
        .all(id, `%${id}%`),
      { id: 'number', target: 'string?', detail: 'string' },
    );
  }

  setCaseLine(line: number, target: string | null, detail: string): void {
    this.db
      .prepare('UPDATE audit_events SET target = ?, detail = ? WHERE id = ?')
      .run(target, detail, line);
  }
}

/** The account watch (#540). */
export const repository = {
  key: 'accountWatch',
  make: (db: Db): AccountWatch => new SqliteAccountWatch(db),
} as const satisfies RepositoryModule;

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
