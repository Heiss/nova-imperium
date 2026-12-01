// Upgrade test of migration 20261201T0700-daily-reward-days (#479): the
// table of the medians of the daily reward, fixed once a day at 00:05 UTC. A
// running round has none: the table starts empty, no other table changes,
// and the first fix of a day holds.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/479/migrations.ts';
import { Store } from '../store.ts';

const ID = '20261201T0700-daily-reward-days';
const through = migrationsThrough(ID);

type Rows = Record<string, unknown>[];
const all = (db: Db, table: string): Rows =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Rows;

/** A running round: Anna with her planet and a daily reward. */
function runningRound(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_5', 'u_Anna', 'Heimat', 1, 1, 5, 40, 900, 100, 50, 10, 1, 'planet');
    INSERT INTO daily_rewards (user_id, last_day, streak) VALUES ('u_Anna', 20000, 3);
  `);
  return db;
}

describe(`upgrade to migration ${ID}`, () => {
  it('adds the empty table and keeps every other row', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = runningRound();
    const tables = ['users', 'planets', 'daily_rewards'];
    const old = tables.map((t) => all(db, t));
    expect(migrate(db, through)).toBe(1);
    expect(tables.map((t) => all(db, t))).toEqual(old);
    expect(all(db, 'daily_reward_days')).toEqual([]);
    expect(new Store(db).repos.rewardDays.get(20000)).toBeNull();
    db.close();
  });

  it('keeps the first fix of a day; a later one changes nothing', () => {
    const db = runningRound();
    migrate(db, through);
    const days = new Store(db).repos.rewardDays;
    const first = {
      day: 20000,
      median: [12.5, 3, 0] as [number, number, number],
      at: 5000,
      counted: 9,
      leftOut: 1,
      weakest: 10,
    };
    expect(days.fix(first)).toEqual(first);
    expect(
      days.fix({ ...first, median: [99, 99, 99], at: 6000, weakest: 0 }),
    ).toEqual(first);
    expect(days.get(20000)).toEqual(first);
    expect(days.get(20001)).toBeNull();
    db.close();
  });
});
