import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// The authenticator rows (#480, D7: the SQL of authenticator.ts).
describe('totp repository', () => {
  it('begins, counts a wrong code, confirms and removes', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    expect(context.totp.find('u_Anna')).toBeUndefined();
    context.totp.begin('u_Anna', 'sealed1', 100);
    expect(context.totp.find('u_Anna')).toMatchObject({
      secret: 'sealed1',
      confirmed: 0,
      created: 100,
      last_step: null,
      attempts: 0,
    });
    context.totp.countAttempt('u_Anna');
    expect(context.totp.find('u_Anna')?.attempts).toBe(1);
    context.totp.confirm('u_Anna', 7);
    expect(context.totp.find('u_Anna')).toMatchObject({
      confirmed: 1,
      last_step: 7,
      attempts: 0,
    });
    context.totp.takeStep('u_Anna', 8);
    expect(context.totp.find('u_Anna')?.last_step).toBe(8);
    context.totp.remove('u_Anna');
    expect(context.totp.find('u_Anna')).toBeUndefined();
    context.db.close();
  });

  it('a new setup replaces an earlier world and resets the counters', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    context.totp.begin('u_Anna', 'world', 1);
    context.totp.countAttempt('u_Anna');
    context.totp.begin('u_Anna', 'two', 2);
    expect(context.totp.find('u_Anna')).toMatchObject({
      secret: 'two',
      created: 2,
      attempts: 0,
      last_step: null,
    });
    context.db.close();
  });
});
