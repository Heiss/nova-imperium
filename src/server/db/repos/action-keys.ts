// The stored outcomes of the action keys (#450, #551): one row per player,
// route and key, the outcome of the first run as JSON and when it ended.
// src/server/http/action-keys.ts keeps them in memory as a cache in front of
// this table and reads it after a restart.
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RoundReset } from '../round-reset.ts';
import type { RepositoryModule } from './contract.ts';

export interface ActionKeyRows {
  /** The outcome of the key, kept since `since` or later, or null. */
  get(player: string, route: string, key: string, since: number): string | null;
  /**
   * Stores the outcome of a key; a later outcome of the same key replaces it.
   * The player keeps at most `max` rows, the newest (review of #557).
   */
  put(
    player: string,
    route: string,
    key: string,
    outcome: string,
    at: number,
    max: number,
  ): void;
  /** Drops the keys that ended before `before`; how many went. */
  purge(before: number): number;
}

class SqliteActionKeys implements ActionKeyRows {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  get(player: string, route: string, key: string, since: number) {
    const row = this.db
      .prepare(
        'SELECT outcome FROM action_keys WHERE player = ? AND route = ? AND key = ? AND at >= ?',
      )
      .get(player, route, key, since) as { outcome: string } | undefined;
    return row?.outcome ?? null;
  }

  put(
    player: string,
    route: string,
    key: string,
    outcome: string,
    at: number,
    max: number,
  ) {
    this.db
      .prepare(
        `INSERT INTO action_keys (player, route, key, outcome, at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (player, route, key) DO UPDATE SET outcome = excluded.outcome, at = excluded.at`,
      )
      .run(player, route, key, outcome, at);
    this.db
      .prepare(
        `DELETE FROM action_keys WHERE player = ? AND rowid NOT IN (
           SELECT rowid FROM action_keys WHERE player = ?
           ORDER BY at DESC, rowid DESC LIMIT CAST(? AS INTEGER))`,
      )
      .run(player, player, max);
  }

  purge(before: number): number {
    return this.db.prepare('DELETE FROM action_keys WHERE at < ?').run(before)
      .changes;
  }
}

/** The stored outcomes of the action keys (#551). */
export const repository = {
  key: 'actionKeys',
  make: (db: Db): ActionKeyRows => new SqliteActionKeys(db),
} as const satisfies RepositoryModule;

/**
 * The keys live through a new round (#551 [V]): a repeat of the action that
 * started it gets its outcome and does not start a second one. They go after
 * their 10 minutes anyway.
 */
export const roundReset = [
  { keeps: ['action_keys'] },
] satisfies readonly RoundReset[];

/**
 * What the deletion of an account does to the tables of this module (#578):
 * its own keys go by cascade; a stored outcome of another player that names
 * it goes with the key after its 10 minutes [V].
 */
export const accountDeletion = [
  {
    table: 'action_keys',
    handling: 'cascade',
    reason:
      'the stored outcomes of the keys of the account; those of others age out after ten minutes',
  },
] satisfies readonly AccountDeletion[];
