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
  /** The streak as stored, without counting a date; undefined before the first visit. */
  daily(user: string): DailyRow | undefined;
  /** Counts `date` for the streak (no change for a date that is not later) and returns the streak. */
  recordDay(user: string, date: number): DailyRow;
  /** Marks `date` as claimed; false when it was claimed already or is not the last date. */
  claimDay(user: string, date: number): boolean;
}

class SqliteAchievements implements Achievements {
  private readonly database: Db;
  constructor(database: Db) {
    this.database = database;
  }

  progress(user: string): Record<string, number> {
    const rows = this.database
      .prepare<[string], { metric: string; value: number }>(
        'SELECT metric, value FROM achievement_progress WHERE user_id = ?',
      )
      .all(user);
    return Object.fromEntries(rows.map((entry) => [entry.metric, entry.value]));
  }

  raise(user: string, metric: string, value: number): void {
    this.database
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, ?)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = max(value, excluded.value)`,
      )
      .run(user, metric, value);
  }

  bump(user: string, metric: string): void {
    this.database
      .prepare(
        `INSERT INTO achievement_progress VALUES (?, ?, 1)
         ON CONFLICT(user_id, metric) DO UPDATE SET value = value + 1`,
      )
      .run(user, metric);
  }

  claimed(user: string): string[] {
    const rows = this.database
      .prepare<[string], { achievement_id: string }>(
        'SELECT achievement_id FROM achievement_claims WHERE user_id = ?',
      )
      .all(user);
    return rows.map((found) => found.achievement_id);
  }

  claim(user: string, achievement: string): boolean {
    return (
      this.database
        .prepare('INSERT OR IGNORE INTO achievement_claims VALUES (?, ?)')
        .run(user, achievement).changes > 0
    );
  }

  daily(user: string): DailyRow | undefined {
    return this.database
      .prepare<[string], DailyRow>(
        'SELECT streak, claimed_day, last_day FROM daily_rewards WHERE user_id = ?',
      )
      .get(user);
  }

  recordDay(user: string, date: number): DailyRow {
    this.database
      .prepare(
        `INSERT INTO daily_rewards (user_id, last_day, streak) VALUES (?, ?, 1)
         ON CONFLICT(user_id) DO UPDATE SET
           streak = CASE WHEN excluded.last_day = last_day + 1 THEN streak + 1 ELSE 1 END,
           last_day = excluded.last_day
         WHERE excluded.last_day > last_day`,
      )
      .run(user, date);
    const stored = this.daily(user);
    if (!stored) throw new Error('the streak was written just now');
    return stored;
  }

  claimDay(user: string, date: number): boolean {
    return (
      this.database
        .prepare(
          `UPDATE daily_rewards SET claimed_day = ?
           WHERE user_id = ? AND last_day = ? AND (claimed_day IS NULL OR claimed_day < ?)`,
        )
        .run(date, user, date, date).changes > 0
    );
  }
}

/** Progress, claims and the daily reward of the players (#480, D7). */
export const repository = {
  key: 'achievements',
  make: (database: Db): Achievements => new SqliteAchievements(database),
} as const satisfies RepositoryModule;
