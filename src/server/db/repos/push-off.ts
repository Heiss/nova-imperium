// The push kinds a player switched off (#192): the table `push_off`. The SQL
// lived in push-options.ts; it is here so that the statements are kept like
// all others (#480, D7).
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';

export interface PushOff {
  /** The topics the player switched off, as stored. */
  topics(user: string): string[];
  /** Replaces what the player switched off by `topics`. */
  replace(user: string, topics: Iterable<string>): void;
}

class SqlitePushOff implements PushOff {
  private readonly database: Db;
  constructor(database: Db) {
    this.database = database;
  }

  topics(user: string): string[] {
    const rows = this.database
      .prepare<[string], { topic: string }>(
        'SELECT topic FROM push_off WHERE user_id = ?',
      )
      .all(user);
    return rows.map((entry) => entry.topic);
  }

  replace(user: string, topics: Iterable<string>): void {
    this.database.prepare('DELETE FROM push_off WHERE user_id = ?').run(user);
    const insert = this.database.prepare(
      'INSERT INTO push_off (user_id, topic) VALUES (?, ?)',
    );
    for (const topic of topics) insert.run(user, topic);
  }
}

/** The push kinds switched off per account (#480, D7). */
export const repository = {
  key: 'pushOff',
  make: (database: Db): PushOff => new SqlitePushOff(database),
} as const satisfies RepositoryModule;
