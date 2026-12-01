// Upgrade test of migration 20261201T0600-fleet-seq (#556, 3): every fleet in
// flight gets its sequence number, the order it was written in; everything
// else stays. A negative number is refused, a new fleet gets one more than
// the highest, and an update keeps the number.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/556/migrations.ts';

const ID = '20261201T0600-fleet-seq';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

const FLEET = `INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p,
  to_planet, to_g, to_s, to_p, mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state)
  VALUES (?, 'u_Anna', 'p1_1_5', 1, 1, 5, 'p1_1_6', 1, 1, 6, 'transport', 0, 0, 0, 1, 2, 3, 'out')`;

function running(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1700000000000);
  `);
  // Written in this order; the ids sort the other way.
  for (const id of ['zz', 'mm', 'aa']) db.prepare(FLEET).run(id);
  db.prepare("INSERT INTO fleet_ships VALUES ('zz', 'sc', 2)").run();
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('numbers the fleets in flight in the order they were written and keeps the data', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = running();
    const ships = all(db, 'fleet_ships');
    const before = all(db, 'fleets');
    expect(migrate(db, through)).toBe(1);
    expect(all(db, 'fleet_ships')).toEqual(ships);
    const after = all(db, 'fleets');
    expect(
      after.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'seq')),
      ),
    ).toEqual(before);
    expect(
      db.prepare('SELECT id FROM fleets ORDER BY seq').pluck().all(),
    ).toEqual(['zz', 'mm', 'aa']);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('refuses a negative number and numbers a new fleet after the highest, an update keeping it', () => {
    const db = running();
    migrate(db, through);
    expect(() =>
      db.prepare("UPDATE fleets SET seq = -1 WHERE id = 'zz'").run(),
    ).toThrow();
    db.prepare(FLEET).run('new');
    const seqOf = (id: string) =>
      db.prepare('SELECT seq FROM fleets WHERE id = ?').pluck().get(id);
    expect(seqOf('new')).toBe(4);
    db.prepare("UPDATE fleets SET state = 'back' WHERE id = 'zz'").run();
    expect(seqOf('zz')).toBe(1);
    db.prepare(`${FLEET} ON CONFLICT(id) DO UPDATE SET state = 'back'`).run(
      'mm',
    );
    expect(seqOf('mm')).toBe(2);
    db.prepare("DELETE FROM fleets WHERE id = 'new'").run();
    db.prepare(FLEET).run('newer');
    expect(seqOf('newer')).toBe(4);
    db.close();
  });
});
