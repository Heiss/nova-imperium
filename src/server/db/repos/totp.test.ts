import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// The authenticator rows (#480, D7: the SQL of authenticator.ts).
describe('totp repository', () => {
  it('begins, counts a wrong code, confirms and removes', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    expect(ctx.totp.get('u_Anna')).toBeUndefined();
    ctx.totp.begin('u_Anna', 'sealed1', 100);
    expect(ctx.totp.get('u_Anna')).toMatchObject({
      secret: 'sealed1',
      confirmed: 0,
      created: 100,
      last_step: null,
      attempts: 0,
    });
    ctx.totp.countAttempt('u_Anna');
    expect(ctx.totp.get('u_Anna')?.attempts).toBe(1);
    ctx.totp.confirm('u_Anna', 7);
    expect(ctx.totp.get('u_Anna')).toMatchObject({
      confirmed: 1,
      last_step: 7,
      attempts: 0,
    });
    ctx.totp.takeStep('u_Anna', 8);
    expect(ctx.totp.get('u_Anna')?.last_step).toBe(8);
    ctx.totp.remove('u_Anna');
    expect(ctx.totp.get('u_Anna')).toBeUndefined();
    ctx.db.close();
  });

  it('a new setup replaces an earlier one and resets the counters', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.totp.begin('u_Anna', 'one', 1);
    ctx.totp.countAttempt('u_Anna');
    ctx.totp.begin('u_Anna', 'two', 2);
    expect(ctx.totp.get('u_Anna')).toMatchObject({
      secret: 'two',
      created: 2,
      attempts: 0,
      last_step: null,
    });
    ctx.db.close();
  });
});
