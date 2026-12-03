// Reports (#117): the messages of a player, kept up to a limit.
import type { ReportType } from '../../../core/report-types.ts';
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import type { Row } from './rows.ts';

export interface Report {
  id: string;
  time: number;
  type: ReportType;
  title: string;
  [field: string]: unknown;
}

export interface Reports {
  /** Adds a report and keeps only the newest `keep` of the player. */
  addReport(uid: string, report: Report, keep: number): void;
  /** The newest report first (the order in which they were written). */
  ofPlayer(uid: string): Report[];
  delete(uid: string, id: string): void;
  deleteAll(uid: string): void;
  /** Deletes the survey reports (#190) of every player that name one of `surveys`. */
  deleteSurveys(surveys: readonly string[]): void;
}

class SqliteReports implements Reports {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  addReport(uid: string, report: Report, keep: number): void {
    const { id, time, type, title, ...body } = report;
    const seq = this.db
      .prepare(
        'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM reports WHERE user_id = ?',
      )
      .get(uid) as Row;
    this.db
      .prepare(
        'INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, uid, time, seq.n, type, title, JSON.stringify(body));
    this.db
      .prepare(
        `DELETE FROM reports WHERE user_id = ? AND id NOT IN
         (SELECT id FROM reports WHERE user_id = ? ORDER BY seq DESC LIMIT ?)`,
      )
      .run(uid, uid, keep);
  }

  ofPlayer(uid: string): Report[] {
    const rows = this.db
      .prepare('SELECT * FROM reports WHERE user_id = ? ORDER BY seq DESC')
      .all(uid) as Row[];
    return rows.map((r) => ({
      ...(JSON.parse(r.body as string) as Record<string, unknown>),
      id: r.id as string,
      time: r.time as number,
      type: r.type as Report['type'],
      title: r.title as string,
    }));
  }

  delete(uid: string, id: string): void {
    this.db
      .prepare('DELETE FROM reports WHERE user_id = ? AND id = ?')
      .run(uid, id);
  }

  deleteAll(uid: string): void {
    this.db.prepare('DELETE FROM reports WHERE user_id = ?').run(uid);
  }

  deleteSurveys(surveys: readonly string[]): void {
    const del = this.db.prepare(
      "DELETE FROM reports WHERE type = 'survey' AND json_extract(body, '$.survey') = ?",
    );
    for (const id of surveys) del.run(id);
  }
}

/** The `reports` repository on `Ctx`. */
export const repository = {
  key: 'reports',
  make: (db: Db): Reports => new SqliteReports(db),
} as const satisfies RepositoryModule;

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'reports',
    handling: 'deleteWhere',
    order: 10,
    where: `EXISTS
  (SELECT 1 FROM json_each(CASE WHEN json_valid(body) THEN body END, '$.participants') WHERE value = @id)`,
    holds: { body: 'participants' },
    reason:
      'the reports of the account go by cascade; a report of another player that names it, by its participants only (owner, 2026-12-01)',
  },
] satisfies readonly AccountDeletion[];
