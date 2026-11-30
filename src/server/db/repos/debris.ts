// Trümmerfelder (#45): one row per position in the table `debris` of
// migration 15 (#119, O11), with Adamant and Psikristall as REAL like the
// planet stocks, so the 30 % share is not rounded. No owner: every player
// sees every field. `cargo_m` and `cargo_c` (#520) are the part of the field
// that came from lost attacker cargo; the rest is the wreckage of ships,
// which alone counts for the moon chance.
import type { Debris, DebrisField } from '../../../core/debris.ts';
import { placeId } from '../../../core/place.ts';
import type { Coords } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import type { Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface DebrisFields {
  /** The field of a place id (`d<g>_<s>_<p>`), or null. */
  get(id: string): DebrisField | null;
  /** Every field, by position. */
  all(): DebrisField[];
  /**
   * Adds debris at a position: a new field, or more on the one there. `d` is
   * all of it, `cargo` the part of it from lost cargo (#520).
   */
  add(at: Coords, d: Debris, cargo?: Debris): void;
  /**
   * Stores what is left of a field; the cargo part shrinks in the same
   * proportion as the field (#520 [V]: a Bergung takes from both parts alike).
   */
  save(f: DebrisField): void;
  /** The wreckage of ships in the field of a place id, without the cargo part (#520), or null. */
  wreckage(id: string): Debris | null;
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

/** No part from cargo: the debris of ships alone. */
const NO_CARGO: Debris = { m: 0, c: 0 };

class SqliteDebris implements DebrisFields {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  get(id: string): DebrisField | null {
    const r = this.db.prepare('SELECT * FROM debris WHERE id = ?').get(id) as
      Row | undefined;
    return r ? fieldOf(r) : null;
  }

  all(): DebrisField[] {
    const rows = this.db
      .prepare('SELECT * FROM debris ORDER BY g, s, p')
      .all() as Row[];
    return rows.map(fieldOf);
  }

  add(at: Coords, d: Debris, cargo: Debris = NO_CARGO): void {
    const { g, s, p } = at;
    this.db
      .prepare(
        `INSERT INTO debris (id, g, s, p, res_m, res_c, cargo_m, cargo_c)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET res_m = res_m + excluded.res_m,
           res_c = res_c + excluded.res_c,
           cargo_m = cargo_m + excluded.cargo_m,
           cargo_c = cargo_c + excluded.cargo_c`,
      )
      .run(
        placeId({ g, s, p, kind: 'debris' }),
        g,
        s,
        p,
        d.m,
        d.c,
        cargo.m,
        cargo.c,
      );
  }

  save(f: DebrisField): void {
    // The right-hand sides read the values before the update.
    this.db
      .prepare(
        `UPDATE debris SET
           cargo_m = CASE WHEN res_m > 0 THEN cargo_m * ? / res_m ELSE 0 END,
           cargo_c = CASE WHEN res_c > 0 THEN cargo_c * ? / res_c ELSE 0 END,
           res_m = ?, res_c = ?
         WHERE id = ?`,
      )
      .run(f.m, f.c, f.m, f.c, f.id);
  }

  wreckage(id: string): Debris | null {
    const r = this.db
      .prepare('SELECT res_m, res_c, cargo_m, cargo_c FROM debris WHERE id = ?')
      .get(id) as Row | undefined;
    if (!r) return null;
    return {
      m: Math.max(0, (r.res_m as number) - (r.cargo_m as number)),
      c: Math.max(0, (r.res_c as number) - (r.cargo_c as number)),
    };
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM debris WHERE id = ?').run(id);
  }

  deleteAll(): void {
    this.db.prepare('DELETE FROM debris').run();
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
