// Surveyed free positions (#190, D1): the values a free position gets at its
// first survey, one row per position in the table `surveys`, kept until a
// planet is founded there or for 30 days.
import type { SurveyValues } from '../../../core/survey.ts';
import type { Coords } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { SurveysRow } from '../schema.gen.ts';
import type { RepositoryModule } from './contract.ts';
import { allRows, getRow } from './rows.ts';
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

const surveyOf = (r: SurveysRow): Survey => ({
  id: r.id,
  g: r.g,
  s: r.s,
  p: r.p,
  temp: r.temp,
  diameter: r.diameter,
  created: r.created,
});

class SqliteSurveys implements Surveys {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  get(c: Coords): Survey | null {
    const r = getRow<SurveysRow>(
      this.db.prepare('SELECT * FROM surveys WHERE g = ? AND s = ? AND p = ?'),
      c.g,
      c.s,
      c.p,
    );
    return r ? surveyOf(r) : null;
  }

  add(x: Survey): void {
    this.db
      .prepare(
        'INSERT INTO surveys (id, g, s, p, temp, diameter, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(x.id, x.g, x.s, x.p, x.temp, x.diameter, x.created);
  }

  delete(c: Coords): void {
    this.db
      .prepare('DELETE FROM surveys WHERE g = ? AND s = ? AND p = ?')
      .run(c.g, c.s, c.p);
  }

  expire(cutoff: number): string[] {
    return allRows<Pick<SurveysRow, 'id'>>(
      this.db.prepare('DELETE FROM surveys WHERE created < ? RETURNING id'),
      cutoff,
    )
      .map((r) => r.id)
      .sort();
  }

  deleteAll(): void {
    this.db.prepare('DELETE FROM surveys').run();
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
