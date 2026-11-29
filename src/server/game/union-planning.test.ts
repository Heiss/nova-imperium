import { describe, expect, it } from 'vitest';
import { distance, fleetSpeed, flightMs } from '../../core/flight.ts';
import {
  earliestUnionArrival,
  UNION_PLAN_SPEED,
  UNION_PLAN_TTL,
  type UnionDraft,
  type UnionPlanningView,
} from '../../core/union-planning.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { tick } from './arrival.ts';
import { runAction } from './dispatch.ts';
import { scorePass } from './scores.ts';
import { stateFor } from './state.ts';

const ANNA = 'u_Anna';
const BERT = 'u_Bert';
const DIRK = 'u_Dirk';
const BASE = 'p1_1_5';
const NEAR = 'p1_4_6';
const FAR = 'p1_1_6';
const TARGET = { g: 1, s: 4, p: 8, kind: 'planet' };

function setup(): TestCtx {
  const ctx = testCtx();
  for (const name of ['Anna', 'Bert', 'Dirk'])
    addUser(ctx, name, { research: { computer: 3 } });
  const stock = {
    ships: { lf: 20, bs: 10 },
    res: { m: 50000, c: 40000, d: 30000 },
  };
  addPlanet(ctx, ANNA, { ...stock, g: 1, s: 1, p: 5 });
  addPlanet(ctx, BERT, { ...stock, g: 1, s: 4, p: 6 });
  addPlanet(ctx, BERT, { ...stock, g: 1, s: 1, p: 6 });
  addPlanet(ctx, DIRK, { ...stock, g: 1, s: 4, p: 8 });
  ctx.guilds.create('g1', 'GLD', 'Gilde', '', ANNA);
  ctx.guilds.apply(BERT, 'g1');
  ctx.guilds.accept(BERT);
  return ctx;
}

function create(ctx: TestCtx): UnionDraft {
  runAction(ctx, ANNA, {
    type: 'createUnionDraft',
    planet: BASE,
    to: TARGET,
    ships: { lf: 4 },
  });
  return ctx.unions.drafts()[0]!;
}

function contribute(
  ctx: TestCtx,
  draft: UnionDraft,
  from: string,
  ships: Record<string, number>,
  contribution?: string,
) {
  return runAction(ctx, BERT, {
    type: 'saveUnionContribution',
    id: draft.id,
    from,
    ships,
    contribution,
  });
}

const viewFor = (ctx: TestCtx, id: string, from?: string) =>
  (
    stateFor(ctx, ctx.players.get(id)!, from) as {
      unionPlanning: UnionPlanningView;
    }
  ).unionPlanning;

const stock = (ctx: TestCtx, id: string) => ctx.planets.get(id)!;
const start = (ctx: TestCtx, id: string, arrival?: number) =>
  runAction(ctx, ANNA, { type: 'startUnionDraft', id, arrival });

describe('two-phase union planning', () => {
  it('keeps the founder and contributions on the ground, outside the defending and spendable stock', () => {
    const ctx = setup();
    const before = scorePass(ctx).total;
    const originalFuel = stock(ctx, BASE).res.d;
    const draft = create(ctx);
    expect(ctx.fleets.all()).toEqual([]);
    expect(stock(ctx, BASE).ships.lf).toBe(16);
    expect(stock(ctx, BASE).res.d).toBe(
      originalFuel - draft.contributions[0]!.fuel,
    );
    expect(scorePass(ctx).total).toEqual(before);
    expect(() => contribute(ctx, draft, NEAR, { lf: 4 })).toThrow(
      'gültige Einladung',
    );
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    expect(viewFor(ctx, BERT, NEAR).plans[0]?.id).toBe(draft.id);
    expect(viewFor(ctx, DIRK).plans).toEqual([]);

    contribute(ctx, draft, NEAR, { lf: 5 });
    contribute(ctx, draft, FAR, { bs: 3 });
    const updated = ctx.unions.draft(draft.id)!;
    expect(updated.contributions.map((c) => c.from)).toEqual([BASE, NEAR, FAR]);
    const near = updated.contributions.find((c) => c.from === NEAR)!;
    const reservedStock = stock(ctx, NEAR);
    expect(() => contribute(ctx, draft, NEAR, { lf: 21 }, near.id)).toThrow(
      'nicht verfügbar',
    );
    expect(stock(ctx, NEAR)).toEqual(reservedStock);
    expect(ctx.unions.draft(draft.id)).toEqual(updated);

    contribute(ctx, draft, NEAR, { lf: 2 }, near.id);
    const changed = ctx.unions
      .draft(draft.id)!
      .contributions.find((c) => c.id === near.id)!;
    expect(changed.ships).toEqual({ lf: 2 });
    expect(stock(ctx, NEAR).ships.lf).toBe(18);
    expect(stock(ctx, NEAR).res.d).toBe(
      reservedStock.res.d + near.fuel - changed.fuel,
    );
    runAction(ctx, BERT, {
      type: 'removeUnionContribution',
      id: draft.id,
      contribution: near.id,
    });
    expect(stock(ctx, NEAR).res.d).toBe(30_000);
    expect(stock(ctx, NEAR).ships.lf).toBe(20);
  });

  it('releases the ships and fuel once when a plan reaches 24 hours or is dissolved', () => {
    for (const expire of [true, false]) {
      const ctx = setup();
      const draft = create(ctx);
      runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
      contribute(ctx, draft, NEAR, { lf: 5 });
      if (expire) {
        expect(draft.expires).toBe(ctx.now() + UNION_PLAN_TTL);
        ctx.clock.t = draft.expires - 1;
        tick(ctx);
        expect(ctx.unions.draft(draft.id)).not.toBeNull();
        ctx.clock.t++;
        tick(ctx);
      } else runAction(ctx, ANNA, { type: 'cancelUnionDraft', id: draft.id });
      expect(ctx.unions.draft(draft.id)).toBeNull();
      tick(ctx);
      expect(stock(ctx, BASE).ships.lf).toBe(20);
      expect(stock(ctx, NEAR).ships.lf).toBe(20);
      expect(stock(ctx, BASE).res.d).toBe(30_000);
      expect(stock(ctx, NEAR).res.d).toBe(30_000);
    }
  });

  it('validates the requested time again after a slower contribution is added', () => {
    const ctx = setup();
    const draft = create(ctx);
    const first = viewFor(ctx, ANNA).plans[0]!.longest!;
    const desired = earliestUnionArrival(ctx.now(), first);
    runAction(ctx, ANNA, {
      type: 'setUnionArrival',
      id: draft.id,
      arrival: desired,
    });
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, FAR, { bs: 3 });
    const view = viewFor(ctx, ANNA).plans[0]!;
    expect(view.longest).toBeGreaterThan(first);
    expect(() => start(ctx, draft.id)).toThrow('Früheste gemeinsame Ankunft');
    expect(ctx.fleets.all()).toEqual([]);
    const adjusted = earliestUnionArrival(ctx.now(), view.longest!);
    start(ctx, draft.id, adjusted);
    expect(ctx.unions.get(draft.id)?.arr).toBe(adjusted);
    expect(() => contribute(ctx, draft, NEAR, { lf: 3 })).toThrow('nicht mehr');
  });

  it('synchronizes different departures without a date when timing is disabled and spends the booked fuel only once', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    expect(() =>
      runAction(ctx, ANNA, {
        type: 'setUnionArrival',
        id: draft.id,
        arrival: ctx.now() + 60_000,
      }),
    ).toThrow('ausgeschaltet');
    const duration = flightMs(
      distance(stock(ctx, BASE), TARGET),
      fleetSpeed({ lf: 4 }, ctx.players.get(ANNA)!),
      UNION_PLAN_SPEED,
      ctx.admin.universe(),
    );
    const expected = ctx.now() + duration;
    const fuel = stock(ctx, NEAR).res.d;
    start(ctx, draft.id, ctx.now());
    expect(ctx.fleets.ofUnion(draft.id)).toHaveLength(1);
    const pending = ctx.unions.draft(draft.id)!.contributions[0]!;
    expect(pending.dep).toBeGreaterThan(ctx.now());
    ctx.clock.t = pending.dep!;
    tick(ctx);
    const fleet = ctx.fleets.ofUnion(draft.id);
    expect(fleet).toHaveLength(2);
    expect(fleet.every((f) => f.arr === expected)).toBe(true);
    expect(stock(ctx, NEAR).res.d).toBe(fuel);
    expect(viewFor(ctx, BERT, NEAR).plans[0]?.contributions).toHaveLength(2);
  });
});

describe('recovering the event clock', () => {
  it('keeps a reservation through older fleet events even when expiry and arrival are caught up in the same tick', () => {
    const ctx = setup();
    const draft = create(ctx);
    const p = stock(ctx, BASE);
    const ret = draft.expires - 1;
    ctx.fleets.save({
      id: 'older-return',
      owner: ANNA,
      from: BASE,
      fromC: p,
      to: 'p1_4_8',
      toC: TARGET,
      mission: 'transport',
      ships: { lf: 1 },
      cargo: { m: 0, c: 0, d: 0 },
      dep: ret - 200_000,
      arr: ret - 100_000,
      ret,
      state: 'back',
      recalled: false,
      fuel: 1,
    });
    const stockDuringReturn: number[] = [];
    const reports = Object.create(ctx.reports, {
      add: {
        value: (...args: Parameters<typeof ctx.reports.add>) => {
          if (args[1].title.startsWith('Rückkehr'))
            stockDuringReturn.push(stock(ctx, BASE).ships.lf!);
          ctx.reports.add(...args);
        },
      },
    }) as typeof ctx.reports;
    ctx.clock.t = draft.expires + 1000;
    tick({ ...ctx, reports });
    expect(stockDuringReturn).toEqual([17]);
    expect(stock(ctx, BASE).ships.lf).toBe(21);
    expect(ctx.unions.draft(draft.id)).toBeNull();
  });

  it('returns the other fleets if a scheduled origin disappears after execution starts', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    const original = stock(ctx, FAR);
    start(ctx, draft.id);
    const pending = ctx.unions.draft(draft.id)!.contributions[0]!;
    ctx.planets.delete(NEAR);
    ctx.clock.t = pending.dep!;
    tick(ctx);
    expect(ctx.unions.draft(draft.id)).toBeNull();
    expect(ctx.unions.get(draft.id)).toBeNull();
    expect(ctx.fleets.get(draft.id)).toMatchObject({
      state: 'back',
      recalled: true,
    });
    expect(ctx.fleets.get(pending.id)).toBeNull();
    expect(stock(ctx, FAR).ships.lf).toBe(original.ships.lf! + 5);
    expect(stock(ctx, FAR).res.d).toBe(original.res.d);
  });

  it('catches up all departures before their one shared combat if the server was down', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    start(ctx, draft.id);
    const arrival = ctx.unions.get(draft.id)!.arr;
    expect(ctx.fleets.ofUnion(draft.id)).toHaveLength(1);
    ctx.clock.t = arrival;
    tick(ctx);
    expect(ctx.unions.get(draft.id)).toBeNull();
    for (const uid of [ANNA, BERT, DIRK]) {
      const reports = ctx.reports.ofPlayer(uid);
      expect(reports.filter((report) => report.type === 'battle')).toHaveLength(
        1,
      );
    }
  });
});

describe('planning permissions and capacity', () => {
  it('allows only the leader to set the time, send invitations, start, or dissolve', () => {
    const ctx = setup();
    const draft = create(ctx);
    for (const action of [
      'setUnionArrival',
      'startUnionDraft',
      'cancelUnionDraft',
      'inviteUnion',
    ]) {
      expect(() =>
        runAction(ctx, BERT, {
          type: action,
          id: draft.id,
          arrival: ctx.now() + 60_000,
          name: 'Dirk',
        }),
      ).toThrow('Nur der Anführer');
    }
    expect(ctx.unions.draft(draft.id)).toEqual(draft);
  });

  it('honors the feature switch, slot and union limits while retaining the original reservations', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionOn', 0]]);
    expect(() => create(ctx)).toThrow('abgeschaltet');
    ctx.admin.putSettings([
      ['roundUnionOn', 1],
      ['roundUnionFleets', 1],
    ]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    expect(() => contribute(ctx, draft, NEAR, { lf: 1 })).toThrow(
      'Flottenlimit',
    );
    ctx.admin.putSettings([['roundUnionFleets', 4]]);
    ctx.players.save({ ...ctx.players.get(BERT)!, research: {} });
    contribute(ctx, draft, NEAR, { lf: 1 });
    expect(() => contribute(ctx, draft, FAR, { lf: 1 })).toThrow(
      'Flottenslots',
    );
    expect(stock(ctx, FAR).ships.lf).toBe(20);
    expect(ctx.unions.draft(draft.id)!.contributions).toHaveLength(2);
  });
});
