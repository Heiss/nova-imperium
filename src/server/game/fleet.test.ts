import { describe, expect, it } from 'vitest';
import { inZone } from '../../test/time-zone.ts';
import { fieldsOf } from '../../core/fields.ts';
import { settle } from '../../core/settle.ts';
import type { AuditEntry } from '../audit.ts';
import { type TestCtx, addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { pickedShips, recall, send } from './fleet-actions.ts';
import { tick } from './arrival.ts';
import { runAction } from './dispatch.ts';
import { addMoon } from './moons.ts';
import { stateFor } from './state.ts';
import { fillEvenly, resolveCargo } from '../../core/cargo-fill.ts';
import { capacity } from '../../core/flight.ts';
import type { Resources } from '../../core/types.ts';

function setup() {
  const ctx = testCtx();
  // Auspex-Lehre 1 lets Anna spy (#175, Q1).
  const a = addUser(ctx, 'Anna', { research: { spy: 1 } });
  const b = addUser(ctx, 'Bert');
  addPlanet(ctx, a.id, {
    g: 1,
    s: 1,
    p: 5,
    ships: { lf: 10, sc: 2, probe: 3 },
    res: { m: 50000, c: 40000, d: 30000 },
  });
  // Bert has enough points (metal mine 15) not to be under noob protection.
  addPlanet(ctx, b.id, { g: 1, s: 2, p: 6, b: { metal: 15 } });
  return { ctx, a, b };
}

const go = (over = {}) => ({
  mission: 'attack',
  ships: { lf: 2 },
  to: { g: 1, s: 2, p: 6 },
  pct: 10,
  cargo: {},
  ...over,
});

describe('night protection for fleet orders', () => {
  inZone('Europe/Berlin');
  it('blocks a daytime launch that would arrive after midnight and allows a transport', () => {
    const { ctx, a } = setup();
    ctx.clock.t = Date.UTC(2026, 0, 11, 22, 59, 59);
    ctx.admin.putSettings([['roundNightProtectionOn', 1]]);
    const before = ctx.planets.home(a.id)!;
    expect(() => runAction(ctx, a.id, { ...go(), type: 'send' })).toThrow(
      'Nachtruhe von 00:00 bis 07:00 Uhr',
    );
    expect(ctx.fleets.all()).toEqual([]);
    expect(ctx.planets.home(a.id)).toEqual(before);
    runAction(ctx, a.id, { ...go({ mission: 'transport' }), type: 'send' });
    expect(ctx.fleets.all()).toMatchObject([{ mission: 'transport' }]);
  });

  it('allows a night launch that would arrive after the window ends', () => {
    const { ctx, a } = setup();
    ctx.clock.t = Date.UTC(2026, 0, 12, 5, 59, 59);
    ctx.admin.putSettings([['roundNightProtectionOn', 1]]);
    send(ctx, a, go());
    expect(ctx.fleets.all()[0]!.arr).toBeGreaterThanOrEqual(
      Date.UTC(2026, 0, 12, 6),
    );
  });

  it('leaves an attack in flight when protection is enabled', () => {
    const { ctx, a } = setup();
    ctx.clock.t = Date.UTC(2026, 0, 11, 22, 59, 59);
    send(ctx, a, go());
    const [attack] = ctx.fleets.all();
    ctx.admin.putSettings([['roundNightProtectionOn', 1]]);
    ctx.clock.t = attack!.arr;
    tick(ctx);
    expect(ctx.fleets.get(attack!.id)).toMatchObject({
      state: 'back',
      recalled: false,
    });
  });
});

describe('sending fleets', () => {
  it('ignores ships asked for with 0 or not on the planet, satellites too (#46)', () => {
    const { ctx, a } = setup();
    expect(() => send(ctx, a, go({ ships: { sat: 2 } }))).toThrow(
      'Keine Schiffe ausgewählt.',
    );
    send(ctx, a, go({ ships: { lf: 2, sc: 0, sat: 0, bs: 4 } }));
    expect(ctx.fleets.all()[0]!.ships).toEqual({ lf: 2 });
  });
  it('picks no more than the planet holds and leaves out what is no ship, also when the planet has some of it', () => {
    const { ctx } = setup();
    const home = ctx.planets.get('p1_1_5')!;
    home.ships.rl = 3;
    expect(pickedShips(home, { lf: 20, rl: 3, metal: 1, sc: 1 })).toEqual({
      lf: 10,
      sc: 1,
    });
  });
  it('takes ships, fuel and cargo and starts the flight', () => {
    const { ctx, a } = setup();
    expect(
      send(
        ctx,
        a,
        go({
          mission: 'transport',
          ships: { sc: 1 },
          cargo: { m: 1000, c: 2000, d: 500 },
        }),
      ),
    ).toBe('Flotte unterwegs nach [1:2:6].');
    const p = ctx.planets.home(a.id)!;
    expect(p.ships.sc).toBe(1);
    expect(p.res).toEqual({ m: 49000, c: 38000, d: 30000 - 500 - 4 });
    const f = ctx.fleets.all()[0]!;
    expect(f).toMatchObject({
      owner: a.id,
      from: 'p1_1_5',
      to: 'p1_2_6',
      mission: 'transport',
      ships: { sc: 1 },
      cargo: { m: 1000, c: 2000, d: 500 },
      state: 'out',
      recalled: false,
    });
    expect(f.arr - f.dep).toBe(
      Math.round(((3500 * Math.sqrt(27950 / 5000) + 10) / 5) * 1000),
    );
    expect(f.ret - f.dep).toBe(2 * (f.arr - f.dep));
  });
  it('limits ships and cargo to what is there', () => {
    const { ctx, a } = setup();
    send(ctx, a, go({ ships: { lf: 999, nope: 4, sc: -2, probe: 3 } }));
    expect(ctx.fleets.all()[0]!.ships).toEqual({ lf: 10, probe: 3 });
    // The cargo is limited to the stock first: 50,000 metal do not fit into 500.
    a.research = { computer: 1 };
    ctx.players.save(a);
    expect(() =>
      send(
        ctx,
        a,
        go({ mission: 'transport', ships: { sc: 1 }, cargo: { m: 1e9 } }),
      ),
    ).toThrow('Laderaum');
    expect(
      send(
        ctx,
        a,
        go({
          mission: 'transport',
          ships: { sc: 2 },
          cargo: { m: 3000, c: 3000, d: 1000 },
        }),
      ),
    ).toContain('unterwegs');
  });
  it('refuses wrong orders', () => {
    const { ctx, a, b } = setup();
    expect(() => send(ctx, a, go({ mission: 'unknown' }))).toThrow(
      'Unbekannter Auftrag.',
    );
    expect(() => send(ctx, a, go({ ships: {} }))).toThrow(
      'Keine Schiffe ausgewählt.',
    );
    expect(() => send(ctx, a, go({ ships: null }))).toThrow(
      'Keine Schiffe ausgewählt.',
    );
    expect(() => send(ctx, a, go({ to: { g: 2, s: 2, p: 2 } }))).toThrow(
      'keinen Planeten',
    );
    expect(() => send(ctx, a, go({ to: null }))).toThrow('keinen Planeten');
    expect(() => send(ctx, a, go({ to: { g: 1, s: 1, p: 5 } }))).toThrow(
      'dein eigener Planet',
    );
    expect(() =>
      send(ctx, a, go({ mission: 'spy', ships: { lf: 1, probe: 1 } })),
    ).toThrow('nur mit Spähschädeln');
    a.research = {};
    expect(() =>
      send(ctx, a, go({ mission: 'spy', ships: { probe: 1 } })),
    ).toThrow('Auspex-Erkundung erst ab Auspex-Lehre 1.');
    a.research = { spy: 1 };
    expect(() =>
      send(
        ctx,
        a,
        go({ mission: 'transport', ships: { lf: 1 }, cargo: { m: 51 } }),
      ),
    ).toThrow('Laderaum');
    const home = ctx.planets.home(a.id)!;
    home.ships.sat = 4;
    ctx.planets.save(home);
    expect(() => send(ctx, a, go({ ships: { lf: 1, sat: 2 } }))).toThrow(
      'Sonnenreliquiare können nicht fliegen.',
    );
    expect(ctx.planets.home(a.id)!.ships).toMatchObject({
      lf: 10,
      sat: 4,
    });
    expect(ctx.fleets.all()).toEqual([]);
    expect(() => send(ctx, a, go({ ships: { toString: 3 } }))).toThrow(
      'Keine Schiffe ausgewählt.',
    );
    addPlanet(ctx, a.id, { g: 1, s: 3, p: 3, created: 2e6 });
    expect(() => send(ctx, a, go({ to: { g: 1, s: 3, p: 3 } }))).toThrow(
      'Eigene Planeten',
    );
    void b;
  });
  it('needs deuterium for fuel and cargo', () => {
    const { ctx, a } = setup();
    const p = ctx.planets.home(a.id)!;
    p.res.d = 5;
    ctx.planets.save(p);
    expect(() => send(ctx, a, go())).toThrow('Nicht genug Promethium');
  });
  it('flies with exactly the Promethium for fuel and cargo', () => {
    const { ctx, a } = setup();
    const p = ctx.planets.home(a.id)!;
    p.res.d = 500 + 4;
    ctx.planets.save(p);
    const mission = { mission: 'transport', ships: { sc: 1 } };
    expect(() => send(ctx, a, go({ ...mission, cargo: { d: 501 } }))).toThrow(
      'Nicht genug Promethium',
    );
    expect(send(ctx, a, go({ ...mission, cargo: { d: 500 } }))).toContain(
      'unterwegs',
    );
    expect(ctx.planets.home(a.id)!.res.d).toBe(0);
  });
  it('respects the fleet slots', () => {
    const { ctx, a } = setup();
    // Missiles in flight take no slot (#54).
    const t = ctx.now();
    const home = ctx.planets.home(a.id)!;
    ctx.fleets.save({
      id: 'm1',
      owner: a.id,
      from: home.id,
      fromC: { g: home.g, s: home.s, p: home.p },
      to: home.id,
      toC: { g: home.g, s: home.s, p: home.p },
      mission: 'missile',
      ships: { ipm: 1 },
      cargo: { m: 0, c: 0, d: 0 },
      dep: t,
      arr: t + 1e9,
      ret: t + 1e9,
      state: 'out',
      recalled: false,
      fuel: 0,
    });
    send(ctx, a, go());
    expect(() => send(ctx, a, go())).toThrow('Alle Flottenslots belegt.');
    a.research = { computer: 1 };
    ctx.players.save(a);
    expect(send(ctx, a, go())).toContain('unterwegs');
  });
  it('protects small players but allows transports to them', () => {
    const { ctx, a, b } = setup();
    const p = ctx.planets.home(a.id)!;
    p.b = { metal: 30 };
    ctx.planets.save(p);
    expect(() => send(ctx, a, go())).toThrow('Noobschutz');
    expect(send(ctx, a, go({ mission: 'transport' }))).toContain('unterwegs');
    void b;
  });
});

describe('recall', () => {
  it('turns the fleet around; the way back takes as long as the way out so far', () => {
    const { ctx, a } = setup();
    send(ctx, a, go());
    const f = ctx.fleets.all()[0]!;
    ctx.clock.t += 1000;
    expect(recall(ctx, a, { id: f.id })).toBe('Flotte zurückgerufen.');
    expect(ctx.fleets.get(f.id)).toMatchObject({
      state: 'back',
      ret: ctx.now() + 1000,
      recalled: true,
    });
    expect(() => recall(ctx, a, { id: f.id })).toThrow(
      'Rückruf nicht mehr möglich.',
    );
  });
  it('tells the audit entry which fleet came back from where and when', () => {
    const { ctx, a } = setup();
    send(ctx, a, go());
    const f = ctx.fleets.all()[0]!;
    ctx.clock.t += 1000;
    const event = {} as AuditEntry;
    recall(ctx, a, { id: f.id }, event);
    expect(event.detail).toEqual({
      fleet: f.id,
      planet: 'p1_1_5',
      due: ctx.now() + 1000,
    });
  });
  it('is refused for foreign, unknown or arrived fleets', () => {
    const { ctx, a, b } = setup();
    send(ctx, a, go());
    const f = ctx.fleets.all()[0]!;
    expect(() => recall(ctx, b, { id: f.id })).toThrow('Rückruf');
    expect(() => recall(ctx, a, { id: 'x' })).toThrow('Rückruf');
    ctx.clock.t = f.arr;
    expect(() => recall(ctx, a, { id: f.id })).toThrow('Rückruf');
  });
});

describe('colonization', () => {
  const to = { g: 1, s: 1, p: 6 };
  const mission = go({
    mission: 'colonize',
    ships: { colony: 1, sc: 1 },
    to,
    cargo: { m: 400 },
  });
  const colonyId = 'p1_1_6';

  it('builds a colony ship, settles a new world and returns its escort', () => {
    const { ctx, a, b } = setup();
    const home = ctx.planets.home(a.id)!;
    home.b.yard = 4;
    ctx.planets.save(home);
    expect(() =>
      runAction(ctx, a.id, { type: 'order', key: 'colony', n: 1 }),
    ).toThrow('Das Wissen ist noch verschlossen.');
    a.research.impulse = 3;
    ctx.players.save(a);
    runAction(ctx, a.id, { type: 'order', key: 'colony', n: 1 });
    ctx.clock.t += ctx.planets.get(home.id)!.sq[0]!.unit;
    runAction(ctx, a.id, { ...mission, type: 'send' });
    const fleet = ctx.fleets.all()[0]!;
    expect(fleet.ships).toEqual({ colony: 1, sc: 1 });
    ctx.clock.t = fleet.arr;
    tick(ctx);
    expect(ctx.planets.get(colonyId)).toMatchObject({
      owner: a.id,
      res: { m: 400, c: 0, d: 0 },
      created: fleet.arr,
      unlimited: false,
    });
    // Fields at random in the range of position 6: 146 to 242 (#51).
    const fields = fieldsOf(ctx.planets.get(colonyId)!.diameter);
    expect(fields).toBeGreaterThanOrEqual(146);
    expect(fields).toBeLessThanOrEqual(242);
    expect(ctx.fleets.get(fleet.id)).toMatchObject({
      state: 'back',
      ships: { sc: 1 },
      cargo: { m: 0, c: 0, d: 0 },
    });
    expect(stateFor(ctx, a, colonyId).planet).toMatchObject({ id: colonyId });
    expect(stateFor(ctx, b, colonyId).planet).toMatchObject({ owner: b.id });
    // The labs of all own planets come along for the research network (#49).
    expect(stateFor(ctx, a, colonyId).labs).toEqual([
      { id: home.id, lab: 0, upgrading: false },
      { id: colonyId, lab: 0, upgrading: false },
    ]);
    expect(stateFor(ctx, b, colonyId).labs).toEqual([
      { id: ctx.planets.home(b.id)!.id, lab: 0, upgrading: false },
    ]);
    expect(() =>
      runAction(ctx, b.id, {
        type: 'rename',
        planet: colonyId,
        name: 'wrong owner',
      }),
    ).toThrow('Zugriff');
    runAction(ctx, a.id, { type: 'rename', planet: colonyId, name: 'Nova' });
    expect(ctx.planets.get(colonyId)?.name).toBe('Nova');
    expect(ctx.planets.home(a.id)?.id).toBe(home.id);
    ctx.clock.t = fleet.ret;
    tick(ctx);
    expect(ctx.planets.get(home.id)?.ships).toMatchObject({ sc: 2 });
    expect(ctx.planets.get(home.id)?.ships.colony).toBeUndefined();
  });

  it('rejects invalid launches and returns ships and cargo if another fleet arrives first', () => {
    const { ctx, a, b } = setup();
    expect(() => send(ctx, a, mission)).toThrow('Kolonistenarche');
    const home = ctx.planets.home(a.id)!;
    home.ships.colony = 1;
    ctx.planets.save(home);
    const other = ctx.planets.home(b.id)!;
    other.ships.colony = 1;
    ctx.planets.save(other);
    expect(() => send(ctx, a, { ...mission, to: other })).toThrow('besetzt');
    send(ctx, a, mission);
    send(ctx, b, mission);
    const [first, second] = ctx.fleets.all().sort((x, y) => x.arr - y.arr);
    expect(first?.owner).toBe(a.id);
    ctx.clock.t = second!.arr;
    tick(ctx);
    expect(ctx.planets.get(colonyId)?.owner).toBe(a.id);
    expect(ctx.fleets.get(second!.id)).toMatchObject({
      state: 'back',
      ships: { colony: 1 },
      cargo: { m: 400 },
    });
    ctx.clock.t = second!.ret;
    tick(ctx);
    expect(ctx.planets.get(other.id)?.ships.colony).toBe(1);
    expect(ctx.fleets.get(second!.id)).toBeNull();
  });
});

describe('deploy (#129)', () => {
  const colonyAt = { g: 1, s: 1, p: 7 };
  const colonyId = 'p1_1_7';
  const order = (over = {}) =>
    go({
      mission: 'deploy',
      ships: { lf: 2, sc: 1 },
      to: colonyAt,
      cargo: { m: 1000, c: 500, d: 200 },
      ...over,
    });

  function withColony() {
    const s = setup();
    addPlanet(s.ctx, s.a.id, {
      ...colonyAt,
      name: 'Kolonie',
      created: 2e6,
      res: { m: 10, c: 20, d: 30 },
    });
    return s;
  }

  /** The stock of a planet at time t without any fleet. */
  const stockAt = (ctx: TestCtx, id: string, t: number) =>
    settle(ctx.planets.get(id)!, t, ctx.admin.universe(), {
      research: {},
      rq: null,
    }).res;

  it('flies only to another own planet', () => {
    const { ctx, a } = withColony();
    expect(() => send(ctx, a, order({ to: { g: 1, s: 2, p: 6 } }))).toThrow(
      'Verlegung nur zu einem eigenen Planeten.',
    );
    expect(() => send(ctx, a, order({ to: { g: 1, s: 1, p: 5 } }))).toThrow(
      'Das ist dein eigener Planet.',
    );
    expect(() => send(ctx, a, order({ to: { g: 1, s: 1, p: 9 } }))).toThrow(
      'An dieser Position gibt es keinen Planeten.',
    );
    expect(() => send(ctx, a, order({ cargo: { m: 50000 } }))).toThrow(
      'Nicht genug Laderaum.',
    );
    expect(ctx.fleets.all()).toEqual([]);
  });

  it('is not stopped by the noob protection of the attack rules', () => {
    const { ctx, a } = withColony();
    const home = ctx.planets.home(a.id)!;
    home.b = { metal: 30 };
    ctx.planets.save(home);
    expect(send(ctx, a, order())).toBe('Flotte unterwegs nach [1:1:7].');
  });

  it('keeps ships and cargo at the target with half the fuel, and ends the flight', () => {
    const { ctx, a } = withColony();
    // 1,010 away at full speed: 2 lf and 1 sc burn 7, half rounded down is 3.
    expect(runAction(ctx, a.id, { ...order(), type: 'send' })).toBe(
      'Flotte unterwegs nach [1:1:7].',
    );
    const f = ctx.fleets.all()[0]!;
    expect(f).toMatchObject({
      mission: 'deploy',
      to: colonyId,
      ships: { lf: 2, sc: 1 },
      cargo: { m: 1000, c: 500, d: 200 },
      fuel: 7,
      state: 'out',
    });
    const home = ctx.planets.home(a.id)!;
    expect(home.ships).toEqual({ lf: 8, sc: 1, probe: 3 });
    expect(home.res).toEqual({ m: 49000, c: 39500, d: 30000 - 200 - 7 });
    // The flight takes a fleet slot until it arrives.
    expect(() => send(ctx, a, order())).toThrow('Alle Flottenslots belegt.');
    const before = stockAt(ctx, colonyId, f.arr);
    ctx.clock.t = f.arr;
    tick(ctx);
    expect(ctx.fleets.all()).toEqual([]);
    const colony = ctx.planets.get(colonyId)!;
    expect(colony.ships).toEqual({ lf: 2, sc: 1 });
    expect(colony.res).toEqual({
      m: before.m + 1000,
      c: before.c + 500,
      d: before.d + 200 + 3,
    });
    expect(ctx.reports.ofPlayer(a.id)[0]).toMatchObject({
      title: 'Verlegung erreicht [1:1:7]',
      text: 'Deine Flotte bleibt auf Kolonie [1:1:7] und liefert Adamant 1.000 · Psikristall 500 · Promethium 203, davon 3 übriger Treibstoff.',
    });
    // Nothing comes back home, and the slot is free again.
    ctx.clock.t = f.ret;
    tick(ctx);
    expect(ctx.planets.home(a.id)!.ships).toEqual({
      lf: 8,
      sc: 1,
      probe: 3,
    });
    expect(send(ctx, a, order({ ships: { lf: 1 }, cargo: {} }))).toContain(
      'unterwegs',
    );
  });

  it('a recall brings ships and cargo back to the start planet; the fuel stays burnt', () => {
    const { ctx, a } = withColony();
    send(ctx, a, order());
    const f = ctx.fleets.all()[0]!;
    const colony = ctx.planets.get(colonyId)!;
    ctx.clock.t += 1000;
    expect(recall(ctx, a, { id: f.id })).toBe('Flotte zurückgerufen.');
    const ret = ctx.fleets.get(f.id)!.ret;
    const before = stockAt(ctx, 'p1_1_5', ret);
    ctx.clock.t = ret;
    tick(ctx);
    expect(ctx.fleets.all()).toEqual([]);
    const home = ctx.planets.home(a.id)!;
    expect(home.ships).toEqual({ lf: 10, sc: 2, probe: 3 });
    expect(home.res).toEqual({
      m: before.m + 1000,
      c: before.c + 500,
      d: before.d + 200,
    });
    expect(ctx.planets.get(colonyId)).toEqual(colony);
    expect(ctx.reports.ofPlayer(a.id)[0]).toMatchObject({
      title: 'Rückkehr zu Planet u_Anna [1:1:5]',
      text: 'Deine Flotte ist zurück und bringt Adamant 1.000 · Psikristall 500 · Promethium 200 mit.',
    });
  });
});

describe('Trümmerfelder in the state (#45)', () => {
  it('shows every player every field, with its place and amounts', () => {
    const { ctx, a, b } = setup();
    ctx.debris.add({ g: 1, s: 2, p: 6 }, { m: 1800, c: 600.5 });
    ctx.debris.add({ g: 2, s: 1, p: 1 }, { m: 0, c: 300 });
    const fields = [
      { id: 'd1_2_6', g: 1, s: 2, p: 6, m: 1800, c: 600.5 },
      { id: 'd2_1_1', g: 2, s: 1, p: 1, m: 0, c: 300 },
    ];
    expect(stateFor(ctx, a).debris).toEqual(fields);
    expect(stateFor(ctx, b).debris).toEqual(fields);
  });

  it('shows a Bergung to its owner only, not to the player at the position', () => {
    const { ctx, a, b } = setup();
    ctx.debris.add({ g: 1, s: 2, p: 6 }, { m: 1800, c: 600 });
    const home = ctx.planets.home(a.id)!;
    ctx.planets.save({ ...home, ships: { recycler: 1 } });
    send(ctx, a, {
      planet: home.id,
      ships: { recycler: 1 },
      to: { g: 1, s: 2, p: 6 },
      mission: 'harvest',
      pct: 10,
    });
    expect(stateFor(ctx, b).fleets).toEqual([]);
    expect(stateFor(ctx, a).fleets).toMatchObject([{ to: 'd1_2_6' }]);
  });
});

describe('moons as targets and starts (#53)', () => {
  /** Bert's moon at his planet [1:2:6], with stock. */
  function withMoon() {
    const s = setup();
    const moon = addMoon(s.ctx, s.ctx.planets.get('p1_2_6')!, 5, 0);
    s.ctx.planets.save({ ...moon, res: { m: 900, c: 600, d: 300 } });
    return { ...s, moon: s.ctx.planets.get(moon.id)! };
  }
  const toMoon = (over = {}) =>
    go({ to: { g: 1, s: 2, p: 6, kind: 'moon' }, ...over });

  it('flies to the moon of the position for attack, transport and espionage', () => {
    for (const [mission, ships] of [
      ['attack', { lf: 2 }],
      ['transport', { sc: 1 }],
      ['spy', { probe: 1 }],
    ] as const) {
      const { ctx, a } = withMoon();
      expect(send(ctx, a, toMoon({ mission, ships }))).toBe(
        'Flotte unterwegs nach [1:2:6].',
      );
      expect(ctx.fleets.all()[0]).toMatchObject({
        to: 'm1_2_6',
        toC: { g: 1, s: 2, p: 6 },
        mission,
      });
    }
  });

  it('refuses a moon that is not there, and colonization and Bergung of a moon', () => {
    const { ctx, a } = setup();
    expect(() => send(ctx, a, toMoon())).toThrow(
      'An dieser Position gibt es keinen Mond.',
    );
    const home = ctx.planets.home(a.id)!;
    ctx.planets.save({
      ...home,
      ships: { ...home.ships, colony: 1, recycler: 1 },
    });
    ctx.debris.add({ g: 1, s: 2, p: 6 }, { m: 100, c: 0 });
    for (const [mission, ships] of [
      ['colonize', { colony: 1 }],
      ['harvest', { recycler: 1 }],
    ] as const)
      expect(() => send(ctx, a, toMoon({ mission, ships }))).toThrow(
        'Ein Mond kann nicht das Ziel dieses Auftrags sein.',
      );
    expect(ctx.fleets.all()).toEqual([]);
  });

  it('flies to the planet when the target names no moon, also beside a moon', () => {
    const { ctx, a } = withMoon();
    a.research = { computer: 1 };
    send(ctx, a, go({ to: { g: 1, s: 2, p: 6, kind: 'planet' } }));
    send(ctx, a, go({ to: { g: 1, s: 2, p: 6, kind: 'nope' } }));
    expect(ctx.fleets.all().map((f) => f.to)).toEqual(['p1_2_6', 'p1_2_6']);
  });

  it('flies 5 from a planet to its own moon, with Verlegung, and back from it', () => {
    const { ctx, b, moon } = withMoon();
    const planet = ctx.planets.get('p1_2_6')!;
    ctx.planets.save({
      ...planet,
      ships: { sc: 2 },
      res: { m: 0, c: 0, d: 1000 },
    });
    expect(
      send(ctx, b, {
        planet: 'p1_2_6',
        mission: 'deploy',
        ships: { sc: 2 },
        to: { g: 1, s: 2, p: 6, kind: 'moon' },
        pct: 10,
        cargo: {},
      }),
    ).toBe('Flotte unterwegs nach [1:2:6].');
    const f = ctx.fleets.all()[0]!;
    expect(f).toMatchObject({ from: 'p1_2_6', to: moon.id });
    // The distance 5 of the same coordinates.
    expect(f.arr - f.dep).toBe(
      Math.round(((3500 * Math.sqrt(50 / 5000) + 10) / 5) * 1000),
    );
    ctx.clock.t = f.arr;
    tick(ctx);
    expect(ctx.planets.get(moon.id)!.ships).toEqual({ sc: 2 });
    expect(ctx.reports.ofPlayer(b.id)[0]!.text).toContain(
      'Deine Flotte bleibt auf Mond (Mond) [1:2:6]',
    );
    // From the moon back to the planet.
    send(ctx, b, {
      planet: moon.id,
      mission: 'deploy',
      ships: { sc: 2 },
      to: { g: 1, s: 2, p: 6 },
      pct: 10,
      cargo: {},
    });
    expect(ctx.fleets.all()[0]).toMatchObject({ from: moon.id, to: 'p1_2_6' });
  });

  it('spies on and supplies a moon, which shows as „<Name> (Mond)“', () => {
    const { ctx, a, b } = withMoon();
    a.research = { computer: 1, spy: 1 };
    send(ctx, a, toMoon({ mission: 'spy', ships: { probe: 1 } }));
    send(
      ctx,
      a,
      toMoon({ mission: 'transport', ships: { sc: 1 }, cargo: { m: 100 } }),
    );
    ctx.clock.t = Math.max(...ctx.fleets.all().map((f) => f.arr));
    tick(ctx);
    const titles = ctx.reports.ofPlayer(a.id).map((r) => r.title);
    expect(titles).toContain('Auspex-Bericht von Mond (Mond) [1:2:6]');
    const texts = ctx.reports.ofPlayer(b.id).map((r) => String(r.text));
    expect(
      texts.some((t) => t.includes('deines Planeten Mond (Mond) [1:2:6]')),
    ).toBe(true);
    expect(
      texts.some((t) => t.includes('erreicht Mond (Mond) [1:2:6] und liefert')),
    ).toBe(true);
    expect(ctx.planets.get('m1_2_6')!.res.m).toBe(1000);
  });

  it('comes home to a moon with „Rückkehr zu <Name> (Mond)“', () => {
    const { ctx, b, moon } = withMoon();
    ctx.planets.save({
      ...moon,
      ships: { lf: 1 },
      res: { m: 0, c: 0, d: 1000 },
    });
    send(ctx, b, {
      planet: moon.id,
      mission: 'transport',
      ships: { lf: 1 },
      to: { g: 1, s: 1, p: 5 },
      pct: 10,
      cargo: {},
    });
    const f = ctx.fleets.all()[0]!;
    ctx.clock.t = f.ret;
    tick(ctx);
    tick(ctx);
    expect(ctx.reports.ofPlayer(b.id).map((r) => r.title)).toContain(
      'Rückkehr zu Mond (Mond) [1:2:6]',
    );
    expect(ctx.planets.get(moon.id)!.ships).toEqual({ lf: 1 });
  });

  it('lists every moon in the galaxy of every player, with its kind', () => {
    const { ctx, a } = withMoon();
    expect(stateFor(ctx, a).galaxy).toContainEqual({
      id: 'm1_2_6',
      kind: 'moon',
      name: 'Mond',
      g: 1,
      s: 2,
      p: 6,
      temp: 50,
      owner: 'u_Bert',
    });
    expect(
      (stateFor(ctx, a).galaxy as { kind: string }[]).filter(
        (x) => x.kind === 'planet',
      ),
    ).toHaveLength(2);
  });
});

describe('sending a Mondbruch (#95)', () => {
  /**
   * Anna with Weltenbrecher and a moon of her own at her home; Bert with a
   * moon, Cleo with a moon and no points (noob protection), Dora with a
   * planet and no moon.
   */
  function world() {
    const ctx = testCtx();
    const a = addUser(ctx, 'Anna');
    const home = addPlanet(ctx, a.id, {
      g: 1,
      s: 1,
      p: 5,
      ships: { dstar: 2, sc: 1, lf: 4 },
      res: { m: 50000, c: 40000, d: 30000 },
    });
    addMoon(ctx, home, 5, 0);
    for (const [name, s, p, metal] of [
      ['Bert', 2, 6, 15],
      ['Cleo', 3, 7, 0],
      ['Dora', 4, 8, 15],
    ] as const) {
      // Research keeps all but Cleo out of the noob protection against the
      // Weltenbrecher of Anna.
      const u = addUser(
        ctx,
        name,
        name === 'Cleo' ? {} : { research: { energy: 14 } },
      );
      const planet = addPlanet(ctx, u.id, { g: 1, s, p, b: { metal } });
      if (name !== 'Dora') addMoon(ctx, planet, 5, 0);
    }
    return { ctx, a };
  }
  const order = (over = {}) =>
    go({
      mission: 'moonbreak',
      ships: { dstar: 2, sc: 1 },
      to: { g: 1, s: 2, p: 6, kind: 'moon' },
      ...over,
    });

  it('flies with the Weltenbrecher and the others to a foreign moon, with cargo and a way back', () => {
    const { ctx, a } = world();
    expect(send(ctx, a, order({ cargo: { m: 1000, c: 0, d: 0 } }))).toBe(
      'Flotte unterwegs nach [1:2:6].',
    );
    const f = ctx.fleets.all()[0]!;
    expect(f).toMatchObject({
      owner: a.id,
      from: 'p1_1_5',
      to: 'm1_2_6',
      mission: 'moonbreak',
      ships: { dstar: 2, sc: 1 },
      cargo: { m: 1000, c: 0, d: 0 },
      state: 'out',
      recalled: false,
    });
    expect(f.ret - f.dep).toBe(2 * (f.arr - f.dep));
    expect(ctx.planets.get('p1_1_5')!.ships).toMatchObject({ lf: 4 });
    expect(ctx.planets.get('p1_1_5')!.ships.dstar ?? 0).toBe(0);
  });

  it('refuses a fleet without a Weltenbrecher', () => {
    const { ctx, a } = world();
    expect(() => send(ctx, a, order({ ships: { sc: 1, lf: 2 } }))).toThrow(
      'Du brauchst einen Weltenbrecher.',
    );
    expect(ctx.fleets.all()).toEqual([]);
  });

  it('refuses a planet as the target, before it asks for the Weltenbrecher', () => {
    const { ctx, a } = world();
    const planet = { g: 1, s: 2, p: 6 };
    expect(() => send(ctx, a, order({ to: planet }))).toThrow(
      'Mondbruch nur gegen einen Mond.',
    );
    expect(() => send(ctx, a, order({ to: planet, ships: { sc: 1 } }))).toThrow(
      'Mondbruch nur gegen einen Mond.',
    );
    expect(ctx.fleets.all()).toEqual([]);
  });

  it('refuses a position without a moon, an own moon and a moon under noob protection', () => {
    const { ctx, a } = world();
    const moon = (s: number, p: number) => ({ g: 1, s, p, kind: 'moon' });
    expect(() => send(ctx, a, order({ to: moon(4, 8) }))).toThrow(
      'An dieser Position gibt es keinen Mond.',
    );
    expect(() => send(ctx, a, order({ to: moon(1, 5) }))).toThrow(
      'Eigene Planeten kann man nicht angreifen.',
    );
    expect(() => send(ctx, a, order({ to: moon(3, 7) }))).toThrow(
      'Dieser Spieler steht unter Noobschutz.',
    );
    expect(ctx.fleets.all()).toEqual([]);
    expect(ctx.planets.get('p1_1_5')!.ships).toEqual({
      dstar: 2,
      sc: 1,
      lf: 4,
    });
  });
});

describe('the „alles“ buttons at the launch (#407)', () => {
  /** Anna's planet with less of everything than the form showed. */
  function shrink(
    ctx: TestCtx,
    a: { id: string },
    res: Partial<Resources>,
  ): void {
    const p = ctx.planets.home(a.id)!;
    p.res = { ...p.res, ...res };
    ctx.planets.save(p);
  }
  const transport = (over = {}) =>
    go({ mission: 'transport', ships: { lf: 10, sc: 2 }, ...over });

  it('[U] checked first: typed numbers are cut to the stock for Adamant and Psikristall, refused for Promethium', () => {
    const { ctx, a } = setup();
    shrink(ctx, a, { m: 100, c: 100, d: 30000 });
    send(ctx, a, transport({ cargo: { m: 5000, c: 5000, d: 0 } }));
    expect(ctx.fleets.all()[0]!.cargo).toMatchObject({ m: 100, c: 100 });
    const { ctx: c2, a: a2 } = setup();
    shrink(c2, a2, { d: 100 });
    expect(() =>
      send(c2, a2, transport({ cargo: { m: 0, c: 0, d: 5000 } })),
    ).toThrow('Nicht genug Promethium für Treibstoff und Ladung.');
  });

  it('loads „alles (gleichmäßig)“ by the rule on the stock of the launch, not the numbers shown', () => {
    const { ctx, a } = setup();
    const room = capacity({ lf: 10, sc: 2 });
    // The form showed the even fill of a larger stock.
    const shown = { m: room / 3, c: room / 3, d: room / 3 };
    shrink(ctx, a, { m: 200, c: 30000, d: 30000 });
    expect(
      send(ctx, a, transport({ cargo: shown, cargoAll: 'even' })),
    ).toContain('unterwegs');
    const f = ctx.fleets.all()[0]!;
    const p = ctx.planets.home(a.id)!;
    const stock = { m: 200, c: 30000, d: 30000 - f.fuel };
    expect(f.cargo).toEqual(fillEvenly(stock, room));
    expect(f.cargo.m + f.cargo.c + f.cargo.d).toBe(room);
    expect(p.res.m).toBe(0);
  });

  it('loads the „alles“ of a field by the rule, after the typed fields, and does not refuse a smaller stock', () => {
    const { ctx, a } = setup();
    const room = capacity({ lf: 10, sc: 2 });
    shrink(ctx, a, { d: 500 });
    expect(
      send(
        ctx,
        a,
        transport({ cargo: { m: 100, c: 0, d: room - 100 }, cargoAll: ['d'] }),
      ),
    ).toContain('unterwegs');
    const f = ctx.fleets.all()[0]!;
    expect(f.cargo).toEqual({ m: 100, c: 0, d: 500 - f.fuel });
  });

  it('computes only the newest „alles“; an earlier one is a number, checked like a typed one (159b)', () => {
    const room = capacity({ lf: 10, sc: 2 });
    // The form showed Adamant 1000 from an earlier „alles“, then „alles“ under Psikristall.
    const shown = { m: 1000, c: room - 1000, d: 0 };
    const { ctx, a } = setup();
    shrink(ctx, a, { m: 500, c: 300 });
    send(ctx, a, transport({ cargo: shown, cargoAll: ['c'] }));
    // Adamant cut to the stock like a typed number; Psikristall by the rule.
    expect(ctx.fleets.all()[0]!.cargo).toEqual({ m: 500, c: 300, d: 0 });
    // The preview on the stock of the launch is what the launch loads.
    const { ctx: c2, a: a2 } = setup();
    const stock = { m: 50_000, c: 40_000 };
    shrink(c2, a2, stock);
    const preview = resolveCargo({ ...stock, d: 0 }, room, shown, ['c']);
    send(c2, a2, transport({ cargo: preview, cargoAll: ['c'] }));
    expect(c2.fleets.all()[0]!.cargo).toEqual(preview);
    // A list of two fields is no intent: the numbers count as typed.
    const { ctx: c3, a: a3 } = setup();
    send(
      c3,
      a3,
      transport({ cargo: { m: 10, c: 20, d: 0 }, cargoAll: ['m', 'c'] }),
    );
    expect(c3.fleets.all()[0]!.cargo).toEqual({ m: 10, c: 20, d: 0 });
  });

  it('computes the „alles“ field from a typed field over the stock as the launch takes it (CodeRabbit on #421)', () => {
    const room = capacity({ lf: 10, sc: 2 });
    const stock = { m: 500, c: 40_000, d: 0 };
    // Adamant typed over the stock; „alles“ under Psikristall.
    const typed = { m: 1000, c: 0, d: 0 };
    const preview = resolveCargo(stock, room, typed, ['c']);
    expect(preview).toEqual({ m: 1000, c: room - 500, d: 0 });
    const { ctx, a } = setup();
    shrink(ctx, a, { m: 500, c: 40_000 });
    send(ctx, a, transport({ cargo: typed, cargoAll: ['c'] }));
    // The launch cuts Adamant to its stock and loads the Psikristall shown.
    expect(ctx.fleets.all()[0]!.cargo).toEqual({ m: 500, c: preview.c, d: 0 });
  });

  it('ignores an intent it cannot read, and loads nothing for a mission without cargo', () => {
    const { ctx, a } = setup();
    send(ctx, a, transport({ cargo: { m: 10, c: 0, d: 0 }, cargoAll: 'all' }));
    expect(ctx.fleets.all()[0]!.cargo).toEqual({ m: 10, c: 0, d: 0 });
    const { ctx: c2, a: a2 } = setup();
    // An Auspex-Erkundung carries nothing.
    send(
      c2,
      a2,
      go({
        mission: 'spy',
        ships: { probe: 1 },
        cargo: { m: 10, c: 0, d: 0 },
        cargoAll: 'even',
      }),
    );
    expect(c2.fleets.all()[0]!.cargo).toEqual({ m: 0, c: 0, d: 0 });
  });

  it('loads nothing by an intent for a mission without cargo, even when its ships have room', () => {
    const { ctx, a } = setup();
    // An expedition carries nothing; two Frachtläufer have room for 10,000.
    const explorer = { ...a, research: { ...a.research, expo: 1 } };
    ctx.players.save(explorer);
    expect(
      send(
        ctx,
        explorer,
        go({
          mission: 'expedition',
          ships: { sc: 2 },
          to: { g: 1, s: 1, p: 16 },
          stay: 1,
          cargoAll: 'even',
        }),
      ),
    ).toContain('unterwegs');
    expect(capacity({ sc: 2 })).toBeGreaterThan(0);
    expect(ctx.fleets.all()[0]!.cargo).toEqual({ m: 0, c: 0, d: 0 });
  });
});
