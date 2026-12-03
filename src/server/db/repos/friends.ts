// The buddy list (#227): the table `friendships` of migration
// 20261118T2230-friendships, one row per pair, an open request or a
// friendship. The rules are those of src/core/friends.ts; the table refuses
// a second row for a pair in either direction.
import type { AccountDeletion } from '../account-deletion.ts';
import type { FriendLink } from '../../../core/friends.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { once, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface Friends {
  /** Every request and friendship of `uid`, in either direction. */
  links(uid: string): FriendLink[];
  /** Stores the open request of `from` to `to`. */
  request(from: string, to: string): void;
  /** Turns the open request of `from` to `to` into a friendship. */
  accept(from: string, to: string): void;
  /** Deletes the row of the pair, whoever asked. */
  remove(a: string, b: string): void;
}

const linkOf = (r: Row): FriendLink => ({
  from: r.requester as string,
  to: r.addressee as string,
  status: r.status as FriendLink['status'],
});

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly links = once(() =>
    this.preparing
      .prepare(`SELECT * FROM friendships WHERE requester = ? OR addressee = ?
         ORDER BY requester, addressee`),
  );
  readonly request = once(() =>
    this.preparing.prepare(
      "INSERT INTO friendships (requester, addressee, status) VALUES (?, ?, 'pending')",
    ),
  );
  readonly accept = once(() =>
    this.preparing.prepare(
      "UPDATE friendships SET status = 'friend' WHERE requester = ? AND addressee = ?",
    ),
  );
  readonly remove = once(() =>
    this.preparing.prepare(`DELETE FROM friendships
         WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)`),
  );
}

class SqliteFriends implements Friends {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  links(uid: string): FriendLink[] {
    const rows = this.statements.links().all(uid, uid) as Row[];
    return rows.map(linkOf);
  }

  request(from: string, to: string): void {
    this.statements.request().run(from, to);
  }

  accept(from: string, to: string): void {
    this.statements.accept().run(from, to);
  }

  remove(a: string, b: string): void {
    this.statements.remove().run(a, b, b, a);
  }
}

/** The buddy list (#227). */
export const repository = {
  key: 'friends',
  make: (db: Db): Friends => new SqliteFriends(db),
} as const satisfies RepositoryModule;

/** The buddy list stays (#227). */
export const roundReset = [
  { keeps: ['friendships'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'friendships',
    handling: 'cascade',
    reason: 'the friendships of the account, both sides',
  },
] satisfies readonly AccountDeletion[];
