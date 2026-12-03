// The fixed medians of the daily reward (#479): the table `daily_reward_days`
// of migration 20261201T0700-daily-reward-days, one row per day of the
// reward. The first fix of a day wins; a later one changes nothing, so the
// clock and a reader at the same time keep one value.
import type { Cost } from '../../../core/types.ts';
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RoundReset } from '../round-reset.ts';
import type { RepositoryModule } from './contract.ts';
import { once } from './rows.ts';

/** The median of one day of the reward, as it was fixed. */
export interface RewardDay {
  day: number;
  /** The median hourly production of Adamant, Psikristall and Promethium. */
  median: Cost;
  /** When it was fixed. */
  at: number;
  /** The players that counted and those left out. */
  counted: number;
  leftOut: number;
  /** The share of the setting, in %. */
  weakest: number;
}

export interface RewardDays {
  /** The fixed median of `day`, or none yet. */
  get(day: number): RewardDay | null;
  /** Fixes the median of its day unless one is fixed; returns the one that holds. */
  fix(found: RewardDay): RewardDay;
}

interface Row {
  day: number;
  m: number;
  c: number;
  d: number;
  at: number;
  counted: number;
  left_out: number;
  weakest: number;
}

const fromRow = (row: Row): RewardDay => ({
  day: row.day,
  median: [row.m, row.c, row.d],
  at: row.at,
  counted: row.counted,
  leftOut: row.left_out,
  weakest: row.weakest,
});

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly getStatement = once(() =>
    this.preparing.prepare('SELECT * FROM daily_reward_days WHERE day = ?'),
  );
  readonly fixStatement = once(() =>
    this.preparing.prepare(`INSERT OR IGNORE INTO daily_reward_days
           (day, m, c, d, at, counted, left_out, weakest)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  );
}

class SqliteRewardDays implements RewardDays {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  get(day: number): RewardDay | null {
    const row = this.statements.getStatement().get(day) as Row | undefined;
    return row ? fromRow(row) : null;
  }

  fix(found: RewardDay): RewardDay {
    const [m, c, d] = found.median;
    this.statements
      .fixStatement()
      .run(
        found.day,
        m,
        c,
        d,
        found.at,
        found.counted,
        found.leftOut,
        found.weakest,
      );
    return this.get(found.day)!;
  }
}

/** The fixed medians of the daily reward on `Ctx` (#479). */
export const repository = {
  key: 'rewardDays',
  make: (db: Db): RewardDays => new SqliteRewardDays(db),
} as const satisfies RepositoryModule;

/** The fixed medians hold no player, so they stay with the account gone (#578). */
export const accountDeletion = [
  {
    table: 'daily_reward_days',
    handling: 'keepAnonymised',
    reason: 'the daily medians of all players hold no player',
  },
] satisfies readonly AccountDeletion[];

/** A new round starts without a fixed median (#479). */
export const roundReset = [
  { order: 111, clears: ['daily_reward_days'] },
] satisfies readonly RoundReset[];
