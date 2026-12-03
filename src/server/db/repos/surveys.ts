// Surveyed free positions (#190, D1): the values a free position gets at its
// first survey, one row per position in the table `surveys`, kept until a
// planet is founded there or for 30 days.
import type { AccountDeletion } from '../account-deletion.ts';
import type { SurveyValues } from '../../../core/survey.ts';
import type { Coords } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { once, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

/** The stored values of a position, with the id its reports name. */
export interface Survey extends Coords, SurveyValues {
  id: string;
  /** When the position was first surveyed. */
  created: number;
}

export interface Surveys {
  /** The values of a position, or null when it was not surveyed. */
  get(c: Coords): Survey | null;
  add(s: Survey): void;
  /** Deletes the values of a position, once a planet is founded there. */
  delete(c: Coords): void;
  /** Deletes the surveys made before `cutoff` and returns their ids. */
  expire(cutoff: number): string[];
  deleteAll(): void;
}

const surveyOf = (r: Row): Survey => ({
  id: r.id as string,
  g: r.g as number,
  s: r.s as number,
  p: r.p as number,
  temp: r.temp as number,
  diameter: r.diameter as number,
  created: r.created as number,
});

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly getStatement = once(() =>
    this.preparing.prepare(
      'SELECT * FROM surveys WHERE g = ? AND s = ? AND p = ?',
    ),
  );
  readonly addStatement = once(() =>
    this.preparing.prepare(
      'INSERT INTO surveys (id, g, s, p, temp, diameter, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
  );
  readonly delete = once(() =>
    this.preparing.prepare(
      'DELETE FROM surveys WHERE g = ? AND s = ? AND p = ?',
    ),
  );
  readonly expire = once(() =>
    this.preparing.prepare(
      'DELETE FROM surveys WHERE created < ? RETURNING id',
    ),
  );
  readonly deleteAll = once(() =>
    this.preparing.prepare('DELETE FROM surveys'),
  );
}

class SqliteSurveys implements Surveys {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  get(c: Coords): Survey | null {
    const r = this.statements.getStatement().get(c.g, c.s, c.p) as
      Row | undefined;
    return r ? surveyOf(r) : null;
  }

  add(x: Survey): void {
    this.statements
      .addStatement()
      .run(x.id, x.g, x.s, x.p, x.temp, x.diameter, x.created);
  }

  delete(c: Coords): void {
    this.statements.delete().run(c.g, c.s, c.p);
  }

  expire(cutoff: number): string[] {
    const rows = this.statements.expire().all(cutoff) as Row[];
    return rows.map((r) => r.id as string).sort();
  }

  deleteAll(): void {
    this.statements.deleteAll().run();
  }
}

/** The values of surveyed free positions (#190). */
export const repository = {
  key: 'surveys',
  make: (db: Db): Surveys => new SqliteSurveys(db),
} as const satisfies RepositoryModule;

/** The values of surveyed positions belong to the round (#190). */
export const roundReset = [
  { order: 70, clears: ['surveys'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'surveys',
    handling: 'keepAnonymised',
    reason: 'measured positions, no account in them',
  },
] satisfies readonly AccountDeletion[];
