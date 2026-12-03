// The progress of the achievements, their claims and the streak of the daily
// reward (#214, #220, #579): the tables `achievement_progress`,
// `achievement_claims` and `daily_rewards`. The rules (what counts, when a day
// counts, what is shown) stay in `game/achievements.ts`; this is the SQL, so it
// is kept as the other statements of the repositories (#480, D7).
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';

/** The streak of a player as it is stored. */
export interface StoredDay {
  streak: number;
  claimed_day: number | null;
  last_day: number;
}

export interface Achievements {
  /** The progress of a player by metric. */
  progress(playerId: string): Record<string, number>;
  /** Raises a metric to `value`; a lower value changes nothing. */
  raise(playerId: string, metric: string, value: number): void;
  /** Counts one more of an action (`fleet:send`, `yard:order`). */
  count(playerId: string, metric: string): void;
  /** The ids of the achievements the player has claimed. */
  claimed(playerId: string): string[];
  /** Claims an achievement; false when it was claimed already. */
  claim(playerId: string, achievementId: string): boolean;
  /** The streak as it stands, without counting a day; none before the first one. */
  stored(playerId: string): StoredDay | undefined;
  /**
   * Counts `today` for the streak: the next day goes on, a gap starts at 1, a
   * day that is not later changes nothing.
   */
  countDay(playerId: string, today: number): void;
  /** Marks the reward of `today` as claimed; false when it was claimed already. */
  claimDay(playerId: string, today: number): boolean;
}

class SqliteAchievements implements Achievements {
  private readonly database: Db;
  constructor(database: Db) {
    this.database = database;
  }

  progress(playerId: string): Record<string, number> {
    const rows = this.database
      .prepare<[string], { metric: string; value: number }>(
        'SELECT metric, value FROM achievement_progress WHERE user_id = ?',
      )
      .all(playerId);
    return Object.fromEntries(rows.map((entry) => [entry.metric, entry.value]));
  }

  raise(playerId: string, metric: string, value: number): void {
    this.database
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, ?)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = max(value, excluded.value)`,
      )
      .run(playerId, metric, value);
  }

  count(playerId: string, metric: string): void {
    this.database
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, 1)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = value + 1`,
      )
      .run(playerId, metric);
  }

  claimed(playerId: string): string[] {
    const rows = this.database
      .prepare<[string], { achievement_id: string }>(
        'SELECT achievement_id FROM achievement_claims WHERE user_id = ?',
      )
      .all(playerId);
    return rows.map((entry) => entry.achievement_id);
  }

  claim(playerId: string, achievementId: string): boolean {
    return (
      this.database
        .prepare('INSERT OR IGNORE INTO achievement_claims VALUES (?, ?)')
        .run(playerId, achievementId).changes > 0
    );
  }

  stored(playerId: string): StoredDay | undefined {
    return this.database
      .prepare<[string], StoredDay>(
        'SELECT streak, claimed_day, last_day FROM daily_rewards WHERE user_id = ?',
      )
      .get(playerId);
  }

  countDay(playerId: string, today: number): void {
    this.database
      .prepare(
        `INSERT INTO daily_rewards (user_id, last_day, streak) VALUES (?, ?, 1)
         ON CONFLICT(user_id) DO UPDATE SET
           streak = CASE WHEN excluded.last_day = last_day + 1 THEN streak + 1 ELSE 1 END,
           last_day = excluded.last_day
         WHERE excluded.last_day > last_day`,
      )
      .run(playerId, today);
  }

  claimDay(playerId: string, today: number): boolean {
    return (
      this.database
        .prepare(
          `UPDATE daily_rewards SET claimed_day = ?
           WHERE user_id = ? AND last_day = ? AND (claimed_day IS NULL OR claimed_day < ?)`,
        )
        .run(today, playerId, today, today).changes > 0
    );
  }
}

/** The achievements on `Ctx`. */
export const repository = {
  key: 'achievements',
  make: (database: Db): Achievements => new SqliteAchievements(database),
} as const satisfies RepositoryModule;
