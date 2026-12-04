import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// Progress, claims and the daily reward (#480, D7: the SQL of game/achievements.ts).
function one() {
  const ctx = testCtx();
  addUser(ctx, 'Anna');
  addUser(ctx, 'Bert');
  return ctx;
}

describe('achievements repository', () => {
  it('raises a metric only upward and counts one more with bump', () => {
    const ctx = one();
    ctx.achievements.raise('u_Anna', 'research:a', 3);
    ctx.achievements.raise('u_Anna', 'research:a', 2);
    ctx.achievements.bump('u_Anna', 'fleet:send');
    ctx.achievements.bump('u_Anna', 'fleet:send');
    expect(ctx.achievements.progress('u_Anna')).toEqual({
      'research:a': 3,
      'fleet:send': 2,
    });
    expect(ctx.achievements.progress('u_Bert')).toEqual({});
    ctx.db.close();
  });

  it('claims an achievement once, per player', () => {
    const ctx = one();
    expect(ctx.achievements.claim('u_Anna', 'x')).toBe(true);
    expect(ctx.achievements.claim('u_Anna', 'x')).toBe(false);
    expect(ctx.achievements.claim('u_Bert', 'x')).toBe(true);
    expect(ctx.achievements.claimed('u_Anna')).toEqual(['x']);
    ctx.db.close();
  });

  it('counts days for the streak: next day goes on, a gap restarts, an earlier day changes nothing', () => {
    const ctx = one();
    expect(ctx.achievements.daily('u_Anna')).toBeUndefined();
    expect(ctx.achievements.recordDay('u_Anna', 10)).toEqual({
      streak: 1,
      claimed_day: null,
      last_day: 10,
    });
    expect(ctx.achievements.recordDay('u_Anna', 11).streak).toBe(2);
    expect(ctx.achievements.recordDay('u_Anna', 11).streak).toBe(2);
    expect(ctx.achievements.recordDay('u_Anna', 5)).toMatchObject({
      streak: 2,
      last_day: 11,
    });
    expect(ctx.achievements.recordDay('u_Anna', 20)).toMatchObject({
      streak: 1,
      last_day: 20,
    });
    ctx.db.close();
  });

  it('claims the day once, and only the last counted day', () => {
    const ctx = one();
    ctx.achievements.recordDay('u_Anna', 10);
    expect(ctx.achievements.claimDay('u_Anna', 11)).toBe(false);
    expect(ctx.achievements.claimDay('u_Anna', 10)).toBe(true);
    expect(ctx.achievements.claimDay('u_Anna', 10)).toBe(false);
    expect(ctx.achievements.daily('u_Anna')?.claimed_day).toBe(10);
    ctx.db.close();
  });
});
