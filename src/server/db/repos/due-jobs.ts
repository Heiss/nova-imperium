// The due jobs of the game clock (#377, owner, 2026-11-30): the table
// `due_jobs` of migration 20261205T0300-due-jobs, one row per job a feature
// has to run at a time of its own (a vote that closes, a turn that ends).
// The clock runs them in time order after the fleets of the same second
// (src/server/game/arrival.ts); what a kind does is registered by the feature
// (`serverFeature.dueJobs`).
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RoundReset } from '../round-reset.ts';
import type { RepositoryModule } from './contract.ts';
import { readRow, readRows, type Typed } from '../typed-rows.ts';

/** A job as its row holds it. */
export interface DueJob {
  id: number;
  /** The kind of the job: the key of `serverFeature.dueJobs`. */
  kind: string;
  /** When it is due, in the time of the game clock. */
  due: number;
  /** What the feature stored with it: any JSON value. */
  data: unknown;
}

export interface DueJobs {
  /** Stores a job and answers its id. */
  add(kind: string, due: number, data?: unknown): number;
  get(id: number): DueJob | null;
  /** The earliest job that is due at or before `now` but the ones of `skip`; ties by id. */
  nextDue(now: number, skip: readonly number[]): DueJob | null;
  /** Every job, by due time and id. */
  all(): DueJob[];
  /** Removes a job; false when it was gone. */
  delete(id: number): boolean;
}

const SHAPE = {
  id: 'number',
  kind: 'string',
  due: 'number',
  data: 'string',
} as const;

const jobOf = (r: Typed<typeof SHAPE>): DueJob => ({
  id: r.id,
  kind: r.kind,
  due: r.due,
  data: JSON.parse(r.data),
});

class SqliteDueJobs implements DueJobs {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  add(kind: string, due: number, data: unknown = null): number {
    const info = this.db
      .prepare('INSERT INTO due_jobs (kind, due, data) VALUES (?, ?, ?)')
      .run(kind, due, JSON.stringify(data ?? null));
    return Number(info.lastInsertRowid);
  }

  get(id: number): DueJob | null {
    const row = readRow(
      this.db.prepare('SELECT * FROM due_jobs WHERE id = ?').get(id),
      SHAPE,
    );
    return row ? jobOf(row) : null;
  }

  nextDue(now: number, skip: readonly number[]): DueJob | null {
    const row = readRow(
      this.db
        .prepare(
          `SELECT * FROM due_jobs WHERE due <= ?
             AND id NOT IN (SELECT value FROM json_each(?))
           ORDER BY due, id LIMIT 1`,
        )
        .get(now, JSON.stringify(skip)),
      SHAPE,
    );
    return row ? jobOf(row) : null;
  }

  all(): DueJob[] {
    return readRows(
      this.db.prepare('SELECT * FROM due_jobs ORDER BY due, id').all(),
      SHAPE,
    ).map(jobOf);
  }

  delete(id: number): boolean {
    return (
      this.db.prepare('DELETE FROM due_jobs WHERE id = ?').run(id).changes > 0
    );
  }
}

/** The due jobs of the game clock (#377). */
export const repository = {
  key: 'dueJobs',
  make: (db: Db): DueJobs => new SqliteDueJobs(db),
} as const satisfies RepositoryModule;

/** The jobs belong to the round whose features stored them: a new round empties the table [V]. */
export const roundReset = [
  { order: 270, clears: ['due_jobs'] },
] satisfies readonly RoundReset[];

/** A job holds the data of its feature, not a player column: the account is no part of the table [V]. */
export const accountDeletion = [
  {
    table: 'due_jobs',
    handling: 'keepAnonymised',
    reason: 'the deadline of a feature; its data names no account column',
  },
] satisfies readonly AccountDeletion[];
