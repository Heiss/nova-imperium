import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// Progress, claims and the daily reward (#480, D7: the SQL of game/achievements.ts).
function world() {
  const context = testCtx();
  addUser(context, 'Anna');
  addUser(context, 'Bert');
  return context;
}

describe('achievements repository', () => {
  it('raises a metric only upward and counts world more with bump', () => {
    const context = world();
    context.achievements.raise('u_Anna', 'research:a', 3);
    context.achievements.raise('u_Anna', 'research:a', 2);
    context.achievements.bump('u_Anna', 'fleet:send');
    context.achievements.bump('u_Anna', 'fleet:send');
    expect(context.achievements.progress('u_Anna')).toEqual({
      'research:a': 3,
      'fleet:send': 2,
    });
    expect(context.achievements.progress('u_Bert')).toEqual({});
    context.db.close();
  });

  it('claims an achievement once, per player', () => {
    const context = world();
    expect(context.achievements.claim('u_Anna', 'x')).toBe(true);
    expect(context.achievements.claim('u_Anna', 'x')).toBe(false);
    expect(context.achievements.claim('u_Bert', 'x')).toBe(true);
    expect(context.achievements.claimed('u_Anna')).toEqual(['x']);
    context.db.close();
  });

  it('counts days for the streak: next day goes on, a gap restarts, an earlier day changes nothing', () => {
    const context = world();
    expect(context.achievements.daily('u_Anna')).toBeUndefined();
    expect(context.achievements.recordDay('u_Anna', 10)).toEqual({
      streak: 1,
      claimed_day: null,
      last_day: 10,
    });
    expect(context.achievements.recordDay('u_Anna', 11).streak).toBe(2);
    expect(context.achievements.recordDay('u_Anna', 11).streak).toBe(2);
    expect(context.achievements.recordDay('u_Anna', 5)).toMatchObject({
      streak: 2,
      last_day: 11,
    });
    expect(context.achievements.recordDay('u_Anna', 20)).toMatchObject({
      streak: 1,
      last_day: 20,
    });
    context.db.close();
  });

  it('claims the day once, and only the last counted day', () => {
    const context = world();
    context.achievements.recordDay('u_Anna', 10);
    expect(context.achievements.claimDay('u_Anna', 11)).toBe(false);
    expect(context.achievements.claimDay('u_Anna', 10)).toBe(true);
    expect(context.achievements.claimDay('u_Anna', 10)).toBe(false);
    expect(context.achievements.daily('u_Anna')?.claimed_day).toBe(10);
    context.db.close();
  });
});
