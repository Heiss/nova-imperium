// Upgrade test of migration 20261204T2300-sonar-mission (#747): fleets and
// fleet_ships are rebuilt for the mission Sondenschiff stationieren. Every fleet in
// flight keeps its values, its ships, its order of events and its due time;
// the other tables, the indexes and the trigger of `fleets` stay; the new
// mission can be stored, an unknown one still not. The CHECK lists exactly the
// missions and the states of the code.
import { describe, expect, it } from 'vitest';
import { MISSION } from '../../../core/missions.ts';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/747/migrations.ts';
import { Store } from '../store.ts';

const MIGRATION_ID = '20261204T2300-sonar-mission';
const through = migrationsThrough(MIGRATION_ID);

type Rows = Record<string, unknown>[];
const rowsOf = (database: Db, table: string): Rows =>
  database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all() as Rows;

/** A running round: a flight, a Halten that holds, a union fleet and a fleet on its way home. */
function runningRound(): Db {
  const database = databaseAt(through.length - 1);
  database.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1), ('u_Bert', 'Bert', 's', 'h', 2);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_5', 'u_Anna', 'Heimat', 1, 1, 5, 40, 900, 100, 50, 10, 1, 'planet'),
      ('p1_2_6', 'u_Bert', 'Beta', 1, 2, 6, 20, 500, 300, 0, 10, 2, 'planet');
    INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet, to_g, to_s, to_p,
      mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state, recalled, fuel, gift, hold, aim, union_id, due)
    VALUES ('f1', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_2_6', 1, 2, 6,
        'attack', 100.5, 20, 3, 1, 2, 3, 'out', 0, 41, 0, 0, NULL, 'f1', 2),
      ('f2', 'u_Bert', 'p1_2_6', 1, 2, 6, 'p1_1_5', 1, 1, 5,
        'hold', 0, 0, 0, 9, 10, 20, 'hold', 0, 4, 0, 3600000, NULL, NULL, 3600010),
      ('f3', 'u_Bert', 'p1_2_6', 1, 2, 6, 'p1_1_5', 1, 1, 5,
        'transport', 5, 0, 0, 3, 4, 9, 'back', 1, 4, 0, 0, NULL, NULL, 9);
    INSERT INTO fleet_ships VALUES ('f1', 'lf', 2), ('f1', 'sc', 1), ('f2', 'lc', 3), ('f3', 'lc', 1);
  `);
  return database;
}

describe(`upgrade to migration ${MIGRATION_ID}`, () => {
  it('keeps every fleet with its ships, order and due time, and the other tables, indexes and the trigger', () => {
    expect(migrations.map((entry) => entry.id)).toContain(MIGRATION_ID);
    const database = runningRound();
    const tables = ['users', 'planets', 'fleet_ships'];
    const unchanged = tables.map((table) => rowsOf(database, table));
    const fleets = rowsOf(database, 'fleets');
    expect(migrate(database, through)).toBe(1);
    expect(tables.map((table) => rowsOf(database, table))).toEqual(unchanged);
    expect(rowsOf(database, 'fleets')).toEqual(fleets);
    expect(database.pragma('foreign_key_check')).toEqual([]);
    expect(
      database
        .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'old_%'")
        .all(),
    ).toEqual([]);
    expect(
      database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'fleets' AND sql IS NOT NULL ORDER BY name",
        )
        .pluck()
        .all(),
    ).toEqual(['fleets_due', 'fleets_owner']);
    // The trigger numbers a new fleet one above the highest, as before.
    const store = new Store(database);
    const highest = Math.max(
      ...rowsOf(database, 'fleets').map((entry) => entry.seq as number),
    );
    database.exec(`INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet, to_g, to_s, to_p,
      mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state, recalled, fuel, gift, hold, aim, union_id, due)
      VALUES ('f9', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_2_6', 1, 2, 6,
        'attack', 0, 0, 0, 1, 2, 3, 'out', 0, 1, 0, 0, NULL, NULL, 2)`);
    expect(
      database.prepare("SELECT seq FROM fleets WHERE id = 'f9'").pluck().get(),
    ).toBe(highest + 1);
    expect(store.fleet('f2')).toMatchObject({
      mission: 'hold',
      state: 'hold',
      hold: 3_600_000,
    });
    database.close();
  });

  it('allows every mission of the game, exactly those, and the three states', () => {
    const database = runningRound();
    migrate(database, through);
    const missions = Object.keys(MISSION);
    expect(missions).toContain('sonar');
    const fleetsql = database
      .prepare("SELECT sql FROM sqlite_master WHERE name = 'fleets'")
      .pluck()
      .get() as string;
    const allowed = /mission IN \(([^)]*)\)/
      .exec(fleetsql)![1]!
      .split(',')
      .map((entry) => entry.trim().replaceAll("'", ''))
      .sort();
    expect(allowed).toEqual([...missions].sort());
    const states = /state IN \(([^)]*)\)/
      .exec(fleetsql)![1]!
      .split(',')
      .map((entry) => entry.trim().replaceAll("'", ''));
    expect(states).toEqual(['out', 'hold', 'back']);
    database.close();
  });

  it('stores a Sondenschiff that stands, with its probes and tank, and refuses an unknown mission', () => {
    const database = runningRound();
    migrate(database, through);
    const store = new Store(database);
    database.exec(`INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet, to_g, to_s, to_p,
      mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state, recalled, fuel, gift, hold, aim, union_id, due)
      VALUES ('f4', 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_3_4', 1, 3, 4,
        'sonar', 0, 0, 100000, 1, 2, 3, 'hold', 0, 1, 0, 180000000, NULL, NULL, 180000002)`);
    expect(store.fleet('f4')).toMatchObject({
      mission: 'sonar',
      state: 'hold',
      hold: 50 * 3_600_000,
    });
    expect(() =>
      database.exec("UPDATE fleets SET mission = 'nope' WHERE id = 'f4'"),
    ).toThrow('CHECK');
    database.close();
  });
});
