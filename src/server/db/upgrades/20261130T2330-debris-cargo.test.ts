// Upgrade test of migration 20261130T2330-debris-cargo (#520): every field of
// a running round keeps its Adamant and Psikristall and reads as wreckage of
// ships (no cargo part); the repository then adds and stores the cargo part
// beside it, and the wreckage is the field without it.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/520/migrations.ts';
import { Store } from '../store.ts';

const ID = '20261130T2330-debris-cargo';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db): Rows =>
  db.prepare('SELECT * FROM debris ORDER BY id').all() as Rows;

/** A running round with a field of two battles. */
function runningRound(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO debris (id, g, s, p, res_m, res_c) VALUES
      ('d1_2_6', 1, 2, 6, 900.5, 300);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('keeps every field, with no part from cargo', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = runningRound();
    expect(migrate(db, through)).toBe(1);
    expect(all(db)).toEqual([
      {
        id: 'd1_2_6',
        g: 1,
        s: 2,
        p: 6,
        res_m: 900.5,
        res_c: 300,
        cargo_m: 0,
        cargo_c: 0,
      },
    ]);
    const debris = new Store(db).repos.debris;
    expect(debris.get('d1_2_6')).toMatchObject({ m: 900.5, c: 300 });
    expect(debris.wreckage('d1_2_6')).toEqual({ m: 900.5, c: 300 });
    db.close();
  });

  it('adds the cargo part beside the wreckage, and a Bergung takes from both alike', () => {
    const db = runningRound();
    migrate(db, through);
    const debris = new Store(db).repos.debris;
    debris.add(
      { g: 1, s: 2, p: 6 },
      { m: 1099.5, c: 700 },
      { m: 1000, c: 600 },
    );
    expect(debris.get('d1_2_6')).toMatchObject({ m: 2000, c: 1000 });
    expect(debris.wreckage('d1_2_6')).toEqual({ m: 1000, c: 400 });
    // Half of each resource harvested: half of each part stays.
    debris.save({ ...debris.get('d1_2_6')!, m: 1000, c: 500 });
    expect(debris.wreckage('d1_2_6')).toEqual({ m: 500, c: 200 });
    expect(all(db)[0]).toMatchObject({ cargo_m: 500, cargo_c: 300 });
    // Emptied: no part is left.
    debris.save({ ...debris.get('d1_2_6')!, m: 0, c: 0 });
    expect(all(db)[0]).toMatchObject({ cargo_m: 0, cargo_c: 0 });
    // A new field of ships alone has no cargo part.
    debris.add({ g: 1, s: 2, p: 7 }, { m: 30, c: 10 });
    expect(debris.wreckage('d1_2_7')).toEqual({ m: 30, c: 10 });
    expect(debris.wreckage('d9_9_9')).toBeNull();
    db.close();
  });
});
