import { describe, expect, it } from 'vitest';
import { distance, fleetSpeed, flightMs, fuelFor } from '../../core/flight.ts';
import { EVENT_KIND } from '../../core/round-events.ts';
import { productionOf } from '../../core/round-rewind-facts.ts';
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
import { closeActiveRound, ensureRound, ROUND_EVENT } from './round-archive.ts';
import { joinRound } from './round-events.ts';
import { scorePass } from './scores.ts';
import { stateFor } from './state.ts';

const ANNA = 'u_Anna';
const BERT = 'u_Bert';
const DIRK = 'u_Dirk';
const BASE = 'p1_1_5';
const NEAR = 'p1_4_6';
const FAR = 'p1_1_6';
const TARGET = { g: 1, s: 4, p: 8, kind: 'planet' } as const;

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

describe('scheduled union cancellation and launch guards', () => {
  it('lets only the leader cancel before any departure and releases both players’ reservations exactly once', () => {
    const ctx = setup();
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    const arrival = ctx.now() + 7 * UNION_PLAN_TTL;
    start(ctx, draft.id, arrival);
    expect(ctx.fleets.all()).toEqual([]);
    const fuel = stock(ctx, NEAR).res.d;
    const cancel = { type: 'cancelUnionDraft', id: draft.id };
    expect(() => runAction(ctx, BERT, cancel)).toThrow('Nur der Anführer');
    runAction(ctx, ANNA, cancel);
    expect(ctx.unions.get(draft.id)).toBeNull();
    expect(ctx.unions.draft(draft.id)).toBeNull();
    expect(() => runAction(ctx, ANNA, cancel)).toThrow('nicht mehr');
    ctx.clock.t = arrival;
    tick(ctx);
    expect(ctx.fleets.all()).toEqual([]);
    expect(stock(ctx, BASE).ships.lf).toBe(20);
    expect(stock(ctx, NEAR)).toMatchObject({
      ships: { lf: 20 },
      res: { d: fuel },
    });
    expect(() => runAction(ctx, BERT, { type: 'startVacation' })).not.toThrow();
  });

  it('recalls flying fleets and releases pending ships when the leader cancels mid-execution', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    start(ctx, draft.id);
    expect(ctx.fleets.ofUnion(draft.id)).toHaveLength(1);
    ctx.clock.t++;
    runAction(ctx, ANNA, { type: 'cancelUnionDraft', id: draft.id });
    expect(stock(ctx, NEAR).ships.lf).toBe(20);
    const recalled = ctx.fleets.get(draft.id)!;
    expect(recalled).toMatchObject({ state: 'back', recalled: true });
    expect(recalled.union).toBeUndefined();
    ctx.clock.t = recalled.ret;
    tick(ctx);
    expect(stock(ctx, BASE).ships.lf).toBe(20);
  });

  it.each(['Urlaubsmodus', 'Noobschutz', 'Nachtruhe'])(
    'cancels a deferred departure when %s applies before liftoff',
    (protection) => {
      const ctx = setup();
      const draft = create(ctx);
      const arrival = Date.UTC(2026, 10, 29, 1);
      start(ctx, draft.id, arrival);
      const pending = ctx.unions.draft(draft.id)!.contributions[0]!;
      const fuel = stock(ctx, BASE).res.d;
      if (protection === 'Urlaubsmodus')
        runAction(ctx, DIRK, { type: 'startVacation' });
      else if (protection === 'Noobschutz')
        ctx.planets.save({ ...stock(ctx, BASE), ships: { lf: 100_000 } });
      else ctx.admin.putSettings([['roundNightProtectionOn', 1]]);

      ctx.clock.t = pending.dep!;
      tick(ctx);
      expect(ctx.unions.get(draft.id)).toBeNull();
      expect(ctx.unions.draft(draft.id)).toBeNull();
      expect(ctx.fleets.all()).toEqual([]);
      expect(stock(ctx, BASE).res.d).toBe(fuel);
      expect(ctx.reports.ofPlayer(ANNA)[0]?.text).toContain(protection);
    },
  );
});

describe('union planning in the round history', () => {
  it('archives reserved contributions by owner alongside the landed and flying stocks', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    start(ctx, draft.id);
    ctx.tx(() => closeActiveRound(ctx));
    const final = (owner: string) => {
      const seat = ctx.rounds.seatOf(1, owner);
      return ctx.rounds
        .events(1, ROUND_EVENT.player)
        .find((e) => e.seat === seat)?.payload;
    };
    expect(final(ANNA)).toMatchObject({
      places: [{ ships: { lf: 16 } }],
      flying: { lf: 4 },
    });
    expect(final(ANNA)).not.toHaveProperty('reserved');
    expect(final(BERT)).toMatchObject({ flying: {}, reserved: { lf: 5 } });
  });

  it('journals production up to the logical expiry once and includes it in the Rewind', () => {
    const ctx = setup();
    ensureRound(ctx);
    ctx.planets.save({
      ...stock(ctx, BASE),
      b: { metal: 5, solar: 10 },
      res: { m: 0, c: 0, d: 1000 },
    });
    const seat = joinRound(ctx, ANNA, 'home')!;
    const draft = create(ctx);
    ctx.clock.t = draft.expires + 5000;
    tick(ctx);
    tick(ctx);
    const events = ctx.rounds.events(1, EVENT_KIND.unionPlanning);
    const metal = stock(ctx, BASE).res.m;
    expect(metal).toBeGreaterThan(0);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      at: draft.expires,
      seat: null,
      payload: {
        union: draft.id,
        prod: [
          { owner: seat, to: draft.expires, m: Math.round(metal * 100) / 100 },
        ],
        reports: [{ type: 'info', to: seat }],
      },
    });
    expect(productionOf(ctx.rounds.events(1), seat)).toMatchObject({
      m: Math.round(metal),
    });
  });
});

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
  it('processes a recalled fleet once when its return replaces an arrival at the same time', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    invite(ctx, draft.id, 'Bert');
    contribute(ctx, draft, NEAR, { lf: 4 });
    start(ctx, draft.id);
    const fleet = ctx.fleets.get(draft.id)!;
    // Put the pending departure exactly halfway through the leader’s flight.
    const arrival = fleet.arr + ((fleet.arr - fleet.dep) % 2);
    ctx.db
      .prepare('UPDATE fleets SET arr = ?, ret = ? WHERE id = ?')
      .run(arrival, arrival + (arrival - fleet.dep), fleet.id);
    const pending = ctx.unions.draft(draft.id)!;
    pending.contributions[0]!.dep = (arrival + fleet.dep) / 2;
    ctx.unions.saveDraft(pending);
    ctx.planets.delete(NEAR);
    ctx.clock.t = arrival;
    expect(tick(ctx)).toBe(2);
    expect(ctx.fleets.get(draft.id)).toBeNull();
    expect(
      ctx.reports.ofPlayer(ANNA).filter((r) => r.title.startsWith('Rückkehr')),
    ).toHaveLength(1);
    expect(stock(ctx, BASE).ships.lf).toBe(20);
  });

  it.each(['missing', 'changed owner'])(
    'turns back the launched fleets when the target is %s',
    (change) => {
      const ctx = setup();
      ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
      const draft = create(ctx);
      start(ctx, draft.id);
      const fleet = ctx.fleets.get(draft.id)!;
      const defended = stock(ctx, fleet.to);
      ctx.planets.delete(fleet.to);
      if (change === 'changed owner') {
        addUser(ctx, 'Cora');
        addPlanet(ctx, 'u_Cora', { ...TARGET, ships: defended.ships });
      }
      ctx.clock.t = fleet.arr;
      expect(tick(ctx)).toBe(1);
      expect(ctx.fleets.get(draft.id)?.state).toBe('back');
      expect(ctx.reports.ofPlayer(ANNA).map((r) => r.title)).toEqual([
        'Flotte kehrt um',
      ]);
      expect(ctx.reports.ofPlayer('u_Cora')).toEqual([]);
    },
  );
  it('queues a newly due return at its own time, after an older return following the shared battle', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const defended = stock(ctx, 'p1_4_8');
    addPlanet(ctx, DIRK, { s: 4, p: 9, ships: defended.ships });
    ctx.planets.save({ ...defended, ships: {} });
    const draft = create(ctx);
    runAction(ctx, ANNA, { type: 'inviteUnion', id: draft.id, name: 'Bert' });
    contribute(ctx, draft, NEAR, { lf: 5 });
    start(ctx, draft.id);
    const {
      arrival,
      contributions: [pending],
    } = ctx.unions.draft(draft.id)!;
    const olderReturn = arrival! + 1;
    const unionReturn = arrival! + (arrival! - pending!.dep!);
    ctx.fleets.save({
      id: 'older-return',
      owner: BERT,
      from: NEAR,
      fromC: stock(ctx, NEAR),
      to: defended.id,
      toC: TARGET,
      mission: 'transport',
      ships: { lf: 1 },
      cargo: { m: 0, c: 0, d: 0 },
      dep: olderReturn - 2000,
      arr: olderReturn - 1000,
      ret: olderReturn,
      state: 'back',
      recalled: false,
      fuel: 1,
    });
    ctx.clock.t = unionReturn + 1;
    expect(tick(ctx)).toBe(5);
    const returns = ctx.reports
      .ofPlayer(BERT)
      .filter((r) => r.title.startsWith('Rückkehr'));
    // The report store lists the newest write first.
    expect(returns.map((r) => r.time)).toEqual([unionReturn, olderReturn]);
    expect(stock(ctx, NEAR).ships.lf).toBe(21);
  });

  it.each([
    { offset: -1, duringReturn: 17 },
    { offset: 0, duringReturn: 21 },
  ])(
    'orders a return at expiry plus $offset ms and the release of reserved ships',
    ({ offset, duringReturn }) => {
      const ctx = setup();
      const draft = create(ctx);
      const p = stock(ctx, BASE);
      const ret = draft.expires + offset;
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
      expect(stockDuringReturn).toEqual([duringReturn]);
      expect(stock(ctx, BASE).ships.lf).toBe(21);
      expect(ctx.unions.draft(draft.id)).toBeNull();
    },
  );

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
const invite = (ctx: TestCtx, id: string, name: string) =>
  runAction(ctx, ANNA, { type: 'inviteUnion', id, name });

describe('validating union orders', () => {
  it.each([
    [{ planet: 1 }, 'Wähle einen gültigen Startort.'],
    [{ ships: null }, 'Wähle zuerst Schiffe aus.'],
    [{ ships: [4] }, 'Wähle zuerst Schiffe aus.'],
    [{ ships: 'lf' }, 'Wähle zuerst Schiffe aus.'],
    [{ ships: {} }, 'Wähle zuerst Schiffe aus.'],
    [
      { ships: { lf: 2, rl: 0 } },
      'Die gewählten Schiffe sind am Startort nicht verfügbar.',
    ],
    [
      { ships: { lf: 2, bs: 1.5 } },
      'Die gewählten Schiffe sind am Startort nicht verfügbar.',
    ],
    [
      { ships: { lf: 2, bs: -1 } },
      'Die gewählten Schiffe sind am Startort nicht verfügbar.',
    ],
    [
      { to: { ...TARGET, p: 9 } },
      'Für einen Verbandsangriff brauchst du ein besetztes Ziel.',
    ],
  ])('rejects invalid input %j without reserving ships', (over, message) => {
    const ctx = setup();
    const before = stock(ctx, BASE);
    expect(() =>
      runAction(ctx, ANNA, {
        type: 'createUnionDraft',
        planet: BASE,
        to: TARGET,
        ships: { lf: 4 },
        ...over,
      }),
    ).toThrow(message);
    expect(stock(ctx, BASE)).toEqual(before);
    expect(ctx.unions.drafts()).toEqual([]);
  });

  it('uses the selected moon and checks the exact fuel cost', () => {
    const ctx = setup();
    const moon = 'm1_4_8';
    addPlanet(ctx, DIRK, {
      ...TARGET,
      kind: 'moon',
      id: moon,
      ships: { lf: 20 },
    });
    const action = {
      type: 'createUnionDraft',
      to: { ...TARGET, kind: 'moon' },
      ships: { lf: 4, bs: 0 },
    };
    const p = stock(ctx, BASE);
    const fuel = fuelFor({ lf: 4 }, distance(p, TARGET), UNION_PLAN_SPEED);
    ctx.planets.save({ ...p, res: { ...p.res, d: fuel - 1 } });
    expect(() => runAction(ctx, ANNA, action)).toThrow('Zu wenig Promethium.');
    ctx.planets.save({ ...p, res: { ...p.res, d: fuel } });
    const answer = runAction(ctx, ANNA, action);
    const draft = ctx.unions.drafts()[0]!;
    expect(answer).toEqual({
      msg: 'Verband angelegt. Du kannst jetzt Spieler einladen.',
      data: { id: draft.id },
    });
    expect(draft).toMatchObject({
      to: moon,
      invited: [],
      contributions: [{ from: BASE, fuel }],
    });
    expect(stock(ctx, BASE).res.d).toBe(0);
  });

  it('rejects an order when the founder already holds the only fleet slot', () => {
    const ctx = setup();
    ctx.players.save({ ...ctx.players.get(ANNA)!, research: {} });
    create(ctx);
    expect(() => create(ctx)).toThrow('Alle Flottenslots sind belegt.');
  });

  it('checks the contributor, the original reservation and the chosen start planet', () => {
    const ctx = setup();
    const draft = create(ctx);
    invite(ctx, draft.id, 'Bert');
    expect(() => contribute(ctx, draft, NEAR, { lf: 5 }, draft.id)).toThrow(
      'Diesen Flottenbeitrag gibt es nicht.',
    );
    expect(() => contribute(ctx, draft, '', { lf: 5 })).toThrow(
      'Wähle einen gültigen Startort.',
    );
    expect(() =>
      contribute(ctx, draft, 1 as unknown as string, { lf: 5 }),
    ).toThrow('Wähle einen gültigen Startort.');
    expect(() =>
      runAction(ctx, ANNA, {
        type: 'removeUnionContribution',
        id: draft.id,
        contribution: draft.id,
      }),
    ).toThrow('Bearbeite die Anführerflotte oder löse den Verband auf.');
    expect(() =>
      runAction(ctx, BERT, {
        type: 'removeUnionContribution',
        id: draft.id,
        contribution: draft.id,
      }),
    ).toThrow('Diesen Flottenbeitrag gibt es nicht.');
    expect(contribute(ctx, draft, NEAR, { lf: 5 })).toMatch(
      /^Flotte hinzugefügt\. [\d.]+ Promethium abgebucht\.$/,
    );
    const contribution = ctx.unions.draft(draft.id)!.contributions[1]!;
    expect(contribute(ctx, draft, FAR, { lf: 5 }, contribution.id)).toBe(
      'Flottenbeitrag aktualisiert.',
    );
    expect(stock(ctx, NEAR).ships.lf).toBe(20);
    expect(stock(ctx, FAR).ships.lf).toBe(15);
    expect(
      runAction(ctx, BERT, {
        type: 'removeUnionContribution',
        id: draft.id,
        contribution: contribution.id,
      }),
    ).toBe(
      'Beitrag zurückgezogen. Schiffe und Treibstoff sind wieder verfügbar.',
    );
    expect(ctx.unions.draft(draft.id)!.contributions).toEqual(
      draft.contributions,
    );
    expect(stock(ctx, FAR).ships.lf).toBe(20);
  });

  it('lets an existing contributor add another fleet at the player limit', () => {
    const ctx = setup();
    const draft = create(ctx);
    invite(ctx, draft.id, 'Bert');
    ctx.admin.putSettings([['roundUnionPlayers', 1]]);
    expect(() => contribute(ctx, draft, NEAR, { lf: 1 })).toThrow(
      'Der Verband hat sein Spielerlimit erreicht.',
    );
    ctx.admin.putSettings([['roundUnionPlayers', 2]]);
    contribute(ctx, draft, NEAR, { lf: 1 });
    contribute(ctx, draft, FAR, { lf: 1 });
    expect(ctx.unions.draft(draft.id)?.contributions).toHaveLength(3);
    ctx.admin.putSettings([['roundUnionPlayers', 1]]);
    expect(() => start(ctx, draft.id)).toThrow(
      'Der Verband überschreitet die aktuellen Rundengrenzen.',
    );
    ctx.admin.putSettings([
      ['roundUnionPlayers', 2],
      ['roundUnionFleets', 2],
    ]);
    expect(() => start(ctx, draft.id)).toThrow(
      'Der Verband überschreitet die aktuellen Rundengrenzen.',
    );
    expect(ctx.fleets.ofUnion(draft.id)).toEqual([]);
  });

  it('accepts the exact earliest time and rejects invalid dates and night arrivals', () => {
    const ctx = setup();
    const date = Date.UTC(2026, 10, 30, 1);
    ctx.clock.t = date - 3 * 3_600_000;
    const draft = create(ctx);
    const setArrival = (arrival: unknown) =>
      runAction(ctx, ANNA, { type: 'setUnionArrival', id: draft.id, arrival });
    for (const value of [String(date), date + 0.5, 8_640_000_000_000_001])
      expect(() => setArrival(value)).toThrow(
        'Wähle Datum und Uhrzeit der gewünschten Ankunft.',
      );
    const earliest = ctx.now() + viewFor(ctx, ANNA).plans[0]!.longest!;
    expect(() => setArrival(earliest - 1)).toThrow(
      'Früheste gemeinsame Ankunft',
    );
    expect(setArrival(earliest)).toBe('Ankunftstermin gespeichert.');
    expect(ctx.unions.draft(draft.id)?.desired).toBe(earliest);
    ctx.admin.putSettings([['roundNightProtectionOn', 1]]);
    expect(() => start(ctx, draft.id, date)).toThrow('Nachtruhe');
    expect(ctx.unions.get(draft.id)).toBeNull();
  });
});

describe('union planning messages and visibility', () => {
  it('suggests eligible allies in order and sends an invitation only once', () => {
    const ctx = setup();
    for (const name of ['Zora', 'Adele']) {
      addUser(ctx, name);
      ctx.guilds.apply(`u_${name}`, 'g1');
      ctx.guilds.accept(`u_${name}`);
    }
    const draft = create(ctx);
    expect(viewFor(ctx, ANNA).plans[0]?.suggestions).toEqual([
      'Adele',
      'Bert',
      'Zora',
    ]);
    expect(() => invite(ctx, draft.id, 'Missing')).toThrow(
      'Spieler nicht gefunden.',
    );
    expect(() => invite(ctx, draft.id, 'Anna')).toThrow(
      'Diesen Spieler kannst du nicht',
    );
    expect(() => invite(ctx, draft.id, 'Dirk')).toThrow(
      'Diesen Spieler kannst du nicht',
    );
    expect(invite(ctx, draft.id, 'Bert')).toBe('Einladung an Bert gesendet.');
    expect(() => invite(ctx, draft.id, 'Bert')).toThrow(
      'Dieser Spieler wurde schon eingeladen.',
    );
    expect(viewFor(ctx, ANNA).plans[0]?.suggestions).toEqual(['Adele', 'Zora']);
    ctx.admin.putSettings([['roundUnionPlayers', 2]]);
    expect(() => invite(ctx, draft.id, 'Zora')).toThrow(
      'Der Verband hat sein Spielerlimit erreicht.',
    );
    expect(ctx.reports.ofPlayer(BERT)).toMatchObject([
      {
        title: 'Einladung zum Verbandsangriff [1:4:8]',
        text: 'Anna lädt dich zu einem Verbandsangriff auf [1:4:8] ein.',
        unionDraft: draft.id,
        unionExpires: draft.expires,
      },
    ]);
  });

  it('shows only the viewer’s own ship and fuel data, including after launch', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundUnionTimingOn', 0]]);
    const draft = create(ctx);
    invite(ctx, draft.id, 'Bert');
    contribute(ctx, draft, NEAR, { lf: 2 });
    const plan = ctx.unions.draft(draft.id)!;
    const [founder, guest] = plan.contributions;
    const a = viewFor(ctx, ANNA);
    const b = viewFor(ctx, BERT);
    expect(viewFor(ctx, DIRK)).toEqual({ plans: [], sources: [] });
    expect(a.sources).toContainEqual({
      id: BASE,
      name: stock(ctx, BASE).name,
      kind: 'planet',
      g: 1,
      s: 1,
      p: 5,
      ships: { lf: 16, bs: 10 },
    });
    expect(a.plans[0]?.contributions).toEqual([
      { ...founder, dep: undefined },
      {
        id: guest!.id,
        owner: BERT,
        from: NEAR,
        origin: { g: 1, s: 4, p: 6 },
        dep: undefined,
      },
    ]);
    expect(b.plans[0]?.contributions[1]).toMatchObject({
      ships: { lf: 2 },
      fuel: guest!.fuel,
    });
    expect(b.plans[0]?.contributions[0]).not.toHaveProperty('ships');
    expect(b.plans[0]).not.toHaveProperty('longest');
    expect(b.plans[0]?.suggestions).toEqual([]);
    expect(start(ctx, draft.id)).toBe('Verband gestartet.');
    const running = viewFor(ctx, ANNA).plans[0]!;
    expect(running.longest).toBe(a.plans[0]?.longest);
    expect(running.suggestions).toEqual([]);
    expect(running.contributions).toEqual([
      {
        id: guest!.id,
        owner: BERT,
        from: NEAR,
        origin: guest!.origin,
        dep: expect.any(Number),
      },
      { ...founder, dep: ctx.now() },
    ]);
    expect(() => invite(ctx, draft.id, 'Bert')).toThrow('nicht mehr');
  });

  it('reports cancellation to contributors and refunds the reservation once', () => {
    const ctx = setup();
    const draft = create(ctx);
    invite(ctx, draft.id, 'Bert');
    contribute(ctx, draft, FAR, { bs: 2 });
    expect(
      runAction(ctx, ANNA, { type: 'cancelUnionDraft', id: draft.id }),
    ).toBe('Verband aufgelöst. Schiffe und Treibstoff wurden freigegeben.');
    for (const uid of [ANNA, BERT]) {
      expect(ctx.reports.ofPlayer(uid)).toContainEqual(
        expect.objectContaining({
          title: 'Verbandsplanung beendet [1:4:8]',
          text: 'Der Anführer hat die Planung aufgelöst. Schiffe und Treibstoff wurden freigegeben.',
        }),
      );
    }
    expect(stock(ctx, BASE).ships.lf).toBe(20);
    expect(stock(ctx, FAR).ships.bs).toBe(10);
    expect(stock(ctx, FAR).res.d).toBe(30_000);
    expect(() => start(ctx, draft.id)).toThrow(
      'Diese Verbandsplanung gibt es nicht mehr.',
    );
  });
});
