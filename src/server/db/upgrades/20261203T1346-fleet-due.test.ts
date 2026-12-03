// Upgrade test of migration 20261203T1346-fleet-due (#480, D4): every fleet
// gets the time of its next event, by the rule of `dueAt` as it stands: its
// arrival when it is on its way, the end of its holding time when it holds,
// its return when it flies back (also after a recall). No other column or
// table changes, and the due fleets are found by the index.
import { describe, expect, it } from 'vitest';
import { dueAt } from '../../../core/holding.ts';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/480/migrations.ts';
import { Store } from '../store.ts';

const MIGRATION = '20261203T1346-fleet-due';
const through = migrationsThrough(MIGRATION);

type Rows = Record<string, unknown>[];
const rowsOf = (database: Db, table: string): Rows =>
  database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all() as Rows;

/** A round with fleets of every state: out, holding (with a holding time), back, recalled back. */
function runningRound(): Db {
  const database = databaseAt(through.length - 1);
  database.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1), ('u_Cora', 'Cora', 's', 'h', 3);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_5', 'u_Anna', 'Heimat', 1, 1, 5, 40, 900, 100, 50, 10, 1, 'planet'),
      ('p1_3_7', 'u_Cora', 'Gamma', 1, 3, 7, 20, 500, 300, 0, 10, 3, 'planet');
    INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet, to_g, to_s, to_p,
      mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state, recalled, fuel, gift, hold, aim, union_id)
    VALUES
      ('out1', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_3_7', 1, 3, 7, 'transport', 0, 0, 0, 100, 5000, 9900, 'out', 0, 4, 0, 0, NULL, NULL),
      ('hold1', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_3_7', 1, 3, 7, 'hold', 0, 0, 0, 100, 6000, 15000, 'hold', 0, 4, 0, 3600, NULL, NULL),
      ('back1', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_3_7', 1, 3, 7, 'attack', 0, 0, 0, 100, 4000, 8100, 'back', 0, 4, 0, 0, NULL, NULL),
      ('back2', 'u_Cora', 'p1_3_7', 1, 3, 7, 'p1_1_5', 1, 1, 5, 'transport', 0, 0, 0, 200, 7000, 7300, 'back', 1, 4, 0, 0, NULL, NULL);
    INSERT INTO fleet_ships VALUES ('out1', 'sc', 2), ('hold1', 'lf', 1), ('back1', 'lf', 2), ('back2', 'sc', 1);
  `);
  return database;
}

describe(`upgrade to migration ${MIGRATION}`, () => {
  it('stores the time of the next event of every fleet as dueAt gives it, and changes nothing else', () => {
    expect(migrations.map((entry) => entry.id)).toContain(MIGRATION);
    const database = runningRound();
    const before = rowsOf(database, 'fleets');
    const ships = rowsOf(database, 'fleet_ships');
    expect(migrate(database, through)).toBe(1);
    const after = rowsOf(database, 'fleets');
    expect(
      after.map((entry) =>
        Object.fromEntries(
          Object.entries(entry).filter(([name]) => name !== 'due'),
        ),
      ),
    ).toEqual(before);
    expect(rowsOf(database, 'fleet_ships')).toEqual(ships);
    const fleets = new Store(database).repos.fleets;
    expect(after.map((entry) => [entry.id, entry.due])).toEqual([
      ['back1', 8100],
      ['back2', 7300],
      ['hold1', 9600],
      ['out1', 5000],
    ]);
    for (const entry of after)
      expect(entry.due).toBe(dueAt(fleets.get(String(entry.id))!));
    database.close();
  });

  it('finds the due fleets by the index', () => {
    const database = runningRound();
    migrate(database, through);
    const plan = database
      .prepare('EXPLAIN QUERY PLAN SELECT id FROM fleets WHERE due <= ?')
      .all(8000) as { detail: string }[];
    expect(plan.map((step) => step.detail).join(' ')).toContain('fleets_due');
    const store = new Store(database);
    expect(store.repos.fleets.due(8000).map((fleet) => fleet.id)).toEqual([
      'out1',
      'back2',
    ]);
    database.close();
  });
});
