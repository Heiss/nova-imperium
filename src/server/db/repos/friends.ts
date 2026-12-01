// The buddy list (#227): the table `friendships` of migration
// 20261118T2230-friendships, one row per pair, an open request or a
// friendship. The rules are those of src/core/friends.ts; the table refuses
// a second row for a pair in either direction.
import type { FriendLink } from '../../../core/friends.ts';
import type { Db } from '../database.ts';
import type { FriendshipsRow } from '../schema.gen.ts';
import type { RepositoryModule } from './contract.ts';
import { allRows } from './rows.ts';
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

const linkOf = (r: FriendshipsRow): FriendLink => ({
  from: r.requester,
  to: r.addressee,
  status: r.status as FriendLink['status'],
});

class SqliteFriends implements Friends {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  links(uid: string): FriendLink[] {
    const rows = allRows<FriendshipsRow>(
      this.db.prepare(
        `SELECT * FROM friendships WHERE requester = ? OR addressee = ?
         ORDER BY requester, addressee`,
      ),
      uid,
      uid,
    );
    return rows.map(linkOf);
  }

  request(from: string, to: string): void {
    this.db
      .prepare(
        "INSERT INTO friendships (requester, addressee, status) VALUES (?, ?, 'pending')",
      )
      .run(from, to);
  }

  accept(from: string, to: string): void {
    this.db
      .prepare(
        "UPDATE friendships SET status = 'friend' WHERE requester = ? AND addressee = ?",
      )
      .run(from, to);
  }

  remove(a: string, b: string): void {
    this.db
      .prepare(
        `DELETE FROM friendships
         WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)`,
      )
      .run(a, b, b, a);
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
