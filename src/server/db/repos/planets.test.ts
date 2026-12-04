import { describe, expect, it } from 'vitest';
import { placeId } from '../../../core/place.ts';
import { addPlanet, addUser, testCtx } from '../../test-helpers.ts';

/** What a place of the map carries: the coordinates, the owner, nothing of the parts. */
const SHOWN = ['id', 'kind', 'name', 'g', 's', 'p', 'temp', 'owner', 'created'];

describe('planets repository', () => {
  it('saves a planet with its buildings, units, shares and queues', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const p = addPlanet(ctx, 'u_Anna', {
      b: { metal: 3, lab: 1 },
      ships: { lf: 2, sc: 0 },
      def: { rl: 4, ll: 0 },
      pct: { metal: 50, solar: 100 },
      sq: [
        { key: 'lf', n: 2, unit: 1000.2 },
        { key: 'rl', n: 1, unit: 50 },
      ],
      sqT: 77,
      bq: { key: 'metal', lvl: 4, start: 1, end: 2, cost: [3, 4, 5] },
      res: { m: 1, c: 2, d: 3 },
      unlimited: true,
    });
    expect(ctx.planets.get(p.id)).toEqual({
      ...p,
      ships: { lf: 2 },
      def: { rl: 4 },
      sq: [{ ...p.sq[0], unit: 1001 }, p.sq[1]],
    });
    expect(
      ctx.db
        .prepare('SELECT kind, key, count FROM planet_units ORDER BY key')
        .all(),
    ).toEqual([
      { kind: 'ship', key: 'lf', count: 2 },
      { kind: 'defense', key: 'rl', count: 4 },
    ]);
    expect(ctx.planets.get('none')).toBeNull();
    // All planets read as each one does, in the same key order (#480, D2).
    expect(JSON.stringify(ctx.planets.all())).toBe(
      JSON.stringify([ctx.planets.get(p.id)]),
    );
    // The places carry the coordinates, the owner and the creation time, nothing of the parts.
    expect(ctx.planets.places()).toEqual([
      Object.fromEntries(
        Object.entries(p).filter(([name]) => SHOWN.includes(name)),
      ),
    ]);
  });

  it('replaces the parts of a planet on save', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const p = addPlanet(ctx, 'u_Anna', {
      b: { metal: 3 },
      ships: { lf: 2 },
      def: { rl: 4 },
      pct: { metal: 50 },
      sq: [{ key: 'lf', n: 2, unit: 10 }],
      sqT: 5,
      bq: { key: 'metal', lvl: 4, start: 1, end: 2, cost: [3, 4, 5] },
    });
    const next = {
      ...p,
      name: 'Neu',
      b: { lab: 1 },
      ships: {},
      def: {},
      pct: {},
      sq: [],
      sqT: null,
      bq: null,
      unlimited: false,
    };
    ctx.planets.save(next);
    expect(ctx.planets.get(p.id)).toEqual(next);
    expect(
      ctx.db.prepare('SELECT unlimited, bq_key FROM planets').get(),
    ).toEqual({ unlimited: 0, bq_key: null });
  });

  it('finds the home planet, the planets of a player and all planets', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addUser(ctx, 'Bert');
    expect(ctx.planets.home('u_Anna')).toBeNull();
    addPlanet(ctx, 'u_Anna', { g: 2, s: 7, p: 4, created: 5 });
    addPlanet(ctx, 'u_Anna', { g: 1, s: 30, p: 13, created: 9 });
    addPlanet(ctx, 'u_Anna', { g: 1, s: 2, p: 3, created: 5 });
    addPlanet(ctx, 'u_Bert', { g: 1, s: 1, p: 1, created: 1 });
    expect(ctx.planets.home('u_Anna')?.id).toBe('p1_2_3');
    expect(ctx.planets.ofOwner('u_Anna').map((p) => p.id)).toEqual([
      'p1_2_3',
      'p2_7_4',
      'p1_30_13',
    ]);
    expect(ctx.planets.all().map((p) => p.id)).toEqual([
      'p1_1_1',
      'p1_2_3',
      'p1_30_13',
      'p2_7_4',
    ]);
  });

  it('never takes a moon for the home planet, also an older one (#53)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna', {
      id: 'm1_2_3',
      kind: 'moon',
      g: 1,
      s: 2,
      p: 3,
      created: 1,
    });
    expect(ctx.planets.home('u_Anna')).toBeNull();
    addPlanet(ctx, 'u_Anna', { g: 1, s: 2, p: 3, created: 5 });
    expect(ctx.planets.home('u_Anna')?.id).toBe('p1_2_3');
    expect(ctx.planets.get('m1_2_3')?.kind).toBe('moon');
    expect(ctx.planets.ofOwner('u_Anna').map((p) => p.id)).toEqual([
      'm1_2_3',
      'p1_2_3',
    ]);
  });

  it('reports the used size and deletes all planets', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    expect(ctx.planets.usedSize()).toEqual({ g: 0, s: 0, p: 0 });
    addPlanet(ctx, 'u_Anna', { g: 2, s: 7, p: 4 });
    addPlanet(ctx, 'u_Anna', { g: 1, s: 30, p: 13 });
    expect(ctx.planets.usedSize()).toEqual({ g: 2, s: 30, p: 13 });
    ctx.planets.deleteAll();
    expect(ctx.planets.all()).toEqual([]);
    expect(
      ctx.db.prepare('SELECT COUNT(*) FROM planet_buildings').pluck().get(),
    ).toBe(0);
  });

  it('stores the kind of a place on insert, never on update (#119)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const p = addPlanet(ctx, 'u_Anna');
    expect(ctx.planets.get(p.id)?.kind).toBe('planet');
    // A moon at the same coordinates is another row with its own id.
    const moon = addPlanet(ctx, 'u_Anna', {
      id: placeId({ ...p, kind: 'moon' }),
      kind: 'moon',
      name: 'Mond',
    });
    expect(ctx.planets.get('m1_1_5')).toEqual(moon);
    // The kind of a place never changes once it is stored.
    ctx.planets.save({ ...p, kind: 'moon', name: 'Neu' });
    expect(ctx.planets.get(p.id)).toMatchObject({
      kind: 'planet',
      name: 'Neu',
    });
    expect(
      ctx.db.prepare('SELECT id, kind FROM planets ORDER BY id').all(),
    ).toEqual([
      { id: 'm1_1_5', kind: 'moon' },
      { id: 'p1_1_5', kind: 'planet' },
    ]);
    // Two places of the same kind at the same coordinates are refused.
    expect(() => addPlanet(ctx, 'u_Anna', { id: 'p_other' })).toThrow(
      'UNIQUE constraint failed: planets.g, planets.s, planets.p, planets.kind',
    );
  });

  it('keeps when the Warp-Tor of a moon is ready again, until the moon goes (#230)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const moon = addPlanet(ctx, 'u_Anna', { id: 'm1_1_5', kind: 'moon' });
    const other = addPlanet(ctx, 'u_Anna', {
      id: 'm1_1_6',
      kind: 'moon',
      p: 6,
    });
    expect(ctx.planets.gateReady(moon.id)).toBe(0);
    ctx.planets.setGateReady(moon.id, 5000);
    ctx.planets.setGateReady(other.id, 7000);
    expect(ctx.planets.gateReady(moon.id)).toBe(5000);
    ctx.planets.setGateReady(moon.id, 9000);
    expect(ctx.planets.gateReady(moon.id)).toBe(9000);
    expect(ctx.planets.gateReady(other.id)).toBe(7000);
    // Saving the moon keeps its gate time.
    ctx.planets.save({ ...moon, name: 'Neu' });
    expect(ctx.planets.gateReady(moon.id)).toBe(9000);
    // A removed moon (#95) takes it along; a new round all of them.
    ctx.db.prepare('DELETE FROM planets WHERE id = ?').run(moon.id);
    expect(ctx.planets.gateReady(moon.id)).toBe(0);
    expect(
      ctx.db.prepare('SELECT moon_id FROM jump_gates').pluck().all(),
    ).toEqual([other.id]);
    ctx.planets.deleteAll();
    expect(
      ctx.db.prepare('SELECT COUNT(*) FROM jump_gates').pluck().get(),
    ).toBe(0);
  });

  it('deletes one place with its parts and keeps the others (#224)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const p = addPlanet(ctx, 'u_Anna', {
      b: { metal: 3 },
      ships: { lf: 2 },
      pct: { metal: 50 },
      sq: [{ key: 'lf', n: 2, unit: 10 }],
    });
    const other = addPlanet(ctx, 'u_Anna', { p: 6, b: { metal: 1 } });
    const moon = addPlanet(ctx, 'u_Anna', {
      id: placeId({ ...p, kind: 'moon' }),
      kind: 'moon',
    });
    ctx.planets.delete(p.id);
    expect(ctx.planets.get(p.id)).toBeNull();
    expect(ctx.planets.all()).toEqual([moon, other]);
    for (const table of [
      'planet_buildings',
      'planet_units',
      'planet_production',
      'shipyard_queue',
    ])
      expect(
        ctx.db
          .prepare(`SELECT COUNT(*) FROM ${table} WHERE planet_id = ?`)
          .pluck()
          .get(p.id),
        table,
      ).toBe(0);
    expect(ctx.planets.get(other.id)).toEqual(other);
  });

  it('locks a position until a time, the newest lock wins, a new round forgets them (#224)', () => {
    const ctx = testCtx();
    const at = { g: 1, s: 2, p: 3 };
    expect(ctx.planets.positionLock(at)).toBeNull();
    ctx.planets.lockPosition(at, 500);
    expect(ctx.planets.positionLock(at)).toBe(500);
    for (const other of [
      { g: 2, s: 2, p: 3 },
      { g: 1, s: 3, p: 3 },
      { g: 1, s: 2, p: 4 },
    ])
      expect(ctx.planets.positionLock(other)).toBeNull();
    ctx.planets.lockPosition(at, 900);
    expect(ctx.planets.positionLock(at)).toBe(900);
    ctx.planets.lockPosition({ g: 2, s: 2, p: 3 }, 100);
    ctx.planets.lockPosition({ g: 1, s: 1, p: 9 }, 950);
    // The locks that hold after a time, by position.
    expect(ctx.planets.locks(99)).toEqual([
      { g: 1, s: 1, p: 9, until: 950 },
      { g: 1, s: 2, p: 3, until: 900 },
      { g: 2, s: 2, p: 3, until: 100 },
    ]);
    expect(ctx.planets.locks(100)).toHaveLength(2);
    expect(ctx.planets.locks(900)).toEqual([{ g: 1, s: 1, p: 9, until: 950 }]);
    ctx.planets.deleteAll();
    expect(ctx.planets.locks(0)).toEqual([]);
    expect(ctx.planets.positionLock(at)).toBeNull();
    expect(
      ctx.db.prepare('SELECT COUNT(*) FROM position_locks').pluck().get(),
    ).toBe(0);
  });

  it('keeps the last activity of a place apart from its save (#229)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna');
    addPlanet(ctx, 'u_Anna', { kind: 'moon', id: 'm1_1_5' });
    addPlanet(ctx, 'u_Anna', { p: 9 });
    expect(ctx.planets.activeTimes()).toEqual({});
    ctx.planets.markActive(['p1_1_5', 'm1_1_5'], 700);
    ctx.planets.markActive([], 800);
    expect(ctx.planets.activeTimes()).toEqual({ p1_1_5: 700, m1_1_5: 700 });
    ctx.planets.save({ ...ctx.planets.get('p1_1_5')!, name: 'Neu' });
    expect(ctx.planets.activeTimes()).toEqual({ p1_1_5: 700, m1_1_5: 700 });
    // A deleted place takes its activity with it.
    ctx.planets.deleteAll();
    expect(ctx.planets.activeTimes()).toEqual({});
  });

  it('deletes one place with its buildings, units, shares and queues (#95)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const p = addPlanet(ctx, 'u_Anna', { b: { metal: 1 }, ships: { lf: 1 } });
    const moon = addPlanet(ctx, 'u_Anna', {
      id: placeId({ ...p, kind: 'moon' }),
      kind: 'moon',
      b: { moonbase: 1 },
      ships: { sc: 2 },
      def: { rl: 3 },
      pct: { sat: 50 },
      sq: [{ key: 'rl', n: 1, unit: 10 }],
      sqT: 5,
    });
    ctx.planets.delete(moon.id);
    expect(ctx.planets.get(moon.id)).toBeNull();
    expect(ctx.planets.get(p.id)).toEqual(p);
    for (const table of [
      'planet_buildings',
      'planet_units',
      'planet_production',
      'shipyard_queue',
    ])
      expect(
        ctx.db.prepare(`SELECT DISTINCT planet_id FROM ${table}`).pluck().all(),
        table,
      ).toEqual(
        table === 'planet_buildings' || table === 'planet_units' ? [p.id] : [],
      );
    ctx.planets.delete('none');
    expect(ctx.planets.all()).toEqual([p]);
  });

  it('reads each of several planets with its own parts, all() as get() and places() as all() (#480, D2)', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    addUser(context, 'Bert');
    // The keys of the model are short; here they are named by their strings,
    // and the rows of a part are listed in an order that is not that of their keys.
    const made = (owner: string, spot: number[], parts: [string, unknown][]) =>
      addPlanet(context, owner, {
        ...Object.fromEntries(
          ['g', 's', 'p'].map((name, index) => [name, spot[index]]),
        ),
        ...Object.fromEntries(parts),
      });
    const rows = (...entries: [string, number][]) =>
      Object.fromEntries(entries);
    const queued = (which: string, count: number, unit: number) =>
      Object.fromEntries([
        ['key', which],
        ['n', count],
        ['unit', unit],
      ]);
    const first = made(
      'u_Anna',
      [1, 1, 1],
      [
        ['b', rows(['solar', 2], ['metal', 3], ['crystal', 1])],
        ['ships', rows(['sc', 2], ['lf', 1])],
        ['def', rows(['rl', 4], ['ll', 1])],
        ['pct', rows(['solar', 100], ['metal', 50])],
        ['sq', [queued('rl', 1, 50), queued('lf', 2, 1000)]],
      ],
    );
    // A planet without any row of a part.
    made('u_Anna', [1, 1, 2], []);
    made(
      'u_Bert',
      [1, 2, 1],
      [
        ['b', rows(['metal', 7])],
        ['ships', rows(['lf', 9], ['sc', 8])],
        ['pct', rows(['metal', 20], ['solar', 30])],
        ['sq', [...first.sq].reverse()],
      ],
    );
    // A moon at the coordinates of a planet, of the other owner.
    made(
      'u_Bert',
      [1, 1, 1],
      [
        ['id', placeId({ ...first, kind: 'moon' })],
        ['kind', 'moon'],
        ['b', rows(['crystal', 5], ['metal', 4])],
        ['def', rows(['ll', 3], ['rl', 2])],
      ],
    );
    const listed = context.planets.all();
    expect(listed).toHaveLength(4);
    // Each planet has the parts it was saved with, not those of another.
    for (const planet of listed)
      expect(planet).toEqual(context.planets.get(planet.id));
    expect(JSON.stringify(listed)).toBe(
      JSON.stringify(listed.map((planet) => context.planets.get(planet.id))),
    );
    const buildings = listed.map((planet) => JSON.stringify(planet.b));
    expect(new Set(buildings).size).toBe(buildings.length);
    expect(listed.map((planet) => Object.keys(planet.b).length)).toContain(0);
    expect(context.planets.places()).toEqual(
      listed.map((planet) =>
        Object.fromEntries(
          Object.entries(planet).filter(([name]) => SHOWN.includes(name)),
        ),
      ),
    );
  });
});
