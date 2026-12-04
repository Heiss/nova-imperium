// Determinism of the server (#556): one clock per action (1), the events a
// tick creates run in the same tick (2), the daily state reads the clock once
// (7). The tie order (3) is tested in fleets.test.ts and union-start.test.ts.
import { describe, expect, it } from 'vitest';
import { REWARD_SHIFT } from '../../core/daily-reward.ts';
import type { Fleet } from '../../core/types.ts';
import { addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { achievementState } from './achievements.ts';
import { tick } from './arrival.ts';
import { atOneTime, runAction } from './dispatch.ts';
import { roundRules } from './round.ts';

const DAY = 86_400_000;

describe('one clock per action (#556, 1)', () => {
  it('reads the clock once for the due fleets and the action', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna');
    let reads = 0;
    const clock = ctx.now;
    const counted = () => {
      reads++;
      return clock();
    };
    ctx.now = counted;
    runAction(ctx, 'u_Anna', { type: 'rename', planet: 'p1_1_5', name: 'X' });
    expect(reads).toBe(1);
    // The clock is the one from before, also after a refused action.
    expect(ctx.now).toBe(counted);
    expect(() =>
      runAction(ctx, 'u_Anna', { type: 'rename', planet: 'p9', name: 'X' }),
    ).toThrow();
    expect(ctx.now).toBe(counted);
  });

  it('answers what the work answers and keeps the time inside', () => {
    const ctx = testCtx(500);
    const seen = atOneTime(ctx, () => {
      ctx.clock.t = 900;
      return [ctx.now(), ctx.now()];
    });
    expect(seen).toEqual([500, 500]);
    expect(ctx.now()).toBe(900);
  });
});

describe('the events a tick creates (#556, 2)', () => {
  it('brings a transport home in the same tick when its return is due too', () => {
    const ctx = testCtx(1_000_000);
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna', { p: 5, ships: {} });
    addPlanet(ctx, 'u_Anna', { p: 6 });
    const now = ctx.now();
    const f: Fleet = {
      id: 'f1',
      owner: 'u_Anna',
      from: 'p1_1_5',
      fromC: { g: 1, s: 1, p: 5 },
      to: 'p1_1_6',
      toC: { g: 1, s: 1, p: 6 },
      mission: 'transport',
      ships: { sc: 1 },
      cargo: { m: 10, c: 0, d: 0 },
      dep: now - 300,
      arr: now - 200,
      ret: now - 100,
      state: 'out',
      recalled: false,
      fuel: 0,
    };
    ctx.fleets.save(f);
    expect(tick(ctx)).toBe(2);
    expect(ctx.fleets.get('f1')).toBeNull();
    expect(ctx.planets.get('p1_1_5')!.ships.sc).toBe(1);
    expect(tick(ctx)).toBe(0);
  });
});

describe('a tick that does not move on (#556, 2)', () => {
  const due = (now: number): Fleet => ({
    id: 'f1',
    owner: 'u_Anna',
    from: 'p1_1_5',
    fromC: { g: 1, s: 1, p: 5 },
    to: 'p1_1_6',
    toC: { g: 1, s: 1, p: 6 },
    mission: 'transport',
    ships: { sc: 1 },
    cargo: { m: 0, c: 0, d: 0 },
    dep: now - 300,
    arr: now - 200,
    ret: now + 100,
    state: 'out',
    recalled: false,
    fuel: 0,
  });

  function world() {
    const ctx = testCtx(1_000_000);
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna', { p: 5 });
    addPlanet(ctx, 'u_Anna', { p: 6 });
    return ctx;
  }

  it('keeps a fleet that ran and is due again unchanged, passes over it and alarms the admin once', () => {
    const ctx = world();
    const now = ctx.now();
    const f = { ...due(now), id: 'stuck' };
    ctx.fleets.save(f);
    // A later fleet, due after the stuck one: it still runs in this tick.
    ctx.fleets.save({ ...due(now), id: 'next', arr: now - 100 });
    // Every save of the stuck fleet is lost: it stays as it was.
    const fleets = Object.create(ctx.fleets, {
      save: {
        value: (x: Fleet) =>
          x.id === 'stuck' ? undefined : ctx.fleets.save(x),
      },
    });
    const logs: [string, unknown][] = [];
    const log = (m: string, e: unknown) => logs.push([m, e]);
    expect(tick({ ...ctx, fleets }, log)).toBe(2);
    expect(ctx.fleets.get('stuck')).toEqual(f);
    expect(ctx.fleets.get('next')!.state).toBe('back');
    expect(logs).toEqual([
      [
        `The fleet stuck out ${f.arr} did not move on; it is kept and skipped`,
        new Error(`Stuck event: fleet stuck out ${f.arr}`),
      ],
    ]);
    // The next tick tries again and alarms no second time.
    expect(tick({ ...ctx, fleets }, log)).toBe(1);
    expect(logs).toHaveLength(1);
    expect(ctx.fleets.get('stuck')).toEqual(f);
  });

  it('keeps a planned start that ran and is due again, and alarms once', () => {
    const ctx = world();
    const now = ctx.now();
    const row = { id: 'u-stuck', start: { at: now - 1 } };
    const unions = Object.create(ctx.unions, {
      dueStarts: { value: () => [row] },
      get: { value: () => null },
    });
    const logs: string[] = [];
    const tx = (() => undefined) as typeof ctx.tx;
    expect(tick({ ...ctx, tx, unions }, (m) => logs.push(m))).toBe(1);
    expect(logs).toEqual([
      'The union u-stuck start did not move on; it is kept and skipped',
    ]);
  });

  it('stops quietly when a listed fleet is no longer due by the time it runs', () => {
    const ctx = world();
    const f = due(ctx.now());
    ctx.fleets.save(f);
    const later = { ...f, arr: ctx.now() + 1000 };
    const fleets = Object.create(ctx.fleets, { get: { value: () => later } });
    const logs: string[] = [];
    expect(tick({ ...ctx, fleets }, (m) => logs.push(m))).toBe(0);
    expect(logs).toEqual([]);
    expect(ctx.fleets.get('f1')).toEqual(f);
  });

  it('runs a start before a fleet that is due later', () => {
    const ctx = world();
    const now = ctx.now();
    ctx.fleets.save(due(now));
    const order: string[] = [];
    const row = { id: 'u1', start: { at: now - 250 } };
    let listed = true;
    const unions = Object.create(ctx.unions, {
      dueStarts: { value: () => (listed ? [row] : []) },
      get: {
        value: () => {
          order.push('start');
          listed = false;
          return null;
        },
      },
    });
    const fleets = Object.create(ctx.fleets, {
      get: { value: (id: string) => (order.push(id), ctx.fleets.get(id)) },
    });
    tick({ ...ctx, unions, fleets });
    expect(order.slice(0, 2)).toEqual(['start', 'f1']);
  });
});

describe('the daily state (#556, 7)', () => {
  it('reads the clock once: the day, the streak and the reward of one moment', () => {
    // The reward day changes at 00:05 UTC since #479: the boundary is DAY + REWARD_SHIFT.
    const boundary = DAY + REWARD_SHIFT;
    const ctx = testCtx(boundary - 1);
    ctx.admin.putSettings([['roundStart', REWARD_SHIFT]]);
    const u = addUser(ctx, 'Anna');
    addPlanet(ctx, u.id, { b: { metal: 5, crystal: 3, solar: 8 } });
    const rules = { ...roundRules(ctx), achievements: 0, daily: 1 };
    // The first reading is a millisecond before the boundary, every later one
    // after it.
    let reads = 0;
    ctx.now = () => (reads++ ? boundary : boundary - 1);
    const daily = achievementState(ctx, u, rules).daily!;
    expect(daily.day).toBe(1);
    // A read counts the day in what it shows and stores nothing (D3 of #480).
    expect(daily.streak).toBe(1);
    expect(
      ctx.db.prepare('SELECT count(*) FROM daily_rewards').pluck().get(),
    ).toBe(0);
  });
});
