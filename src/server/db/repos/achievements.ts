// The progress of the achievements, their claims and the daily reward
// (tables `achievement_progress`, `achievement_claims`, `daily_rewards`).
// The SQL lived in game/achievements.ts; it is here so that the statements are
// kept by the repositories like all others (#480, D7).
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';

/** The streak of a player as stored. */
interface DailyRow {
  streak: number;
  claimed_day: number | null;
  last_day: number;
}

export interface Achievements {
  /** The stored progress of a player by metric. */
  progress(user: string): Record<string, number>;
  /** Stores `value` for a metric unless a higher one is stored. */
  raise(user: string, metric: string, value: number): void;
  /** Counts one more for a metric (1 when new). */
  bump(user: string, metric: string): void;
  /** The ids of the claimed achievements of a player. */
  claimed(user: string): string[];
  /** Claims an achievement; false when it was claimed already. */
  claim(user: string, achievement: string): boolean;
  /** The streak as stored, without counting a day; undefined before the first visit. */
  daily(user: string): DailyRow | undefined;
  /** Counts `day` for the streak (no change for a day that is not later) and returns the streak. */
  recordDay(user: string, day: number): DailyRow;
  /** Marks `day` as claimed; false when it was claimed already or is not the last day. */
  claimDay(user: string, day: number): boolean;
}

class SqliteAchievements implements Achievements {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  progress(user: string): Record<string, number> {
    const rows = this.db
      .prepare(
        'SELECT metric, value FROM achievement_progress WHERE user_id = ?',
      )
      .all(user) as { metric: string; value: number }[];
    return Object.fromEntries(rows.map((r) => [r.metric, r.value]));
  }

  raise(user: string, metric: string, value: number): void {
    this.db
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, ?)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = max(value, excluded.value)`,
      )
      .run(user, metric, value);
  }

  bump(user: string, metric: string): void {
    this.db
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, 1)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = value + 1`,
      )
      .run(user, metric);
  }

  claimed(user: string): string[] {
    const rows = this.db
      .prepare(
        'SELECT achievement_id FROM achievement_claims WHERE user_id = ?',
      )
      .all(user) as { achievement_id: string }[];
    return rows.map((row) => row.achievement_id);
  }

  claim(user: string, achievement: string): boolean {
    return (
      this.db
        .prepare('INSERT OR IGNORE INTO achievement_claims VALUES (?, ?)')
        .run(user, achievement).changes > 0
    );
  }

  daily(user: string): DailyRow | undefined {
    return this.db
      .prepare(
        'SELECT streak, claimed_day, last_day FROM daily_rewards WHERE user_id = ?',
      )
      .get(user) as DailyRow | undefined;
  }

  recordDay(user: string, day: number): DailyRow {
    this.db
      .prepare(
        `INSERT INTO daily_rewards (user_id, last_day, streak) VALUES (?, ?, 1)
         ON CONFLICT(user_id) DO UPDATE SET
           streak = CASE WHEN excluded.last_day = last_day + 1 THEN streak + 1 ELSE 1 END,
           last_day = excluded.last_day
         WHERE excluded.last_day > last_day`,
      )
      .run(user, day);
    return this.daily(user)!;
  }

  claimDay(user: string, day: number): boolean {
    return (
      this.db
        .prepare(
          `UPDATE daily_rewards SET claimed_day = ?
           WHERE user_id = ? AND last_day = ? AND (claimed_day IS NULL OR claimed_day < ?)`,
        )
        .run(day, user, day, day).changes > 0
    );
  }
}

/** Progress, claims and the daily reward of the players (#480, D7). */
export const repository = {
  key: 'achievements',
  make: (db: Db): Achievements => new SqliteAchievements(db),
} as const satisfies RepositoryModule;
