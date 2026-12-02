// Holding on the server (#55): who may hold under the admin's setting of the
// round, the send with its holding time and fuel, the end of holding, the
// recall, the battle with the fleets that hold (a report per party; the cargo
// that no longer fits into a hold's survivors goes to the planet before the
// loot, #467) and what the host sees.
import { describe, expect, it } from 'vitest';
import { capacity, distance, fuelFor, holdFuel } from '../../core/flight.ts';
import { HOUR_MS } from '../../core/holding.ts';
import { cutLoot } from '../../core/loot.ts';
import type { Fleet } from '../../core/types.ts';
import { seeded } from '../../test/fixtures.ts';
import type { AuditEntry } from '../audit.ts';
import { type TestCtx, addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { arrive, tick } from './arrival.ts';
import { runAction } from './dispatch.ts';
import { recall, send } from './fleet-actions.ts';
import {
  areFriends,
  endNotAllowed,
  heldAt,
  holdersAt,
  isAllyOf,
  partiesOf,
  sendHome,
} from './holding.ts';
import { roundRules } from './round.ts';
import { stateFor } from './state.ts';

const ANNA = { g: 1, s: 1, p: 5 };
const BERT = { g: 1, s: 2, p: 6 };
const CORA = { g: 1, s: 3, p: 7 };

/** Anna and Bert share a guild; Cora is in none. All have points enough against the noob protection. */
function setup(): TestCtx {
  const ctx = testCtx();
  addUser(ctx, 'Anna', { research: { energy: 10 } });
  addUser(ctx, 'Bert', { research: { energy: 10 } });
  addUser(ctx, 'Cora', { research: { energy: 10 } });
  addUser(ctx, 'Ada', { admin: true });
  addPlanet(ctx, 'u_Anna', {
    ...ANNA,
    ships: { lf: 20, sc: 5, bs: 10 },
    res: { m: 50000, c: 40000, d: 30000 },
  });
  addPlanet(ctx, 'u_Bert', { ...BERT, name: 'Beta' });
  addPlanet(ctx, 'u_Cora', { ...CORA, ships: { lf: 10, bs: 60 } });
  ctx.guilds.create('g1', 'GLD', 'Gilde', '', 'u_Anna');
  ctx.guilds.apply('u_Bert', 'g1');
  ctx.guilds.accept('u_Bert');
  return ctx;
}

const hold = (over: Record<string, unknown> = {}) => ({
  planet: 'p1_1_5',
  mission: 'hold',
  ships: { lf: 2 },
  to: BERT,
  pct: 10,
  cargo: {},
  hold: 2,
  ...over,
});

const user = (ctx: TestCtx, name: string) => ctx.players.get(`u_${name}`)!;

/** A fleet of `owner` that holds at Bert's planet now. */
function holding(
  ctx: TestCtx,
  id: string,
  owner: string,
  over: Partial<Fleet> = {},
): Fleet {
  const f: Fleet = {
    id,
    owner,
    from: 'p1_1_5',
    fromC: ANNA,
    to: 'p1_2_6',
    toC: BERT,
    mission: 'hold',
    ships: { lf: 1 },
    cargo: { m: 0, c: 0, d: 0 },
    dep: ctx.now() - 1000,
    arr: ctx.now() - 500,
    ret: ctx.now() + HOUR_MS,
    state: 'hold',
    recalled: false,
    fuel: 3,
    hold: HOUR_MS,
    ...over,
  };
  ctx.fleets.save(f);
  return f;
}

describe('who may hold (#55, Q2)', () => {
  it('is a guild member while guilds are on, with the default guild and friends', () => {
    const ctx = setup();
    expect(roundRules(ctx).allies).toBe(3);
    expect(isAllyOf(ctx, 'u_Anna', 'u_Bert')).toBe(true);
    expect(isAllyOf(ctx, 'u_Bert', 'u_Anna')).toBe(true);
    expect(isAllyOf(ctx, 'u_Anna', 'u_Cora')).toBe(false);
    ctx.admin.putSettings([['roundGuilds', 0]]);
    expect(isAllyOf(ctx, 'u_Anna', 'u_Bert')).toBe(false);
  });
  it('is no applicant of the guild', () => {
    const ctx = setup();
    // Without a guild, from either side.
    expect(isAllyOf(ctx, 'u_Cora', 'u_Anna')).toBe(false);
    ctx.guilds.apply('u_Cora', 'g1');
    expect(isAllyOf(ctx, 'u_Anna', 'u_Cora')).toBe(false);
    expect(isAllyOf(ctx, 'u_Cora', 'u_Anna')).toBe(false);
  });
  it('is no member of another guild', () => {
    const ctx = setup();
    ctx.guilds.create('g2', 'OTH', 'Andere', '', 'u_Cora');
    expect(isAllyOf(ctx, 'u_Anna', 'u_Cora')).toBe(false);
    expect(isAllyOf(ctx, 'u_Cora', 'u_Bert')).toBe(false);
  });
  it('counts a fleet as holding only once it holds, on its way it defends nothing', () => {
    const ctx = setup();
    holding(ctx, 'f_out', 'u_Anna', { state: 'out' });
    expect(heldAt(ctx, 'p1_2_6')).toEqual([]);
    expect(holdersAt(ctx, 'p1_2_6')).toEqual(['u_Anna']);
  });
  it('counts a fleet of another mission as no holder', () => {
    const ctx = setup();
    holding(ctx, 'f_att', 'u_Anna', { mission: 'attack', hold: undefined });
    expect(heldAt(ctx, 'p1_2_6')).toEqual([]);
    expect(holdersAt(ctx, 'p1_2_6')).toEqual([]);
    holding(ctx, 'f_hold', 'u_Bert');
    expect(holdersAt(ctx, 'p1_2_6')).toEqual(['u_Bert']);
  });
  it('follows the setting of the round: friends only leaves the guild out', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundAllies', 1]]);
    expect(isAllyOf(ctx, 'u_Anna', 'u_Bert')).toBe(true);
    ctx.admin.putSettings([['roundAllies', 2]]);
    expect(isAllyOf(ctx, 'u_Anna', 'u_Bert')).toBe(false);
  });
  /** The relations of Anna to Cora (no guild) that the buddy list can hold. */
  const RELATIONS: Record<string, (ctx: TestCtx) => void> = {
    friend: (ctx) => {
      ctx.friends.request('u_Anna', 'u_Cora');
      ctx.friends.accept('u_Anna', 'u_Cora');
    },
    'friend, the other one asked': (ctx) => {
      ctx.friends.request('u_Cora', 'u_Anna');
      ctx.friends.accept('u_Cora', 'u_Anna');
    },
    'open request': (ctx) => ctx.friends.request('u_Anna', 'u_Cora'),
    'open request the other way': (ctx) =>
      ctx.friends.request('u_Cora', 'u_Anna'),
    'ended friendship': (ctx) => {
      ctx.friends.request('u_Anna', 'u_Cora');
      ctx.friends.accept('u_Anna', 'u_Cora');
      ctx.friends.remove('u_Cora', 'u_Anna');
    },
    'no relation': () => undefined,
  };
  it('knows a friend only from an accepted friendship, never from an open request or an ended one (#227)', () => {
    for (const [name, make] of Object.entries(RELATIONS)) {
      const ctx = setup();
      make(ctx);
      const friends = name.startsWith('friend');
      expect(areFriends(ctx, 'u_Anna', 'u_Cora'), name).toBe(friends);
      expect(areFriends(ctx, 'u_Cora', 'u_Anna'), name).toBe(friends);
    }
    expect(areFriends(setup(), 'u_Anna', 'u_Anna')).toBe(false);
  });
  it('lets a friend who is no guild member hold under „Freunde“ and „Gilde und Freunde“, not under „Gilde“, with guilds on or off', () => {
    // [setting 1, 2, 3] by the relation of Anna to Cora.
    const WANTED: Record<string, boolean[]> = {
      friend: [false, true, true],
      'friend, the other one asked': [false, true, true],
      'open request': [false, false, false],
      'open request the other way': [false, false, false],
      'ended friendship': [false, false, false],
      'no relation': [false, false, false],
    };
    for (const guilds of [1, 0])
      for (const [name, make] of Object.entries(RELATIONS)) {
        const ctx = setup();
        make(ctx);
        ctx.admin.putSettings([['roundGuilds', guilds]]);
        const got = [1, 2, 3].map((allies) => {
          ctx.admin.putSettings([['roundAllies', allies]]);
          const both = isAllyOf(ctx, 'u_Anna', 'u_Cora');
          expect(isAllyOf(ctx, 'u_Cora', 'u_Anna'), name).toBe(both);
          return both;
        });
        expect(got, `${name}, guilds ${guilds}`).toEqual(WANTED[name]);
      }
  });
  it('lets a guild member who is a friend as well hold under every setting; guilds off leaves only the friendship', () => {
    for (const [guilds, wanted] of [
      [1, [true, true, true]],
      [0, [false, true, true]],
    ] as const) {
      const ctx = setup();
      ctx.friends.request('u_Anna', 'u_Bert');
      ctx.friends.accept('u_Anna', 'u_Bert');
      ctx.admin.putSettings([['roundGuilds', guilds]]);
      const got = [1, 2, 3].map((allies) => {
        ctx.admin.putSettings([['roundAllies', allies]]);
        return isAllyOf(ctx, 'u_Anna', 'u_Bert');
      });
      expect(got, `guilds ${guilds}`).toEqual(wanted);
    }
  });
  it('lets the guild member without a friendship hold under „Gilde“ and „Gilde und Freunde“ only, and nobody with guilds off', () => {
    for (const [guilds, wanted] of [
      [1, [true, false, true]],
      [0, [false, false, false]],
    ] as const) {
      const ctx = setup();
      ctx.admin.putSettings([['roundGuilds', guilds]]);
      const got = [1, 2, 3].map((allies) => {
        ctx.admin.putSettings([['roundAllies', allies]]);
        return isAllyOf(ctx, 'u_Anna', 'u_Bert');
      });
      expect(got, `guilds ${guilds}`).toEqual(wanted);
    }
  });
  it('sends a fleet to a friend who is no guild member, refused by the words of the setting without an accepted friendship', () => {
    const ctx = setup();
    ctx.admin.putSettings([['roundAllies', 2]]);
    RELATIONS['open request']!(ctx);
    expect(() => send(ctx, user(ctx, 'Anna'), hold({ to: CORA }))).toThrow(
      'Wache stellen nur bei Freunden.',
    );
    ctx.friends.accept('u_Anna', 'u_Cora');
    expect(send(ctx, user(ctx, 'Anna'), hold({ to: CORA }))).toBe(
      'Flotte unterwegs nach [1:3:7].',
    );
    // The only fleet slot is free again.
    ctx.fleets.delete(ctx.fleets.all()[0]!.id);
    ctx.admin.putSettings([['roundAllies', 1]]);
    expect(() => send(ctx, user(ctx, 'Anna'), hold({ to: CORA }))).toThrow(
      'Wache stellen nur bei Gildenmitgliedern.',
    );
    ctx.admin.putSettings([['roundAllies', 3]]);
    ctx.friends.remove('u_Anna', 'u_Cora');
    expect(() => send(ctx, user(ctx, 'Anna'), hold({ to: CORA }))).toThrow(
      'Wache stellen nur bei Gildenmitgliedern und Freunden.',
    );
  });
});

describe('sending a fleet to hold', () => {
  it('flies to a guild member for the chosen hours and pays their fuel at the launch', () => {
    const ctx = setup();
    const t = ctx.now();
    expect(send(ctx, user(ctx, 'Anna'), hold({ cargo: { m: 50 } }))).toBe(
      'Flotte unterwegs nach [1:2:6].',
    );
    const f = ctx.fleets.all()[0]!;
    const ms = f.arr - t;
    const fuel =
      fuelFor({ lf: 2 }, distance(ANNA, BERT), 10) + holdFuel({ lf: 2 }, 2);
    expect(holdFuel({ lf: 2 }, 2)).toBe(8);
    expect(f).toMatchObject({
      mission: 'hold',
      state: 'out',
      hold: 2 * HOUR_MS,
      ret: t + 2 * ms + 2 * HOUR_MS,
      fuel,
      cargo: { m: 50, c: 0, d: 0 },
    });
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(30000 - fuel);
  });
  it('takes every supported holding time and refuses any other', () => {
    for (const h of [2, 4, 8, 16, 32]) {
      const ctx = setup();
      send(ctx, user(ctx, 'Anna'), hold({ hold: h }));
      expect(ctx.fleets.all()[0]!.hold).toBe(h * HOUR_MS);
    }
    for (const h of [0, 1, 3, -1, 64, '2', undefined]) {
      const ctx = setup();
      expect(() => send(ctx, user(ctx, 'Anna'), hold({ hold: h }))).toThrow(
        'Bitte eine Haltezeit auswählen.',
      );
    }
  });
  it('gives no other mission a holding time', () => {
    const ctx = setup();
    send(ctx, user(ctx, 'Anna'), hold({ mission: 'transport', hold: 32 }));
    const f = ctx.fleets.all()[0]!;
    expect(f).not.toHaveProperty('hold');
    expect(f.ret - f.dep).toBe(2 * (f.arr - f.dep));
  });
  it('refuses a player who is no ally, named by the setting of the round', () => {
    const ctx = setup();
    const anna = user(ctx, 'Anna');
    const to = (settings: number, target = CORA) => {
      ctx.admin.putSettings([['roundAllies', settings]]);
      return () => send(ctx, anna, hold({ to: target }));
    };
    expect(to(3)).toThrow(
      'Wache stellen nur bei Gildenmitgliedern und Freunden.',
    );
    expect(to(1)).toThrow('Wache stellen nur bei Gildenmitgliedern.');
    expect(to(2, BERT)).toThrow('Wache stellen nur bei Freunden.');
    // Another refusal keeps its own words under every setting.
    expect(to(1, { g: 1, s: 4, p: 8 })).toThrow(
      'An dieser Position gibt es keinen Planeten.',
    );
    expect(ctx.fleets.all()).toEqual([]);
  });
  it('launches with exactly the Promethium of the flight and the holding time', () => {
    const ctx = setup();
    const fuel =
      fuelFor({ lf: 2 }, distance(ANNA, BERT), 10) + holdFuel({ lf: 2 }, 2);
    const home = ctx.planets.home('u_Anna')!;
    ctx.planets.save({ ...home, res: { ...home.res, d: fuel - 1 } });
    expect(() => send(ctx, user(ctx, 'Anna'), hold())).toThrow(
      'Nicht genug Promethium für Treibstoff und Ladung.',
    );
    ctx.planets.save({ ...home, res: { ...home.res, d: fuel } });
    expect(send(ctx, user(ctx, 'Anna'), hold())).toBe(
      'Flotte unterwegs nach [1:2:6].',
    );
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(0);
  });
  it('refuses the own planet and a free position', () => {
    const ctx = setup();
    addPlanet(ctx, 'u_Anna', { g: 1, s: 1, p: 8, name: 'Kolonie' });
    expect(() =>
      send(ctx, user(ctx, 'Anna'), hold({ to: { g: 1, s: 1, p: 8 } })),
    ).toThrow('Wache stellen nur bei Gildenmitgliedern und Freunden.');
    expect(() =>
      send(ctx, user(ctx, 'Anna'), hold({ to: { g: 1, s: 4, p: 8 } })),
    ).toThrow('An dieser Position gibt es keinen Planeten.');
  });
  it('sends a hold to a guild member in the noob protection (#440, 238c)', () => {
    const ctx = setup();
    ctx.players.save({ ...user(ctx, 'Bert'), research: {} });
    send(ctx, user(ctx, 'Anna'), hold());
    expect(holdersAt(ctx, 'p1_2_6')).toEqual(['u_Anna']);
  });
  it('keeps the limits of a planet: 15 fleets of four players besides the owner', () => {
    const ctx = setup();
    for (const name of ['Dora', 'Emil', 'Finn']) addUser(ctx, name);
    const others = ['u_Cora', 'u_Dora', 'u_Emil', 'u_Finn'];
    others.forEach((o, i) => holding(ctx, `h${i}`, o));
    expect(holdersAt(ctx, 'p1_2_6')).toEqual(others);
    expect(() => send(ctx, user(ctx, 'Anna'), hold())).toThrow(
      'An diesem Planeten halten bereits Flotten von 4 Spielern.',
    );
    ctx.fleets.delete('h3');
    // On their way they count too.
    for (let i = 3; i < 15; i++)
      holding(ctx, `h${i}`, 'u_Cora', { state: 'out', arr: ctx.now() + 9 });
    expect(holdersAt(ctx, 'p1_2_6')).toHaveLength(15);
    expect(() => send(ctx, user(ctx, 'Anna'), hold())).toThrow(
      'An diesem Planeten halten bereits 15 Flotten.',
    );
    ctx.fleets.delete('h14');
    send(ctx, user(ctx, 'Anna'), hold());
    expect(holdersAt(ctx, 'p1_2_6')).toHaveLength(15);
  });
  it('counts neither fleets on their way home nor other missions at the planet', () => {
    const ctx = setup();
    holding(ctx, 'back', 'u_Cora', { state: 'back' });
    holding(ctx, 'transport', 'u_Cora', {
      mission: 'transport',
      state: 'out',
    });
    expect(holdersAt(ctx, 'p1_2_6')).toEqual([]);
    expect(heldAt(ctx, 'p1_2_6')).toEqual([]);
  });
});

describe('holding', () => {
  it('starts at the arrival, ends after the holding time and comes home', () => {
    const ctx = setup();
    send(ctx, user(ctx, 'Anna'), hold({ hold: 2 }));
    const f = ctx.fleets.all()[0]!;
    ctx.clock.t = f.arr;
    tick(ctx);
    expect(ctx.fleets.get(f.id)!.state).toBe('hold');
    expect(heldAt(ctx, 'p1_2_6').map((x) => x.id)).toEqual([f.id]);
    ctx.clock.t = f.arr + 2 * HOUR_MS - 1;
    expect(tick(ctx)).toBe(0);
    ctx.clock.t = f.arr + 2 * HOUR_MS;
    tick(ctx);
    expect(ctx.fleets.get(f.id)).toMatchObject({ state: 'back', ret: f.ret });
    ctx.clock.t = f.ret;
    tick(ctx);
    expect(ctx.fleets.get(f.id)).toBeNull();
    expect(ctx.planets.home('u_Anna')!.ships.lf).toBe(20);
    expect(ctx.reports.ofPlayer('u_Anna').map((r) => r.title)).toEqual([
      'Rückkehr zu Planet u_Anna [1:1:5]',
    ]);
  });
  it('sets no activity of the host, of the origin or of the owner: fleets set none (#229, owner, 2026-11-17)', () => {
    const ctx = setup();
    send(ctx, user(ctx, 'Anna'), hold({ hold: 2 }));
    const accounts = ctx.players.lastActive();
    const f = ctx.fleets.all()[0]!;
    for (const t of [f.arr, f.arr + 2 * HOUR_MS, f.ret]) {
      ctx.clock.t = t;
      tick(ctx);
    }
    expect(ctx.fleets.all()).toEqual([]);
    expect(ctx.planets.activeTimes()).toEqual({});
    expect(ctx.players.lastActive()).toEqual(accounts);
  });
  it.each([0, 1])('returns a legacy %i-hour hold on schedule', (hours) => {
    const ctx = setup();
    const f = holding(ctx, 'legacy', 'u_Anna', {
      state: 'out',
      hold: hours * HOUR_MS,
      ret: ctx.now() + hours * HOUR_MS,
    });
    ctx.clock.t = f.arr;
    tick(ctx);
    // A hold of 0 hours ends in the same tick as it arrives (#556, 2).
    expect(ctx.fleets.get(f.id)!.state).toBe(hours ? 'hold' : 'back');
    ctx.clock.t = f.arr + hours * HOUR_MS;
    tick(ctx);
    expect(ctx.fleets.get(f.id)!.state).toBe('back');
  });
  it('can be called back while it holds: home after the time of its flight there', () => {
    const ctx = setup();
    const f = holding(ctx, 'h1', 'u_Anna');
    const event = {} as AuditEntry;
    expect(recall(ctx, user(ctx, 'Anna'), { id: 'h1' }, event)).toBe(
      'Flotte zurückgerufen.',
    );
    expect(ctx.fleets.get('h1')).toMatchObject({
      state: 'back',
      recalled: true,
      ret: ctx.now() + (f.arr - f.dep),
    });
    // The audit names the fleet, its origin and when it is home.
    expect(event.detail).toEqual({
      fleet: 'h1',
      planet: 'p1_1_5',
      due: ctx.now() + (f.arr - f.dep),
    });
  });
  it('cannot be called back once its holding time is over, nor by another player', () => {
    const ctx = setup();
    holding(ctx, 'h1', 'u_Anna', { hold: 500 });
    expect(() => recall(ctx, user(ctx, 'Anna'), { id: 'h1' })).toThrow(
      'Rückruf nicht mehr möglich.',
    );
    holding(ctx, 'h2', 'u_Anna');
    expect(() => recall(ctx, user(ctx, 'Bert'), { id: 'h2' })).toThrow(
      'Rückruf nicht mehr möglich.',
    );
  });
  it('is called back on its way out as before', () => {
    const ctx = setup();
    send(ctx, user(ctx, 'Anna'), hold({ hold: 32 }));
    const f = ctx.fleets.all()[0]!;
    ctx.clock.t += 100;
    recall(ctx, user(ctx, 'Anna'), { id: f.id });
    expect(ctx.fleets.get(f.id)).toMatchObject({
      state: 'back',
      ret: ctx.now() + 100,
    });
  });
});

describe('no fuel back for unused holding hours (#55, owner, 2026-11-19)', () => {
  const FUEL = (h: number) =>
    fuelFor({ lf: 2 }, distance(ANNA, BERT), 10) + holdFuel({ lf: 2 }, h);

  /** Anna launches to hold 32 h; returns the context and the fleet. */
  function launched(): { ctx: TestCtx; f: Fleet } {
    const ctx = setup();
    send(ctx, user(ctx, 'Anna'), hold({ hold: 32 }));
    return { ctx, f: ctx.fleets.all()[0]! };
  }
  /** The flight is over: the fleet is home, the ships are back. */
  function home(ctx: TestCtx, f: Fleet): void {
    ctx.clock.t = f.ret;
    tick(ctx);
    expect(ctx.fleets.get(f.id)).toBeNull();
    expect(ctx.planets.home('u_Anna')!.ships.lf).toBe(20);
  }

  it('names the guest and the host in its reports, the guest alone when the place is gone (#578)', () => {
    const { ctx: context, f: file } = launched();
    expect(partiesOf(context, file)).toEqual(['u_Anna', 'u_Bert']);
    const report = () =>
      context.reports.ofPlayer('u_Anna')[0] as unknown as {
        participants: string[];
      };
    sendHome(context, { ...file });
    expect(report().participants).toEqual(['u_Anna', 'u_Bert']);
    endNotAllowed(context, { ...file }, 'bond');
    expect(report().participants).toEqual(['u_Anna', 'u_Bert']);
    const gone = { ...file, ['to']: 'p9_9_9', id: 'gone' };
    expect(partiesOf(context, gone)).toEqual(['u_Anna']);
    sendHome(context, gone);
    expect(report().participants).toEqual(['u_Anna']);
    endNotAllowed(context, { ...gone }, 'bond');
    expect(report().participants).toEqual(['u_Anna']);
  });

  it('refunds nothing after a recall while the fleet holds', () => {
    const { ctx, f } = launched();
    ctx.clock.t = f.arr;
    tick(ctx);
    expect(ctx.fleets.get(f.id)!.state).toBe('hold');
    recall(ctx, user(ctx, 'Anna'), { id: f.id });
    home(ctx, ctx.fleets.get(f.id)!);
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(30000 - FUEL(32));
  });
  it('refunds nothing for a fleet that is called back on its way out', () => {
    const { ctx, f } = launched();
    ctx.clock.t += 100;
    recall(ctx, user(ctx, 'Anna'), { id: f.id });
    home(ctx, ctx.fleets.get(f.id)!);
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(30000 - FUEL(32));
  });
  it("refunds nothing when the host's vacation sends the guard home", () => {
    const { ctx, f } = launched();
    ctx.clock.t = f.arr;
    tick(ctx);
    runAction(ctx, 'u_Bert', { type: 'startVacation' });
    const back = ctx.fleets.get(f.id)!;
    expect(back.state).toBe('back');
    home(ctx, back);
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(30000 - FUEL(32));
  });
  it('refunds nothing for a guard on its way that turns home at a host in vacation', () => {
    const { ctx, f } = launched();
    runAction(ctx, 'u_Bert', { type: 'startVacation' });
    ctx.clock.t = f.arr;
    tick(ctx);
    const back = ctx.fleets.get(f.id)!;
    expect(back.state).toBe('back');
    home(ctx, back);
    expect(ctx.planets.home('u_Anna')!.res.d).toBe(30000 - FUEL(32));
  });
});

/** Cora attacks Bert's planet now with `ships`. */
function attack(ctx: TestCtx, ships: Fleet['ships']): Fleet {
  const f: Fleet = {
    id: 'att',
    owner: 'u_Cora',
    from: 'p1_3_7',
    fromC: CORA,
    to: 'p1_2_6',
    toC: BERT,
    mission: 'attack',
    ships,
    cargo: { m: 0, c: 0, d: 0 },
    dep: ctx.now() - 100,
    arr: ctx.now(),
    ret: ctx.now() + 100,
    state: 'out',
    recalled: false,
    fuel: 1,
  };
  ctx.fleets.save(f);
  arrive(ctx, f);
  return f;
}

describe('a battle at a planet where fleets hold (#55)', () => {
  it('lets the fleet that holds defend with the owner; every party gets a report', () => {
    const ctx = setup();
    holding(ctx, 'h1', 'u_Anna', { ships: { bs: 5 } });
    attack(ctx, { lf: 1 });
    const title = 'Feindkontakt! Beta [1:2:6] wird von Cora angegriffen';
    expect(ctx.reports.ofPlayer('u_Cora').map((r) => r.title)).toEqual([
      'Kampfbericht [1:2:6] – verloren',
    ]);
    expect(ctx.reports.ofPlayer('u_Bert').map((r) => r.title)).toEqual([title]);
    const [report] = ctx.reports.ofPlayer('u_Anna');
    expect(report).toMatchObject({
      title,
      type: 'battle',
      winner: 'def',
      participants: ['u_Cora', 'u_Bert', 'u_Anna'],
      defBefore: {},
      defAfter: {},
      held: [
        {
          name: 'Anna',
          before: { bs: 5 },
          after: { bs: 5 },
          tech: { weapons: 0, shield: 0, armor: 0 },
        },
      ],
    });
    expect(ctx.fleets.get('h1')).toMatchObject({
      state: 'hold',
      ships: { bs: 5 },
    });
    expect(ctx.fleets.get('att')).toBeNull();
  });
  it('gives one report to an owner of several fleets, and each fleet its row', () => {
    const ctx = setup();
    holding(ctx, 'h1', 'u_Anna', { ships: { bs: 2 } });
    holding(ctx, 'h2', 'u_Anna', { ships: { bs: 3 } });
    attack(ctx, { lf: 1 });
    const reports = ctx.reports.ofPlayer('u_Anna');
    expect(reports).toHaveLength(1);
    expect((reports[0]!.held as unknown[]).length).toBe(2);
  });
  it('hands the cargo of a destroyed hold to the planet before the loot, which takes half of it with the stock (#467)', () => {
    const ctx = setup();
    ctx.planets.save({
      ...ctx.planets.get('p1_2_6')!,
      res: { m: 10000, c: 6000, d: 0 },
    });
    holding(ctx, 'h1', 'u_Anna', {
      ships: { lf: 1 },
      cargo: { m: 1000, c: 2000, d: 500 },
    });
    attack(ctx, { bs: 50 });
    const r = ctx.reports.ofPlayer('u_Cora')[0]!;
    expect(r).toMatchObject({
      winner: 'att',
      // Half of 11,000 / 8,000 / 500: the stock with the handed cargo.
      loot: { m: 5500, c: 4000, d: 250 },
      held: [{ name: 'Anna', before: { lf: 1 }, after: {} }],
      // 30 % of the Lichter Jäger (3,000 Adamant, 1,000 Psikristall).
      debris: { m: 900, c: 300 },
    });
    // The attacker does not read what the hold handed over [V].
    expect((r.held as object[])[0]).not.toHaveProperty('handed');
    // The host and the owner of the hold do, in the report of the defender.
    for (const owner of ['u_Bert', 'u_Anna'])
      expect(ctx.reports.ofPlayer(owner)[0]).toMatchObject({
        held: [{ name: 'Anna', handed: { m: 1000, c: 2000, d: 500 } }],
      });
    expect(ctx.fleets.get('h1')).toBeNull();
    expect(ctx.planets.get('p1_2_6')!.res).toEqual({
      m: 5500,
      c: 4000,
      d: 250,
    });
    expect(ctx.fleets.get('att')).toMatchObject({
      state: 'back',
      cargo: { m: 5500, c: 4000, d: 250 },
    });
  });
  it('lands the handed cargo like a delivery, beyond the storage, and the loot takes it as far as the holds carry it (#467)', () => {
    const ctx = setup();
    ctx.planets.save({
      ...ctx.planets.get('p1_2_6')!,
      res: { m: 2000, c: 0, d: 0 },
    });
    holding(ctx, 'h1', 'u_Anna', {
      ships: { lf: 1 },
      cargo: { m: 100000, c: 0, d: 0 },
    });
    // One Schlachtschiff carries 1,500 of the 51,000 it may take.
    attack(ctx, { bs: 1 });
    expect(ctx.reports.ofPlayer('u_Cora')[0]!.loot).toEqual({
      m: 1500,
      c: 0,
      d: 0,
    });
    // Far beyond the storage of the planet, as a transport delivers.
    expect(ctx.planets.get('p1_2_6')!.res.m).toBe(102000 - 1500);
  });
  it('hands over only what no longer fits into the survivors when the defender wins; nobody plunders (#467)', () => {
    const ctx = setup();
    ctx.planets.save({
      ...ctx.planets.get('p1_2_6')!,
      res: { m: 0, c: 0, d: 0 },
    });
    const ships = { bs: 5, sc: 10 };
    // Full: 5 × 1,500 and 10 × 5,000.
    const cargo = { m: 30000, c: 20000, d: 7500 };
    holding(ctx, 'h1', 'u_Anna', { ships, cargo });
    ctx.rng = seeded(7);
    attack(ctx, { lf: 15 });
    const r = ctx.reports.ofPlayer('u_Bert')[0]!;
    expect(r.winner).toBe('def');
    const after = ctx.fleets.get('h1')!.ships;
    // Some Kleine Transporter fell; the Schlachtschiffe held.
    expect(after.bs).toBe(5);
    expect(after.sc ?? 0).toBeLessThan(10);
    const kept = cutLoot(cargo, capacity(after));
    expect(ctx.fleets.get('h1')!.cargo).toEqual(kept);
    const handed = {
      m: cargo.m - kept.m,
      c: cargo.c - kept.c,
      d: cargo.d - kept.d,
    };
    expect(handed.m + handed.c + handed.d).toBeGreaterThan(0);
    expect(ctx.planets.get('p1_2_6')!.res).toEqual(handed);
    expect(r).toMatchObject({ held: [{ name: 'Anna', handed }] });
    expect(r.loot).toEqual({ m: 0, c: 0, d: 0 });
  });
  it('hands nothing over when no ship of the hold fell, and its report has no handover (#467)', () => {
    const ctx = setup();
    holding(ctx, 'h1', 'u_Anna', {
      ships: { bs: 5 },
      cargo: { m: 1000, c: 0, d: 0 },
    });
    const before = ctx.planets.get('p1_2_6')!.res;
    attack(ctx, { lf: 1 });
    expect(ctx.fleets.get('h1')!.cargo).toEqual({ m: 1000, c: 0, d: 0 });
    expect(ctx.planets.get('p1_2_6')!.res).toEqual(before);
    expect(
      (ctx.reports.ofPlayer('u_Anna')[0]!.held as object[])[0],
    ).not.toHaveProperty('handed');
  });
  it('leaves a fleet of the attacker that holds there out of the battle', () => {
    const ctx = setup();
    holding(ctx, 'mine', 'u_Cora', { ships: { bs: 1 } });
    attack(ctx, { lf: 1 });
    expect(ctx.fleets.get('mine')).toMatchObject({ ships: { bs: 1 } });
    expect(ctx.reports.ofPlayer('u_Cora')[0]).not.toHaveProperty('held');
  });
});

describe('a spy report of a planet where fleets hold (#55, owner, 2026-11-17)', () => {
  /** Cora, with Auspex-Lehre `spy`, scouts Bert's planet with `probes`. */
  function scout(ctx: TestCtx, spy: number, probes = 5) {
    ctx.players.save({ ...user(ctx, 'Cora'), research: { energy: 10, spy } });
    const f: Fleet = {
      id: 'spy',
      owner: 'u_Cora',
      from: 'p1_3_7',
      fromC: CORA,
      to: 'p1_2_6',
      toC: BERT,
      mission: 'spy',
      ships: { probe: probes },
      cargo: { m: 0, c: 0, d: 0 },
      dep: ctx.now() - 100,
      arr: ctx.now(),
      ret: ctx.now() + 100,
      state: 'out',
      recalled: false,
      fuel: 1,
    };
    ctx.fleets.save(f);
    arrive(ctx, f);
    return ctx.reports.ofPlayer('u_Cora')[0]!;
  }
  const withHeld = () => {
    const ctx = setup();
    ctx.planets.save({ ...ctx.planets.get('p1_2_6')!, ships: { lf: 2 } });
    holding(ctx, 'h1', 'u_Anna', { ships: { lf: 3, bs: 1 } });
    return ctx;
  };

  it('counts them into the fleet of the planet below the level of the round', () => {
    const r = scout(withHeld(), 1);
    expect(r.ships).toEqual({ lf: 5, bs: 1 });
    expect(r).not.toHaveProperty('held');
  });
  it('shows them apart from the level of the round on, 2 by default', () => {
    const r = scout(withHeld(), 2);
    expect(r.ships).toEqual({ lf: 2 });
    expect(r.held).toEqual([{ name: 'Anna', ships: { lf: 3, bs: 1 } }]);
  });
  it('follows the setting of the round', () => {
    const ctx = withHeld();
    ctx.admin.putSettings([['roundHeldSpy', 4]]);
    expect(scout(ctx, 3)).not.toHaveProperty('held');
  });
  it('shows nothing of them when the report shows no fleet', () => {
    const r = scout(withHeld(), 0, 1);
    expect(r).not.toHaveProperty('ships');
    expect(r).not.toHaveProperty('held');
  });
  it('shows the fleet of the planet as before without fleets that hold', () => {
    const ctx = setup();
    ctx.planets.save({ ...ctx.planets.get('p1_2_6')!, ships: { lf: 2 } });
    const r = scout(ctx, 5);
    expect(r.ships).toEqual({ lf: 2 });
    expect(r).not.toHaveProperty('held');
  });
});

describe('what the host sees (#55, #228)', () => {
  /** The fleets Bert sees at his planet, with his Auspex-Lehre `spy`. */
  function seenByBert(spy: number, ctx = setup()): Record<string, unknown>[] {
    ctx.players.save({ ...user(ctx, 'Bert'), research: { spy } });
    holding(ctx, 'h1', 'u_Anna', { ships: { bs: 2, lf: 1 } });
    holding(ctx, 'h2', 'u_Anna', {
      state: 'out',
      arr: ctx.now() + 50,
      ships: { bs: 2, lf: 1 },
    });
    holding(ctx, 'h3', 'u_Anna', { state: 'back' });
    return (stateFor(ctx, user(ctx, 'Bert')) as { fleets: [] }).fleets;
  }
  const BASE = {
    owner: 'u_Anna',
    fromC: ANNA,
    toC: BERT,
    to: 'p1_2_6',
    mission: 'hold',
  };

  const FULL = { ships: { bs: 2, lf: 1 } };
  const holdView = (ctx: TestCtx, extra: Record<string, unknown> = {}) => ({
    ...BASE,
    id: 'h1',
    state: 'hold',
    arr: ctx.now() - 500,
    hold: HOUR_MS,
    ...FULL,
    ...extra,
  });

  it('shows a fleet that is holding in full at every Auspex-Lehre; one on its way only what the level recognizes, 2 / 4 / 8 by default (owner, 2026-11-19)', () => {
    const cases: [number, Record<string, unknown>][] = [
      [0, {}],
      [1, {}],
      [2, { total: 3 }],
      [3, { total: 3 }],
      [4, { total: 3, types: ['bs', 'lf'] }],
      [7, { total: 3, types: ['bs', 'lf'] }],
      [8, { total: 3, types: ['bs', 'lf'], ...FULL }],
    ];
    for (const [spy, ships] of cases) {
      const ctx = setup();
      expect(seenByBert(spy, ctx), `Auspex-Lehre ${spy}`).toEqual([
        holdView(ctx),
        { ...BASE, id: 'h2', state: 'out', arr: ctx.now() + 50, ...ships },
      ]);
    }
  });
  it('follows the thresholds of the round only for a fleet on its way: lower ones show it, higher ones never hide a fleet that holds', () => {
    const low = setup();
    low.admin.putSettings([
      ['roundRecognitionTotal', 0],
      ['roundRecognitionTypes', 1],
      ['roundRecognitionCounts', 2],
    ]);
    expect(seenByBert(2, low)).toEqual([
      holdView(low),
      {
        ...BASE,
        id: 'h2',
        state: 'out',
        arr: low.now() + 50,
        total: 3,
        types: ['bs', 'lf'],
        ...FULL,
      },
    ]);
    const high = setup();
    high.admin.putSettings([
      ['roundRecognitionTotal', 100],
      ['roundRecognitionTypes', 100],
      ['roundRecognitionCounts', 100],
    ]);
    expect(seenByBert(8, high)).toEqual([
      holdView(high),
      { ...BASE, id: 'h2', state: 'out', arr: high.now() + 50 },
    ]);
  });
  it('shows a holding time of 0 for a fleet that holds without one', () => {
    const ctx = setup();
    ctx.players.save({ ...user(ctx, 'Bert'), research: { spy: 0 } });
    holding(ctx, 'h1', 'u_Anna', { ships: { bs: 2 }, hold: undefined });
    const [f] = (stateFor(ctx, user(ctx, 'Bert')) as { fleets: Fleet[] })
      .fleets;
    expect(f).toMatchObject({ id: 'h1', hold: 0, ships: { bs: 2 } });
  });
  it('shows the holding time only of a fleet that holds, and no fleet on its way home', () => {
    const fleets = seenByBert(8);
    expect(fleets.map((f) => [f.id, f.state, f.hold])).toEqual([
      ['h1', 'hold', HOUR_MS],
      ['h2', 'out', undefined],
    ]);
  });
  it('shows the fleets of a planet to nobody but the host: the owner sees her own fleet whole, a third player sees none, also while a fleet holds', () => {
    const ctx = setup();
    holding(ctx, 'h1', 'u_Anna', { ships: { bs: 2, lf: 1 } });
    const anna = (stateFor(ctx, user(ctx, 'Anna')) as { fleets: Fleet[] })
      .fleets;
    expect(anna.map((f) => [f.id, f.ships, f.hold])).toEqual([
      ['h1', { bs: 2, lf: 1 }, HOUR_MS],
    ]);
    const cora = (stateFor(ctx, user(ctx, 'Cora')) as { fleets: Fleet[] })
      .fleets;
    expect(cora).toEqual([]);
  });
});

describe('who may hold in the round (#55, X1)', () => {
  it('is chosen in „Neue Runde“ and kept without a choice', () => {
    const ctx = setup();
    runAction(ctx, 'u_Ada', {
      type: 'reset',
      rewards: { achievements: 1, daily: 1 },
      guilds: 1,
      allies: 1,
    });
    expect(roundRules(ctx).allies).toBe(1);
    expect(ctx.admin.universe().roundAllies).toBe(1);
    expect(roundRules(ctx).heldSpy).toBe(2);
    runAction(ctx, 'u_Ada', {
      type: 'reset',
      rewards: { achievements: 1, daily: 1 },
    });
    expect(roundRules(ctx).allies).toBe(1);
  });
  it('refuses a value that is no choice', () => {
    for (const allies of [0, 4, 'x', null]) {
      const ctx = setup();
      expect(() =>
        runAction(ctx, 'u_Ada', {
          type: 'reset',
          rewards: { achievements: 1, daily: 1 },
          allies,
        }),
      ).toThrow('Bitte auswählen, wer in der neuen Runde halten darf.');
      expect(roundRules(ctx).allies).toBe(3);
    }
  });
  it('sets the level of the spy report in „Neue Runde“ and live (X1)', () => {
    const ctx = setup();
    const reset = (heldSpy: unknown) =>
      runAction(ctx, 'u_Ada', {
        type: 'reset',
        rewards: { achievements: 1, daily: 1 },
        heldSpy,
      });
    reset(5);
    expect(roundRules(ctx).heldSpy).toBe(5);
    reset(undefined);
    expect(roundRules(ctx).heldSpy).toBe(5);
    for (const bad of [-1, 31, 1.5, 'x'])
      expect(() => reset(bad)).toThrow(
        'Bitte für „Gehaltene Flotten im Auspex-Bericht ab Auspex-Lehre“ eine ganze Zahl von 0 bis 30 angeben.',
      );
    runAction(ctx, 'u_Ada', {
      type: 'settings',
      settings: { ...ctx.admin.universe(), roundHeldSpy: 0 },
    });
    expect(roundRules(ctx).heldSpy).toBe(0);
  });
  it('is changed live in the universe settings', () => {
    const ctx = setup();
    runAction(ctx, 'u_Ada', {
      type: 'settings',
      settings: { ...ctx.admin.universe(), roundAllies: 2 },
    });
    expect(roundRules(ctx).allies).toBe(2);
    expect(() =>
      runAction(ctx, 'u_Ada', {
        type: 'settings',
        settings: { ...ctx.admin.universe(), roundAllies: 4 },
      }),
    ).toThrow('Verbündete für Halten und Verband');
  });
});
