// Trümmerfelder (#45): one row per position in the table `debris` of
// migration 15 (#119, O11), with Adamant and Psikristall as REAL like the
// planet stocks, so the 30 % share is not rounded. No owner: every player
// sees every field.
import type { Debris, DebrisField } from '../../../core/debris.ts';
import { placeId } from '../../../core/place.ts';
import type { Coords } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import type { DebrisRow } from '../schema.gen.ts';
import { columnMap, type ColumnMap, upsert } from './column-map.ts';
import { allRows, getRow } from './rows.ts';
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

/**
 * The table `debris` and a field (#45, #583): new debris at a place with a
 * field adds to it.
 */
const DEBRIS: ColumnMap<'debris', DebrisField> = columnMap({
  table: 'debris',
  key: ['id'],
  write: {
    id: (f) => f.id,
    g: (f) => f.g,
    s: (f) => f.s,
    p: (f) => f.p,
    res_m: (f) => f.m,
    res_c: (f) => f.c,
  },
  kept: ['g', 's', 'p'],
  merge: { res_m: 'res_m + excluded.res_m', res_c: 'res_c + excluded.res_c' },
  read: (r) => ({ id: r.id, g: r.g, s: r.s, p: r.p, m: r.res_m, c: r.res_c }),
});

const fieldOf = DEBRIS.read!;

class SqliteDebris implements DebrisFields {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  get(id: string): DebrisField | null {
    const r = getRow<DebrisRow>(
      this.db.prepare('SELECT * FROM debris WHERE id = ?'),
      id,
    );
    return r ? fieldOf(r) : null;
  }

  all(): DebrisField[] {
    return allRows<DebrisRow>(
      this.db.prepare('SELECT * FROM debris ORDER BY g, s, p'),
    ).map(fieldOf);
  }

  add(at: Coords, d: Debris): void {
    const { g, s, p } = at;
    upsert(this.db, DEBRIS, {
      id: placeId({ g, s, p, kind: 'debris' }),
      g,
      s,
      p,
      m: d.m,
      c: d.c,
    });
  }

  save(f: DebrisField): void {
    this.db
      .prepare('UPDATE debris SET res_m = ?, res_c = ? WHERE id = ?')
      .run(f.m, f.c, f.id);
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
