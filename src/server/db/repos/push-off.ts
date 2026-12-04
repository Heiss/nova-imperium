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
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  topics(user: string): string[] {
    const rows = this.db
      .prepare('SELECT topic FROM push_off WHERE user_id = ?')
      .all(user) as { topic: string }[];
    return rows.map((r) => r.topic);
  }

  replace(user: string, topics: Iterable<string>): void {
    this.db.prepare('DELETE FROM push_off WHERE user_id = ?').run(user);
    const add = this.db.prepare(
      'INSERT INTO push_off (user_id, topic) VALUES (?, ?)',
    );
    for (const topic of topics) add.run(user, topic);
  }
}

/** The push kinds switched off per account (#480, D7). */
export const repository = {
  key: 'pushOff',
  make: (db: Db): PushOff => new SqlitePushOff(db),
} as const satisfies RepositoryModule;
