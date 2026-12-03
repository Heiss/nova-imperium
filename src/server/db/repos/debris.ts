// Trümmerfelder (#45): one row per position in the table `debris` of
// migration 15 (#119, O11), with Adamant and Psikristall as REAL like the
// planet stocks, so the 30 % share is not rounded. No owner: every player
// sees every field.
import type { AccountDeletion } from '../account-deletion.ts';
import type { Debris, DebrisField } from '../../../core/debris.ts';
import { placeId } from '../../../core/place.ts';
import type { Coords } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { once, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface DebrisFields {
  /** The field of a place id (`d<g>_<s>_<p>`), or null. */
  get(id: string): DebrisField | null;
  /** Every field, by position. */
  all(): DebrisField[];
  /** Adds debris at a position: a new field, or more on the one there. */
  add(at: Coords, d: Debris): void;
  /** Stores what is left of a field. */
  save(f: DebrisField): void;
  delete(id: string): void;
  deleteAll(): void;
}

const fieldOf = (r: Row): DebrisField => ({
  id: r.id as string,
  g: r.g as number,
  s: r.s as number,
  p: r.p as number,
  m: r.res_m as number,
  c: r.res_c as number,
});

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly getStatement = once(() =>
    this.preparing.prepare('SELECT * FROM debris WHERE id = ?'),
  );
  readonly allStatement = once(() =>
    this.preparing.prepare('SELECT * FROM debris ORDER BY g, s, p'),
  );
  readonly addStatement = once(() =>
    this.preparing
      .prepare(`INSERT INTO debris (id, g, s, p, res_m, res_c) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET res_m = res_m + excluded.res_m,
           res_c = res_c + excluded.res_c`),
  );
  readonly save = once(() =>
    this.preparing.prepare(
      'UPDATE debris SET res_m = ?, res_c = ? WHERE id = ?',
    ),
  );
  readonly delete = once(() =>
    this.preparing.prepare('DELETE FROM debris WHERE id = ?'),
  );
  readonly deleteAll = once(() => this.preparing.prepare('DELETE FROM debris'));
}

class SqliteDebris implements DebrisFields {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  get(id: string): DebrisField | null {
    const r = this.statements.getStatement().get(id) as Row | undefined;
    return r ? fieldOf(r) : null;
  }

  all(): DebrisField[] {
    const rows = this.statements.allStatement().all() as Row[];
    return rows.map(fieldOf);
  }

  add(at: Coords, d: Debris): void {
    const { g, s, p } = at;
    this.statements
      .addStatement()
      .run(placeId({ g, s, p, kind: 'debris' }), g, s, p, d.m, d.c);
  }

  save(f: DebrisField): void {
    this.statements.save().run(f.m, f.c, f.id);
  }

  delete(id: string): void {
    this.statements.delete().run(id);
  }

  deleteAll(): void {
    this.statements.deleteAll().run();
  }
}

/** The Trümmerfelder (#45), places of their own (#119). */
export const repository = {
  key: 'debris',
  make: (db: Db): DebrisFields => new SqliteDebris(db),
} as const satisfies RepositoryModule;

export const roundReset = [
  { order: 50, clears: ['debris'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'debris',
    handling: 'keepAnonymised',
    reason: 'fields of wreckage at a position, no account in them',
  },
] satisfies readonly AccountDeletion[];
