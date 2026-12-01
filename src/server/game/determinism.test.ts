// Determinism of the server (#556): one clock per action (1), the events a
// tick creates run in the same tick (2), the daily state reads the clock once
// (7). The tie order (3) is tested in fleets.test.ts and union-start.test.ts.
import { describe, expect, it } from 'vitest';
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

describe('the daily state (#556, 7)', () => {
  it('reads the clock once: the day, the streak and the reward of one moment', () => {
    const ctx = testCtx(DAY - 1);
    ctx.admin.putSettings([['roundStart', 0]]);
    const u = addUser(ctx, 'Anna');
    addPlanet(ctx, u.id, { b: { metal: 5, crystal: 3, solar: 8 } });
    const rules = { ...roundRules(ctx), achievements: false, daily: true };
    // The first reading is a millisecond before midnight, every later one
    // after it.
    let reads = 0;
    ctx.now = () => (reads++ ? DAY : DAY - 1);
    const daily = achievementState(ctx, u, rules).daily!;
    expect(daily.day).toBe(1);
    expect(
      ctx.db.prepare('SELECT last_day FROM daily_rewards').pluck().get(),
    ).toBe(0);
  });
});
