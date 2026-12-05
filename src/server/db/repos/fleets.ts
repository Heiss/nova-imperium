// Fleets (#117): a fleet in flight with its ships and cargo.
import type { AccountDeletion } from '../account-deletion.ts';
import type { FlightRef } from '../../../core/abandon.ts';
import { dueAt } from '../../../core/holding.ts';
import { missionRules } from '../../../core/missions.ts';
import type { Coords, Fleet } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { levels, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface Fleets {
  get(id: string): Fleet | null;
  /** All fleets by departure. */
  all(): Fleet[];
  /**
   * How many fleet slots a player uses: the fleets in flight, no gift
   * (#161) and none of the `missions` given, the missiles (#54).
   */
  count(owner: string, without?: readonly string[]): number;
  /** How many fleets of a player fly one mission, out or back (#93, the expedition slots). */
  countMission(owner: string, mission: string): number;
  /** The flights of every player that start from or fly to one of the places `ids`. */
  flightsAt(places: readonly string[]): FlightRef[];
  /** Fleets whose next event (arrival, end of holding or return) is due, the earliest first. */
  due(now: number): Fleet[];
  /** The first of `due` but the fleets of `skip`, or null when none is due (#556, 2). */
  nextDue(now: number, skip: readonly string[]): Fleet | null;
  /** The fleets flying to a place or holding there (#55), by departure. */
  at(place: string): Fleet[];
  /**
   * The fleets of an attack union (#225) that are on their way out, by
   * departure: one that turned back is no part of it. The server puts the
   * leading one first (#466).
   */
  ofUnion(union: string): Fleet[];
  /** The players invited to an attack union (#225), by invitation. */
  invited(union: string): string[];
  /** The attack unions a player is invited to and has not joined (#225). */
  invitedTo(uid: string): string[];
  /** Invites a player to an attack union; inviting twice changes nothing. */
  invite(union: string, uid: string): void;
  /** Puts a fleet into an attack union, or takes it out with `null` (#225). */
  setUnion(id: string, union: string | null): void;
  save(f: Fleet): void;
  /** Points the target of a fleet at the place it came from: its target is gone (#578). */
  pointHome(id: string): void;
  delete(id: string): void;
  deleteAll(): void;
  /**
   * A place is gone (a destroyed moon, #95): the fleets flying to it fly to
   * `to` instead, the fleets that hold there move to `to` and hold on (same
   * end time; owner, 2026-11-19), and the fleets whose home it is come home
   * to `to`. The
   * flights of the missions in `keep` keep their target: missiles whose
   * target is gone are lost at the arrival, they do not hit another place
   * (#54).
   */
  reroute(from: string, to: string, keep?: readonly string[]): void;
}

const coordsOf = (r: Row, p: 'from' | 'to'): Coords => ({
  g: r[`${p}_g`] as number,
  s: r[`${p}_s`] as number,
  p: r[`${p}_p`] as number,
});

/**
 * The columns only some fleets write: only a gift writes `gift` (#161), so
 * every other fleet keeps the default 0, and a fleet never changes whether
 * it is a gift; only missiles with a main target write `aim` (#54), only a
 * Halten writes `hold`, set once at the launch (#55), and only a fleet of an
 * attack union writes `union_id` (#225), so the upgrade tests of the
 * migrations before them still save fleets.
 */
const extraColumns = (f: Fleet): Record<string, string | number> => ({
  ...(f.hold !== undefined && { hold: f.hold }),
  ...(f.gift && { gift: 1 }),
  ...(f.aim !== undefined && { aim: f.aim }),
  ...(f.union !== undefined && { union_id: f.union }),
});

/** A list for `json_each(?)`; without one, `json_each(NULL)` has no rows. */
const jsonOf = (list?: readonly string[]): string | null =>
  list ? JSON.stringify(list) : null;

/** The stored time of the next event of a fleet, written by `save` from `dueAt` (#480, D4). */
const DUE_COLUMN = 'due';

/**
 * The due fleets in the order they happen (#556, 3; owner, 2026-12-01): by
 * the time, the column `due` that `save` writes from `dueAt` (#480, D4: the
 * index `fleets_due` finds them; the rule is `dueAt` of src/core/holding.ts); at the same time a return before the end of a holding before an
 * arrival, then the earlier start, then the sequence number: the order the
 * fleets were written in: a column of its own, set by the trigger
 * `fleets_seq` on insert and kept by the upsert of `save` (owner,
 * 2026-12-01: not the rowid, which VACUUM may renumber).
 */
const DUE_FROM = `SELECT * FROM fleets WHERE due <= ?`;
/** Whether the fleets of a mission have a holding time: the Halten, and the Sondenschiff for its run time (#747). */
const isHolding = (mission: string): boolean => {
  const rules = missionRules(mission);
  return !!rules && (rules.holds || rules.station !== undefined);
};

const DUE_ORDER = `ORDER BY due, CASE state WHEN 'back' THEN 0 WHEN 'hold' THEN 1 ELSE 2 END, dep, seq, id`;
const DUE = `${DUE_FROM} ${DUE_ORDER}`;

class SqliteFleets implements Fleets {
  private readonly db: Db;
  private dueColumn = false;
  constructor(db: Db) {
    this.db = db;
  }

  private fleetOf(r: Row | undefined): Fleet | null {
    if (!r) return null;
    const ships = this.db
      .prepare(
        'SELECT key, count FROM fleet_ships WHERE fleet_id = ? ORDER BY key',
      )
      .all(r.id) as Row[];
    return {
      id: r.id as string,
      owner: r.owner as string,
      from: r.from_planet as string,
      fromC: coordsOf(r, 'from'),
      to: r.to_planet as string,
      toC: coordsOf(r, 'to'),
      mission: r.mission as Fleet['mission'],
      ships: levels(ships, 'key', 'count'),
      cargo: {
        m: r.cargo_m as number,
        c: r.cargo_c as number,
        d: r.cargo_d as number,
      },
      dep: r.dep as number,
      arr: r.arr as number,
      ret: r.ret as number,
      state: r.state as Fleet['state'],
      recalled: r.recalled === 1,
      fuel: r.fuel as number,
      ...(r.gift === 1 && { gift: true as const }),
      ...(typeof r.aim === 'string' && { aim: r.aim }),
      ...(typeof r.union_id === 'string' && { union: r.union_id }),
      // Only a fleet that holds, or a Sondenschiff that stands (#747), has a
      // holding time (#55).
      ...(isHolding(r.mission as string) && {
        hold: r.hold as number,
      }),
    };
  }

  get(id: string): Fleet | null {
    return this.fleetOf(
      this.db.prepare('SELECT * FROM fleets WHERE id = ?').get(id) as Row,
    );
  }

  all(): Fleet[] {
    const rows = this.db
      .prepare('SELECT * FROM fleets ORDER BY dep, id')
      .all() as Row[];
    return rows.map((r) => this.fleetOf(r)!);
  }

  count(owner: string, without?: readonly string[]): number {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM fleets WHERE owner = ? AND gift = 0
         AND mission NOT IN (SELECT value FROM json_each(?))`,
      )
      .get(owner, jsonOf(without)) as Row;
    return r.n as number;
  }

  countMission(owner: string, mission: string): number {
    const r = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM fleets WHERE owner = ? AND mission = ?',
      )
      .get(owner, mission) as Row;
    return r.n as number;
  }

  flightsAt(places: readonly string[]): FlightRef[] {
    return this.db
      .prepare<[string, string], FlightRef>(
        `SELECT from_planet AS "from", to_planet AS "to" FROM fleets
         WHERE from_planet IN (SELECT value FROM json_each(?))
            OR to_planet IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(places), JSON.stringify(places));
  }

  due(now: number): Fleet[] {
    const rows = this.db.prepare(DUE).all(now) as Row[];
    return rows.map((r) => this.fleetOf(r)!);
  }

  nextDue(now: number, skip: readonly string[]): Fleet | null {
    const row = this.db
      .prepare(
        `${DUE_FROM} AND id NOT IN (SELECT value FROM json_each(?)) ${DUE_ORDER} LIMIT 1`,
      )
      .get(now, JSON.stringify(skip)) as Row | undefined;
    return row ? this.fleetOf(row) : null;
  }

  at(place: string): Fleet[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM fleets WHERE to_planet = ? AND state != 'back' ORDER BY dep, id",
      )
      .all(place) as Row[];
    return rows.map((r) => this.fleetOf(r)!);
  }

  ofUnion(union: string): Fleet[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM fleets WHERE union_id = ? AND state = 'out' ORDER BY dep, id",
      )
      .all(union) as Row[];
    return rows.map((r) => this.fleetOf(r)!);
  }

  invited(union: string): string[] {
    const rows = this.db
      .prepare(
        'SELECT user_id FROM attack_union_invites WHERE union_id = ? ORDER BY rowid',
      )
      .all(union) as Row[];
    return rows.map((r) => r.user_id as string);
  }

  invitedTo(uid: string): string[] {
    const rows = this.db
      .prepare(
        'SELECT union_id FROM attack_union_invites WHERE user_id = ? ORDER BY rowid',
      )
      .all(uid) as Row[];
    return rows.map((r) => r.union_id as string);
  }

  invite(union: string, uid: string): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO attack_union_invites (union_id, user_id) VALUES (?, ?)',
      )
      .run(union, uid);
  }

  setUnion(id: string, union: string | null): void {
    this.db
      .prepare('UPDATE fleets SET union_id = ? WHERE id = ?')
      .run(union, id);
  }

  /**
   * Whether the table has its column `due` (#480, D4): the upgrade tests of
   * the migrations before it still save fleets. Known once it is there.
   */
  private hasDue(): boolean {
    this.dueColumn ||=
      this.db
        .prepare("SELECT 1 FROM pragma_table_info('fleets') WHERE name = 'due'")
        .pluck()
        .get() === 1;
    return this.dueColumn;
  }

  save(f: Fleet): void {
    const extra = extraColumns(f);
    const names = Object.keys(extra);
    const withDue = this.hasDue();
    // sql-constant: the extra column names are the fixed keys of extraColumns, `due` a fixed column.
    this.db
      .prepare(
        `INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet, to_g, to_s, to_p,
           mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state, recalled, fuel${withDue ? ', due' : ''}${names.map((k) => `, ${k}`).join('')})
         VALUES (@id, @owner, @from, @from_g, @from_s, @from_p, @to, @to_g, @to_s, @to_p,
           @mission, @cargo_m, @cargo_c, @cargo_d, @dep, @arr, @ret, @state, @recalled, @fuel${withDue ? ', @due' : ''}${names.map((k) => `, @${k}`).join('')})
         ON CONFLICT(id) DO UPDATE SET cargo_m = excluded.cargo_m, cargo_c = excluded.cargo_c,
           cargo_d = excluded.cargo_d, ret = excluded.ret, state = excluded.state, recalled = excluded.recalled${withDue ? ', due = excluded.due' : ''}`,
      )
      .run({
        id: f.id,
        owner: f.owner,
        from: f.from,
        from_g: f.fromC.g,
        from_s: f.fromC.s,
        from_p: f.fromC.p,
        to: f.to,
        to_g: f.toC.g,
        to_s: f.toC.s,
        to_p: f.toC.p,
        mission: f.mission,
        cargo_m: f.cargo.m,
        cargo_c: f.cargo.c,
        cargo_d: f.cargo.d,
        dep: f.dep,
        arr: f.arr,
        ret: f.ret,
        ...(withDue && { [DUE_COLUMN]: dueAt(f) }),
        state: f.state,
        recalled: f.recalled ? 1 : 0,
        fuel: f.fuel,
        ...extra,
      });
    this.db.prepare('DELETE FROM fleet_ships WHERE fleet_id = ?').run(f.id);
    const put = this.db.prepare('INSERT INTO fleet_ships VALUES (?, ?, ?)');
    for (const [k, n] of Object.entries(f.ships))
      if (n > 0) put.run(f.id, k, n);
  }

  pointHome(id: string): void {
    this.db
      .prepare(
        `UPDATE fleets SET to_planet = from_planet, to_g = from_g, to_s = from_s,
           to_p = from_p WHERE id = ?`,
      )
      .run(id);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM fleets WHERE id = ?').run(id);
  }

  deleteAll(): void {
    this.db.prepare('DELETE FROM fleets').run();
  }

  reroute(from: string, to: string, keep?: readonly string[]): void {
    this.db
      .prepare(
        `UPDATE fleets SET to_planet = ? WHERE to_planet = ? AND state IN ('out', 'hold')
         AND mission NOT IN (SELECT value FROM json_each(?))`,
      )
      .run(to, from, jsonOf(keep));
    this.db
      .prepare('UPDATE fleets SET from_planet = ? WHERE from_planet = ?')
      .run(to, from);
  }
}

/** The `fleets` repository on `Ctx`. */
export const repository = {
  key: 'fleets',
  make: (db: Db): Fleets => new SqliteFleets(db),
} as const satisfies RepositoryModule;

/** The fleets go with the round; so do the invitations to an attack union. */
export const roundReset = [
  { order: 40, clears: ['fleets'] },
  { order: 100, clears: ['attack_union_invites'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'fleets',
    handling: 'cascade',
    reason:
      'the fleets of the account; fleets of others to its planets turn home first (delete-account.ts)',
  },
  {
    table: 'fleet_ships',
    handling: 'cascade',
    reason: 'the ships of those fleets',
  },
  {
    table: 'attack_union_invites',
    handling: 'cascade',
    reason: 'the invitations of the account to attack unions',
  },
] satisfies readonly AccountDeletion[];
