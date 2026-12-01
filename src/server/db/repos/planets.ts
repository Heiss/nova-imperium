// Planets (#117): a planet with its buildings, ships, defense, production
// shares and queues. The children are written with their planet, always.
import type { Coords, Levels, Planet } from '../../../core/types.ts';
import { isShip } from '../../../core/catalog.ts';
import type { UsedSize } from '../../../core/universe.ts';
import type { Db } from '../database.ts';
import type {
  JumpGatesRow,
  PlanetBuildingsRow,
  PlanetProductionRow,
  PlanetsRow,
  PlanetUnitsRow,
  PositionLocksRow,
  ShipyardQueueRow,
} from '../schema.gen.ts';
import type { RepositoryModule } from './contract.ts';
import { columnMap, type ColumnMap, rowMap, upsert } from './column-map.ts';
import { allRows, buildQueueOf, getRow, levels } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

/** A position locked after its colony was given up, until `until` (#224, D2). */
interface PositionLock extends Coords {
  until: number;
}

export interface Planets {
  get(id: string): Planet | null;
  /** The home planet: the oldest planet of the player. */
  home(uid: string): Planet | null;
  /** The planets of a player, the oldest first. */
  ofOwner(uid: string): Planet[];
  /** All planets by their coordinates. */
  all(): Planet[];
  save(p: Planet): void;
  /**
   * When the Warp-Tor of a moon is ready again (#230): 0 when it never
   * cooled down. The time goes with the moon.
   */
  gateReady(id: string): number;
  /** Stores when the Warp-Tor of a moon is ready again (#230). */
  setGateReady(id: string, ready: number): void;
  /** Deletes a planet or moon with its buildings, units, shares and queues. */
  delete(id: string): void;
  /** Deletes every planet and every lock of a position (a new round). */
  deleteAll(): void;
  /** Locks a position for colonization until `until` (#224, D2). */
  lockPosition(c: Coords, until: number): void;
  /** When the lock of a position ends, or null without one; an ended lock is not removed. */
  positionLock(c: Coords): number | null;
  /** Every lock of a position that holds after `now`, by position (#224). */
  locks(now: number): PositionLock[];
  /** The largest galaxy, system and position in use. */
  usedSize(): UsedSize;
  /** Sets the time of the last activity (#229) of the places `ids`. */
  markActive(ids: readonly string[], at: number): void;
  /** The time of the last activity of every place that has one (#229). */
  activeTimes(): Record<string, number>;
  /** The time of the last activity of one place, or null without one (#175). */
  activeAt(id: string): number | null;
}

/** The children of a planet: rows of their own tables, written with it. */
type Children = 'b' | 'ships' | 'def' | 'sq' | 'pct';

/**
 * The table `planets` and a planet (#583): its place, its kind and its
 * creation stay as the insert wrote them; `active_at` is written by
 * `markActive` only.
 */
const PLANETS: ColumnMap<'planets', Planet, Omit<Planet, Children>> = columnMap(
  {
    table: 'planets',
    key: ['id'],
    write: {
      id: (p) => p.id,
      kind: (p) => p.kind,
      owner: (p) => p.owner,
      name: (p) => p.name,
      g: (p) => p.g,
      s: (p) => p.s,
      p: (p) => p.p,
      temp: (p) => p.temp,
      diameter: (p) => p.diameter,
      unlimited: (p) => (p.unlimited ? 1 : 0),
      res_m: (p) => p.res.m,
      res_c: (p) => p.res.c,
      res_d: (p) => p.res.d,
      t: (p) => p.t,
      created: (p) => p.created,
      sq_t: (p) => p.sqT,
      bq_key: (p) => p.bq?.key ?? null,
      bq_lvl: (p) => p.bq?.lvl ?? null,
      bq_start: (p) => p.bq?.start ?? null,
      bq_end: (p) => p.bq?.end ?? null,
      bq_cost_m: (p) => p.bq?.cost[0] ?? null,
      bq_cost_c: (p) => p.bq?.cost[1] ?? null,
      bq_cost_d: (p) => p.bq?.cost[2] ?? null,
      bq_back_m: (p) => p.bq?.back?.[0] ?? null,
      bq_back_c: (p) => p.bq?.back?.[1] ?? null,
      bq_back_d: (p) => p.bq?.back?.[2] ?? null,
    },
    kept: ['kind', 'g', 's', 'p', 'created'],
    elsewhere: ['active_at'],
    read: (r) => ({
      id: r.id,
      kind: r.kind,
      owner: r.owner,
      name: r.name,
      g: r.g,
      s: r.s,
      p: r.p,
      temp: r.temp,
      diameter: r.diameter,
      unlimited: r.unlimited === 1,
      res: { m: r.res_m, c: r.res_c, d: r.res_d },
      bq: buildQueueOf(r),
      sqT: r.sq_t,
      t: r.t,
      created: r.created,
    }),
  },
);

/** The table `jump_gates`: when the gate of a moon is ready again (#583). */
const JUMP_GATES = rowMap('jump_gates', ['moon_id'], ['moon_id', 'ready']);

/** The table `position_locks`: a place locked until a time (#224, #583). */
const POSITION_LOCKS = rowMap(
  'position_locks',
  ['g', 's', 'p'],
  ['g', 's', 'p', 'until'],
);

class SqlitePlanets implements Planets {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  private planetOf(r: PlanetsRow | undefined): Planet | null {
    if (!r) return null;
    const q = <R>(sql: string): R[] => allRows<R>(this.db.prepare(sql), r.id);
    const units = q<Pick<PlanetUnitsRow, 'kind' | 'key' | 'count'>>(
      'SELECT kind, key, count FROM planet_units WHERE planet_id = ?',
    );
    const unitsOf = (kind: string): Levels =>
      levels(
        units.filter((u) => u.kind === kind),
        'key',
        'count',
      );
    return {
      ...PLANETS.read!(r),
      b: levels(
        q<Pick<PlanetBuildingsRow, 'key' | 'level'>>(
          'SELECT key, level FROM planet_buildings WHERE planet_id = ?',
        ),
        'key',
        'level',
      ),
      ships: unitsOf('ship'),
      def: unitsOf('defense'),
      sq: q<Pick<ShipyardQueueRow, 'key' | 'n' | 'unit_ms'>>(
        'SELECT key, n, unit_ms FROM shipyard_queue WHERE planet_id = ? ORDER BY pos',
      ).map((x) => ({ key: x.key, n: x.n, unit: Math.ceil(x.unit_ms) })),
      pct: levels(
        q<Pick<PlanetProductionRow, 'key' | 'pct'>>(
          'SELECT key, pct FROM planet_production WHERE planet_id = ?',
        ),
        'key',
        'pct',
      ),
    };
  }

  get(id: string): Planet | null {
    return this.planetOf(
      getRow<PlanetsRow>(
        this.db.prepare('SELECT * FROM planets WHERE id = ?'),
        id,
      ),
    );
  }

  home(uid: string): Planet | null {
    return this.planetOf(
      getRow<PlanetsRow>(
        this.db.prepare(
          // A moon is never the home planet (#53).
          "SELECT * FROM planets WHERE owner = ? AND kind = 'planet' ORDER BY created, id LIMIT 1",
        ),
        uid,
      ),
    );
  }

  ofOwner(uid: string): Planet[] {
    const rows = allRows<PlanetsRow>(
      this.db.prepare(
        'SELECT * FROM planets WHERE owner = ? ORDER BY created, id',
      ),
      uid,
    );
    return rows.map((r) => this.planetOf(r)!);
  }

  all(): Planet[] {
    const rows = allRows<PlanetsRow>(
      this.db.prepare('SELECT * FROM planets ORDER BY g, s, p'),
    );
    return rows.map((r) => this.planetOf(r)!);
  }

  save(p: Planet): void {
    upsert(this.db, PLANETS, p);
    this.replaceChildren(p);
  }

  private replaceChildren(p: Planet): void {
    for (const t of [
      'planet_buildings',
      'planet_units',
      'planet_production',
      'shipyard_queue',
    ])
      this.db.prepare(`DELETE FROM ${t} WHERE planet_id = ?`).run(p.id);
    const b = this.db.prepare('INSERT INTO planet_buildings VALUES (?, ?, ?)');
    for (const [k, l] of Object.entries(p.b)) b.run(p.id, k, l);
    const u = this.db.prepare('INSERT INTO planet_units VALUES (?, ?, ?, ?)');
    for (const [k, n] of Object.entries({ ...p.ships, ...p.def }))
      if (n > 0) u.run(p.id, isShip(k) ? 'ship' : 'defense', k, n);
    const pr = this.db.prepare(
      'INSERT INTO planet_production VALUES (?, ?, ?)',
    );
    for (const [k, v] of Object.entries(p.pct)) pr.run(p.id, k, v);
    const sq = this.db.prepare(
      'INSERT INTO shipyard_queue VALUES (?, ?, ?, ?, ?)',
    );
    p.sq.forEach((q, i) => sq.run(p.id, i, q.key, q.n, q.unit));
  }

  gateReady(id: string): number {
    const r = getRow<Pick<JumpGatesRow, 'ready'>>(
      this.db.prepare('SELECT ready FROM jump_gates WHERE moon_id = ?'),
      id,
    );
    return r?.ready ?? 0;
  }

  setGateReady(id: string, ready: number): void {
    upsert(this.db, JUMP_GATES, { moon_id: id, ready });
  }

  delete(id: string): void {
    // The children go with the planet (ON DELETE CASCADE).
    this.db.prepare('DELETE FROM planets WHERE id = ?').run(id);
  }

  deleteAll(): void {
    this.db.prepare('DELETE FROM planets').run();
    this.db.prepare('DELETE FROM position_locks').run();
  }

  lockPosition(c: Coords, until: number): void {
    upsert(this.db, POSITION_LOCKS, { g: c.g, s: c.s, p: c.p, until });
  }

  locks(now: number): PositionLock[] {
    return this.db
      .prepare(
        'SELECT g, s, p, until FROM position_locks WHERE until > ? ORDER BY g, s, p',
      )
      .all(now) as PositionLock[];
  }

  positionLock(c: Coords): number | null {
    const r = getRow<Pick<PositionLocksRow, 'until'>>(
      this.db.prepare(
        'SELECT until FROM position_locks WHERE g = ? AND s = ? AND p = ?',
      ),
      c.g,
      c.s,
      c.p,
    );
    return r ? r.until : null;
  }

  markActive(ids: readonly string[], at: number): void {
    const put = this.db.prepare(
      'UPDATE planets SET active_at = ? WHERE id = ?',
    );
    for (const id of ids) put.run(at, id);
  }

  activeTimes(): Record<string, number> {
    const rows = allRows<Pick<PlanetsRow, 'id' | 'active_at'>>(
      this.db.prepare(
        'SELECT id, active_at FROM planets WHERE active_at IS NOT NULL',
      ),
    );
    return levels(rows, 'id', 'active_at');
  }

  activeAt(id: string): number | null {
    const r = getRow<Pick<PlanetsRow, 'active_at'>>(
      this.db.prepare('SELECT active_at FROM planets WHERE id = ?'),
      id,
    );
    return r?.active_at ?? null;
  }

  usedSize(): UsedSize {
    // An aggregate always has its row; MAX of an empty table is NULL.
    const r = getRow<Record<'g' | 's' | 'p', number | null>>(
      this.db.prepare(
        'SELECT MAX(g) AS g, MAX(s) AS s, MAX(p) AS p FROM planets',
      ),
    )!;
    return { g: r.g ?? 0, s: r.s ?? 0, p: r.p ?? 0 };
  }
}

/** The `planets` repository on `Ctx`. */
export const repository = {
  key: 'planets',
  make: (db: Db): Planets => new SqlitePlanets(db),
} as const satisfies RepositoryModule;

/** A new round starts without planets and without the locks of their places. */
export const roundReset = [
  { order: 10, clears: ['planets', 'position_locks'] },
] satisfies readonly RoundReset[];
