// The rows of the account watch (#540): the marks of the actions, the
// contacts between players, the cases for the admin and the shared
// connections. Addresses, sessions and devices are keyed hashes only
// (src/server/game/account-device.ts); see migration 20261201T0300.
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import type { RoundReset } from '../round-reset.ts';

/** The hashes of one action of a player in one minute. */
export interface Mark {
  session: string;
  address: string;
  device: string;
  version: string;
}

/** A fleet of one player that reached the planet of another. */
export interface Contact {
  sender: string;
  receiver: string;
  kind: string;
  at: number;
}

/** The kinds of a case. */
export type CaseKind = 'sharing' | 'multiple';

/** A case for the admin. */
export interface AccountCase {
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

/** Two players who share a connection; `low` sorts before `high`. */
export interface SharedConnection {
  low: string;
  high: string;
  asker: string;
  asked: number;
  agreed: number | null;
  confirmed: number | null;
}

export interface AccountWatch {
  /** Keeps the mark of an action; the same mark in the same minute once. */
  mark(player: string, minute: number, mark: Mark): void;
  /** The marks of a player in one minute. */
  marksAt(player: string, minute: number): Mark[];
  /** Whether the player used the device in a minute before <before>. */
  knows(player: string, device: string, before: number): boolean;
  /** Keeps a contact between two players. */
  contact(contact: Contact): void;
  /** The contacts since <since> between two players who used one address since then. */
  sharedContacts(since: number): Contact[];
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
  agreedConnections(): SharedConnection[];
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
  /** Deletes the marks and contacts before <before>, and the cases closed before it. */
  purge(before: number): void;
  /** Deletes the marks from <since> on: they were taken behind a proxy that hid the addresses. */
  forget(since: number): void;
}

/** The two players of a pair in their stored order. */
const pair = (one: string, other: string): [string, string] =>
  one < other ? [one, other] : [other, one];

interface CaseRow {
  id: number;
  kind: CaseKind;
  members: string;
  first: number;
  last: number;
  times: number;
  detail: string;
  closed: number | null;
}

class SqliteAccountWatch implements AccountWatch {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  mark(player: string, minute: number, mark: Mark): void {
    this.db
      .prepare('INSERT OR IGNORE INTO access_marks VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        player,
        minute,
        mark.session,
        mark.address,
        mark.device,
        mark.version,
      );
  }

  marksAt(player: string, minute: number): Mark[] {
    return this.db
      .prepare(
        `SELECT session, address, device, version FROM access_marks
         WHERE player = ? AND minute = ? ORDER BY session, address, device, version`,
      )
      .all(player, minute) as Mark[];
  }

  knows(player: string, device: string, before: number): boolean {
    return (
      this.db
        .prepare(
          'SELECT 1 FROM access_marks WHERE player = ? AND device = ? AND minute < ? LIMIT 1',
        )
        .get(player, device, before) !== undefined
    );
  }

  contact(contact: Contact): void {
    this.db
      .prepare('INSERT INTO account_contacts VALUES (?, ?, ?, ?)')
      .run(contact.sender, contact.receiver, contact.kind, contact.at);
  }

  sharedContacts(since: number): Contact[] {
    return this.db
      .prepare(
        `SELECT sender, receiver, kind, at FROM account_contacts AS contact
         WHERE at >= ? AND EXISTS (
           SELECT 1 FROM access_marks AS one
           JOIN access_marks AS other ON other.address = one.address
           WHERE one.player = contact.sender AND other.player = contact.receiver
             AND one.minute >= ? AND other.minute >= ?)
         ORDER BY at, sender, receiver, kind`,
      )
      .all(since, since, since) as Contact[];
  }

  report(
    kind: CaseKind,
    members: readonly string[],
    at: number,
    detail: object,
  ): boolean {
    const key = [...members].sort().join(' ');
    const text = JSON.stringify(detail);
    const counted = this.db
      .prepare(
        `UPDATE account_cases SET last = ?, times = times + 1, detail = ?
         WHERE kind = ? AND members = ? AND closed IS NULL`,
      )
      .run(at, text, kind, key);
    if (counted.changes) return false;
    this.db
      .prepare(
        'INSERT INTO account_cases (kind, members, first, last, times, detail) VALUES (?, ?, ?, ?, 1, ?)',
      )
      .run(kind, key, at, at, text);
    return true;
  }

  cases(): AccountCase[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM account_cases ORDER BY closed IS NOT NULL, last DESC, id DESC',
      )
      .all() as CaseRow[];
    return rows.map((row) => ({
      ...row,
      members: row.members.split(' '),
      detail: JSON.parse(row.detail) as Record<string, unknown>,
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
    return this.db
      .prepare('SELECT * FROM shared_connections WHERE low = ? AND high = ?')
      .get(...pair(one, other)) as SharedConnection | undefined;
  }

  connectionsOf(player: string): SharedConnection[] {
    return this.db
      .prepare(
        'SELECT * FROM shared_connections WHERE low = ? OR high = ? ORDER BY asked, low, high',
      )
      .all(player, player) as SharedConnection[];
  }

  agreedConnections(): SharedConnection[] {
    return this.db
      .prepare(
        'SELECT * FROM shared_connections WHERE agreed IS NOT NULL ORDER BY confirmed IS NOT NULL, agreed, low, high',
      )
      .all() as SharedConnection[];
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
    const column = field === 'agreed' ? 'agreed' : 'confirmed';
    this.db
      .prepare(
        `UPDATE shared_connections SET ${column} = ? WHERE low = ? AND high = ?`,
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

  forget(since: number): void {
    this.db.prepare('DELETE FROM access_marks WHERE minute >= ?').run(since);
  }

  purge(before: number): void {
    this.db.prepare('DELETE FROM access_marks WHERE minute < ?').run(before);
    this.db.prepare('DELETE FROM account_contacts WHERE at < ?').run(before);
    this.db
      .prepare(
        'DELETE FROM account_cases WHERE closed IS NOT NULL AND closed < ?',
      )
      .run(before);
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
