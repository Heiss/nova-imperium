// The newest highscore pass (#491): the table `score_pass` of migration
// 20261128T1300-score-pass, one row at most. The pass of the clock and of a
// reader is written here with each new pass (src/server/game/scores.ts), so
// a restart reads it instead of making a new one outside the schedule.
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RoundReset } from '../round-reset.ts';
import type { RepositoryModule } from './contract.ts';
import { once } from './rows.ts';

/** A stored pass: the round it was made for, when, and its scores as stored. */
interface StoredPass<P> {
  round: string;
  at: number;
  pass: P;
}

export interface ScorePasses {
  /**
   * The stored pass, or none; a row that cannot be read (broken JSON) is
   * none too, so a new pass replaces it (PR #492).
   */
  get<P>(): StoredPass<P> | null;
  /** The round and the time of the stored pass, without reading the pass. */
  stamp(): { round: string; at: number } | null;
  /** Replaces the stored pass. */
  save<P>(stored: StoredPass<P>): void;
}

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly getStatement = once(() =>
    this.preparing.prepare(
      'SELECT round, at, pass FROM score_pass WHERE id = 1',
    ),
  );
  readonly stamp = once(() =>
    this.preparing.prepare('SELECT round, at FROM score_pass WHERE id = 1'),
  );
  readonly save = once(() =>
    this.preparing
      .prepare(`INSERT INTO score_pass (id, round, at, pass) VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET round = excluded.round, at = excluded.at,
           pass = excluded.pass`),
  );
}

class SqliteScorePasses implements ScorePasses {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  get<P>(): StoredPass<P> | null {
    const row = this.statements.getStatement().get() as
      { round: string; at: number; pass: string } | undefined;
    if (!row) return null;
    try {
      return { round: row.round, at: row.at, pass: JSON.parse(row.pass) as P };
    } catch {
      return null;
    }
  }

  stamp(): { round: string; at: number } | null {
    return (
      (this.statements.stamp().get() as
        { round: string; at: number } | undefined) ?? null
    );
  }

  save<P>(stored: StoredPass<P>): void {
    this.statements
      .save()
      .run(stored.round, stored.at, JSON.stringify(stored.pass));
  }
}

/** The stored highscore pass on `Ctx` (#491). */
export const repository = {
  key: 'scorePasses',
  make: (db: Db): ScorePasses => new SqliteScorePasses(db),
} as const satisfies RepositoryModule;

/** A new round empties it; its own pass is then made and stored in its transaction. */
export const roundReset = [
  { order: 130, clears: ['score_pass'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'score_pass',
    handling: 'keepUntilRoundEnd',
    holds: { pass: 'id' },
    reason: 'the points of the last pass until the next one replaces it',
  },
] satisfies readonly AccountDeletion[];
