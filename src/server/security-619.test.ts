// The security findings of #619 (audit of 2026-12-01), each pinned by a test
// that failed before its fix: the second factor is no longer open to brute
// force by new logins, an admin does not reset the app of an admin, a session
// without „angemeldet bleiben“ ends within hours, the map of the rate limit
// has a size, a passkey is removed only with the password and the TOTP code
// is compared in constant time.
import { describe, expect, it, vi } from 'vitest';
import {
  CODE_LOCKED,
  CodeLocked,
  completeLogin,
  issueAppLogin,
  issueLoginCode,
  purgeAccountTokens,
  resendLoginCode,
} from './account-security.ts';
import { GameError } from './game/context.ts';
import { addUser, testCtx } from './test-helpers.ts';
import { RateLimiter } from './http/rate-limit.ts';
import { hotp, newSecret, stepOf, unbase32, verifyTotp } from './totp.ts';

const timingSafe = vi.hoisted(() => vi.fn());
vi.mock('node:crypto', async (original) => {
  const real = await original<typeof import('node:crypto')>();
  return {
    ...(await import('../test/scrypt-memo.ts')).memoScrypt(real),
    randomInt: () => 42,
    timingSafeEqual: (a: Uint8Array, b: Uint8Array) => {
      timingSafe(Buffer.from(a).toString(), Buffer.from(b).toString());
      return real.timingSafeEqual(a, b);
    },
  };
});

const MINUTE = 60_000;
const WRONG = '000001';

/** A mail sign-in, and `n` wrong codes on it. */
function wrongCodes(ctx: ReturnType<typeof testCtx>, uid: string, n: number) {
  const { challenge } = issueLoginCode(ctx, uid);
  for (let i = 0; i < n; i++)
    expect(() => completeLogin(ctx, challenge, WRONG)).toThrow(GameError);
  return challenge;
}

describe('#619 1: the second factor is no brute force target', () => {
  it('counts the wrong codes of an account across new sign-ins and locks it after ten', () => {
    const ctx = testCtx();
    const { id } = addUser(ctx, 'Pilot');
    wrongCodes(ctx, id, 5);
    // A new password login before did reset the counter; it must not.
    wrongCodes(ctx, id, 4);
    const challenge = issueLoginCode(ctx, id).challenge;
    // The tenth wrong code is the one that locks: it names the account, so
    // its owner can be told.
    expect(() => completeLogin(ctx, challenge, WRONG)).toThrow(CodeLocked);
    // The account is locked: no new sign-in code, and the right code of the
    // sign-in under way is refused as well.
    expect(() => issueLoginCode(ctx, id)).toThrow(new GameError(CODE_LOCKED));
    expect(() => issueAppLogin(ctx, id)).toThrow(new GameError(CODE_LOCKED));
    expect(() => completeLogin(ctx, challenge, '000042')).toThrow(
      new GameError(CODE_LOCKED),
    );
  });

  it('opens again after the lock, and a right code clears the count', () => {
    const ctx = testCtx();
    const { id } = addUser(ctx, 'Pilot');
    wrongCodes(ctx, id, 5);
    wrongCodes(ctx, id, 5);
    ctx.clock.t += 15 * MINUTE - 1;
    expect(() => issueLoginCode(ctx, id)).toThrow(new GameError(CODE_LOCKED));
    ctx.clock.t += 1;
    const { challenge } = issueLoginCode(ctx, id);
    expect(completeLogin(ctx, challenge, '000042').id).toBe(id);
    // Cleared by the success: nine more wrong codes do not lock.
    wrongCodes(ctx, id, 5);
    wrongCodes(ctx, id, 4);
    expect(() => issueLoginCode(ctx, id)).not.toThrow();
  });

  it('keeps failures that are less than a day old', () => {
    const ctx = testCtx();
    const { id } = addUser(ctx, 'Pilot');
    wrongCodes(ctx, id, 5);
    wrongCodes(ctx, id, 4);
    ctx.clock.t += 24 * 60 * MINUTE - 1;
    const challenge = issueLoginCode(ctx, id).challenge;
    expect(() => completeLogin(ctx, challenge, WRONG)).toThrow(CodeLocked);
  });

  it('sends no new code to a locked account', () => {
    const ctx = testCtx();
    const { id } = addUser(ctx, 'Pilot');
    const { challenge } = issueLoginCode(ctx, id);
    ctx.clock.t += 60_000;
    ctx.db
      .prepare(
        'INSERT INTO login_failures (user_id, failures, at, locked_until) VALUES (?, 0, ?, ?)',
      )
      .run(id, ctx.clock.t, ctx.clock.t + MINUTE);
    expect(() => resendLoginCode(ctx, challenge)).toThrow(
      new GameError(CODE_LOCKED),
    );
  });

  it('forgets failures older than a day, and purges what is over', () => {
    const ctx = testCtx();
    const { id } = addUser(ctx, 'Pilot');
    wrongCodes(ctx, id, 5);
    wrongCodes(ctx, id, 4);
    ctx.clock.t += 24 * 60 * MINUTE;
    wrongCodes(ctx, id, 5);
    expect(() => issueLoginCode(ctx, id)).not.toThrow();
    ctx.clock.t += 24 * 60 * MINUTE;
    purgeAccountTokens(ctx);
    expect(
      ctx.db.prepare('SELECT COUNT(*) AS n FROM login_failures').get(),
    ).toEqual({ n: 0 });
  });
});

describe('#619 4: the rate-limit map has a size', () => {
  it('drops the oldest address when full, after the windows that are over', () => {
    const clock = { t: 0 };
    const r = new RateLimiter(5, 100, () => clock.t, 3);
    r.limited('a');
    clock.t = 10;
    r.limited('b');
    r.limited('c');
    r.limited('d');
    expect(r.size).toBe(3);
    // `a` was the oldest and is gone: it starts a new window.
    for (let i = 0; i < 5; i++) r.limited('a');
    expect(r.limited('a')).toBe(true);
    expect(r.size).toBe(3);
    // Windows that are over go first, nobody active is dropped for them.
    clock.t = 500;
    r.limited('x');
    expect(r.size).toBe(1);
  });
});

describe('#619 6: the TOTP code is compared in constant time', () => {
  it('compares every step of the window with timingSafeEqual, whatever fits', () => {
    const secret = newSecret();
    const now = 1_000_000_000_000;
    const key = unbase32(secret)!;
    const at = stepOf(now);
    const right = hotp(key, at);
    timingSafe.mockClear();
    expect(verifyTotp(secret, right, now, null)).toBe(at);
    expect(timingSafe.mock.calls).toEqual([
      [hotp(key, at - 1), right],
      [right, right],
      [hotp(key, at + 1), right],
    ]);
    timingSafe.mockClear();
    expect(verifyTotp(secret, '000000', now, null)).toBeNull();
    expect(timingSafe).toHaveBeenCalledTimes(3);
  });
});
