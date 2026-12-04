import type { AccountDeletion } from './db/account-deletion.ts';
import { randomInt, timingSafeEqual } from 'node:crypto';
import {
  hashToken,
  newToken,
  passwordFields,
  passwordMatches,
  validatePassword,
} from './auth.ts';
import {
  hasAuthenticator,
  takeAppCode,
  WRONG_APP_CODE,
} from './authenticator.ts';
import { RESEND_AFTER } from '../core/login-code.ts';
import { NUMBERS } from './config.ts';
import type { User } from './db/repos/players.ts';
import { fail, GameError, type Ctx } from './game/context.ts';
import type { RoundReset } from './db/round-reset.ts';

const RESET_LIFE = 30 * 60_000;
const CODE_LIFE = 10 * 60_000;
const CODE_ATTEMPTS = 5;
const RESET_COOLDOWN = 60_000;
/** Wrong codes of one account, over all its sign-ins, that lock the code login (#619). */
const CODE_FAILURES = 10;
/** How long the code login of an account stays locked [V]. */
const CODE_LOCK = 15 * 60_000;
/** Failures older than this count no more [V]. */
const FAILURE_LIFE = 24 * 3_600_000;

/** The code login of the account is locked after too many wrong codes (#619). */
export const CODE_LOCKED =
  'Zu viele falsche Codes – die Anmeldung mit Code ist für 15 Minuten gesperrt.';

/** The tenth wrong code: the lock begins now, and the owner is to be told (#619). */
export class CodeLocked extends GameError {
  readonly user: User;
  constructor(user: User) {
    super(CODE_LOCKED);
    this.user = user;
  }
}

/** Whether the code login of the account is locked: no new code, no code taken. */
function codeLocked(ctx: Ctx, uid: string): boolean {
  return (
    ctx.db
      .prepare(
        'SELECT 1 FROM login_failures WHERE user_id = ? AND locked_until > ?',
      )
      .get(uid, ctx.wall()) !== undefined
  );
}

const refuseWhileLocked = (ctx: Ctx, uid: string): void => {
  if (codeLocked(ctx, uid)) fail(CODE_LOCKED);
};

/**
 * Counts a wrong code against the account, not against the sign-in: a new
 * login with the password does not reset it (#619). The tenth within a day
 * locks the code login for a quarter of an hour; true when it locks now.
 */
function countFailure(ctx: Ctx, uid: string): boolean {
  const now = ctx.wall();
  const row = ctx.db
    .prepare('SELECT failures, at FROM login_failures WHERE user_id = ?')
    .get(uid) as { failures: number; at: number } | undefined;
  const failures = (row && row.at + FAILURE_LIFE > now ? row.failures : 0) + 1;
  const locks = failures >= CODE_FAILURES;
  ctx.db
    .prepare(
      `INSERT INTO login_failures (user_id, failures, at, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET failures = excluded.failures,
         at = excluded.at, locked_until = excluded.locked_until`,
    )
    .run(uid, locks ? 0 : failures, now, locks ? now + CODE_LOCK : 0);
  return locks;
}

interface AccountToken {
  token_hash: string;
  user_id: string;
  code_hash: string | null;
  attempts: number;
}

function saveToken(
  ctx: Ctx,
  uid: string,
  purpose: 'reset' | 'login',
  token: string,
  life: number,
  code: string | null,
): void {
  ctx.db
    .prepare(
      `
    INSERT INTO account_tokens (token_hash, user_id, purpose, code_hash, expires)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id) WHERE purpose = 'login' DO UPDATE SET
      token_hash = excluded.token_hash, code_hash = excluded.code_hash,
      expires = excluded.expires, attempts = 0
  `,
    )
    .run(hashToken(token), uid, purpose, code, ctx.wall() + life);
}

export function issueReset(
  ctx: Ctx,
  raw: unknown,
): { email: string; token: string } | null {
  const email = String(raw ?? '')
    .trim()
    .toLowerCase();
  const user = ctx.players.byEmail(email);
  const address = user?.email;
  if (!user || !address) return null;
  return ctx.tx(() => {
    const pending = ctx.db
      .prepare(
        "SELECT 1 FROM account_tokens WHERE user_id = ? AND purpose = 'reset' AND expires > ?",
      )
      .get(user.id, ctx.wall() + RESET_LIFE - RESET_COOLDOWN);
    if (pending) return null;
    const token = newToken();
    saveToken(ctx, user.id, 'reset', token, RESET_LIFE, null);
    return { email: address, token };
  });
}

function replacePassword(
  ctx: Ctx,
  user: User,
  password: string,
  minimum: number,
): void {
  validatePassword(password, minimum);
  const { pw, salt } = passwordFields(password);
  const update = ctx.db
    .prepare(
      'UPDATE users SET pw_hash = ?, salt = ? WHERE id = ? AND pw_hash = ? AND salt = ?',
    )
    .run(pw, salt, user.id, user.pw, user.salt);
  if (!update.changes) fail('Das Passwort wurde bereits geändert.');
  ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  ctx.db.prepare('DELETE FROM account_tokens WHERE user_id = ?').run(user.id);
}

export function changePassword(
  ctx: Ctx,
  user: User,
  old: unknown,
  next: unknown,
  minimum: number = NUMBERS.passwordMinLength.def,
): void {
  if (!passwordMatches(user, String(old ?? '')))
    fail('Das bisherige Passwort ist falsch.');
  ctx.tx(() => replacePassword(ctx, user, String(next ?? ''), minimum));
}

/** The account of a live reset link: known, not expired, not used up. */
function resetUserOf(ctx: Ctx, token: unknown): User | null {
  const record = ctx.db
    .prepare(
      "SELECT user_id FROM account_tokens WHERE token_hash = ? AND purpose = 'reset' AND expires > ? AND attempts < ?",
    )
    .get(hashToken(String(token ?? '')), ctx.wall(), CODE_ATTEMPTS) as
    Pick<AccountToken, 'user_id'> | undefined;
  return (record && ctx.players.get(record.user_id)) ?? null;
}

/** Whether the page of a reset link asks for the code of the app (text 6, 104). */
export const resetNeedsApp = (ctx: Ctx, token: unknown): boolean => {
  const user = resetUserOf(ctx, token);
  return user !== null && hasAuthenticator(ctx, user.id);
};

/**
 * The new password of a reset link. With an authenticator app the link alone
 * sets none: the code of the app is asked too, a wrong one counts like a
 * wrong mail code, and the app stays (104, #401).
 */
export function resetPassword(
  ctx: Ctx,
  token: unknown,
  next: unknown,
  minimum: number = NUMBERS.passwordMinLength.def,
  appCode?: unknown,
): void {
  const user = resetUserOf(ctx, token);
  if (!user) return fail('Dieser Link ist ungültig oder abgelaufen.');
  const password = String(next ?? '');
  if (hasAuthenticator(ctx, user.id)) {
    // A code is taken only for a password that will be set.
    validatePassword(password, minimum);
    if (!ctx.tx(() => takeAppCode(ctx, user.id, appCode))) {
      ctx.db
        .prepare(
          "UPDATE account_tokens SET attempts = attempts + 1 WHERE token_hash = ? AND purpose = 'reset'",
        )
        .run(hashToken(String(token ?? '')));
      return fail(WRONG_APP_CODE);
    }
  }
  ctx.tx(() => {
    replacePassword(ctx, user, password, minimum);
    ctx.db.prepare('DELETE FROM passkeys WHERE user_id = ?').run(user.id);
  });
}

/** Six digits, the code of a sign-in mail. */
const newCode = (): string => String(randomInt(1_000_000)).padStart(6, '0');

/**
 * A sign-in that waits for the code of the authenticator app (102a, #401):
 * the challenge of the browser as for a mail code, but no mail code (its
 * `code_hash` is empty), so the code of the app is the only way in.
 */
export function issueAppLogin(ctx: Ctx, uid: string): string {
  refuseWhileLocked(ctx, uid);
  const challenge = newToken();
  saveToken(ctx, uid, 'login', challenge, CODE_LIFE, null);
  return challenge;
}

export function issueLoginCode(
  ctx: Ctx,
  uid: string,
): { challenge: string; code: string } {
  refuseWhileLocked(ctx, uid);
  const challenge = newToken();
  const code = newCode();
  // The high-entropy challenge is sent to the client but not stored in the DB.
  saveToken(
    ctx,
    uid,
    'login',
    challenge,
    CODE_LIFE,
    hashToken(challenge + code),
  );
  return { challenge, code };
}

/** What the check of a code found: the account that signed in, or why not. */
interface Verdict {
  user?: User;
  /** The wrong code was the one that locked the account just now. */
  locked?: User;
  /** The account was locked before. */
  refused?: boolean;
}

function verifyCode(ctx: Ctx, challenge: string, code: string): Verdict {
  const hash = hashToken(challenge);
  const record = liveLogin(ctx, challenge);
  if (!record) return {};
  if (codeLocked(ctx, record.user_id)) return { refused: true };
  if (!codeFits(ctx, record, challenge, code)) {
    ctx.db
      .prepare(
        'UPDATE account_tokens SET attempts = attempts + 1 WHERE token_hash = ?',
      )
      .run(hash);
    const user = ctx.players.get(record.user_id);
    return countFailure(ctx, record.user_id) && user ? { locked: user } : {};
  }
  ctx.db.prepare('DELETE FROM account_tokens WHERE token_hash = ?').run(hash);
  ctx.db
    .prepare('DELETE FROM login_failures WHERE user_id = ?')
    .run(record.user_id);
  return { user: ctx.players.get(record.user_id) ?? undefined };
}

/** The code of the mail, or of the app for a sign-in without a mail code. */
function codeFits(
  ctx: Ctx,
  record: AccountToken,
  challenge: string,
  code: string,
): boolean {
  if (record.code_hash === null) return takeAppCode(ctx, record.user_id, code);
  // An account with the app never signs in by mail code (102a), also with
  // one sent before the app was set up.
  if (hasAuthenticator(ctx, record.user_id)) return false;
  const expected = Buffer.from(record.code_hash, 'hex');
  const actual = Buffer.from(hashToken(challenge + code), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Whether the sign-in of this browser waits for the code of the app (102a). */
export const appLoginPending = (ctx: Ctx, challenge: unknown): boolean =>
  typeof challenge === 'string' &&
  liveLogin(ctx, challenge)?.code_hash === null;

/** A live sign-in by mail code: the challenge is known, not used, not expired, not used up. */
function liveLogin(
  ctx: Ctx,
  challenge: string,
): (AccountToken & { expires: number }) | undefined {
  return ctx.db
    .prepare(
      "SELECT * FROM account_tokens WHERE token_hash = ? AND purpose = 'login' AND expires > ? AND attempts < ?",
    )
    .get(hashToken(challenge), ctx.wall(), CODE_ATTEMPTS) as
    (AccountToken & { expires: number }) | undefined;
}

/** Whether the sign-in of this browser waits for its code (129a, #401). */
export const loginPending = (ctx: Ctx, challenge: unknown): boolean =>
  typeof challenge === 'string' && liveLogin(ctx, challenge) !== undefined;

/** „Zurück zum Login“: the sign-in under way ends (#401). */
export function cancelLogin(ctx: Ctx, challenge: unknown): void {
  if (typeof challenge !== 'string') return;
  ctx.db
    .prepare(
      "DELETE FROM account_tokens WHERE token_hash = ? AND purpose = 'login'",
    )
    .run(hashToken(challenge));
}

/**
 * A new code for a sign-in under way, on the same challenge (101b, #401): the
 * old code is void, the ten minutes start again, the failed attempts stay. A
 * code is sent once in 30 s; an earlier ask sends nothing (null), as the
 * button comes only after 30 s. An unknown, expired or used-up challenge is
 * refused like a wrong code.
 */
export function resendLoginCode(
  ctx: Ctx,
  challenge: unknown,
): { user: User; code: string } | null {
  const c = String(challenge ?? '');
  const now = ctx.wall();
  const record = liveLogin(ctx, c);
  const user = record && ctx.players.get(record.user_id);
  // A sign-in with the app has no mail code and no way out by mail (102a),
  // nor has an account whose app was set up after the mail was sent.
  if (
    !record ||
    !user ||
    record.code_hash === null ||
    hasAuthenticator(ctx, user.id)
  )
    return fail('Der Anmeldecode ist ungültig oder abgelaufen.');
  refuseWhileLocked(ctx, user.id);
  // The code was sent when its ten minutes began.
  if (now < record.expires - CODE_LIFE + RESEND_AFTER) return null;
  const code = newCode();
  ctx.db
    .prepare(
      'UPDATE account_tokens SET code_hash = ?, expires = ? WHERE token_hash = ?',
    )
    .run(hashToken(c + code), now + CODE_LIFE, record.token_hash);
  return { user, code };
}

export function completeLogin(
  ctx: Ctx,
  challenge: unknown,
  code: unknown,
): User {
  const verdict = ctx.tx(() =>
    verifyCode(ctx, String(challenge ?? ''), String(code ?? '').trim()),
  );
  if (verdict.user) return verdict.user;
  if (verdict.locked) throw new CodeLocked(verdict.locked);
  if (verdict.refused) return fail(CODE_LOCKED);
  // A sign-in with the app has the text of the app, also once its attempts
  // are used up (owner, 2026-11-25, 137a).
  return fail(
    appLogin(ctx, challenge)
      ? WRONG_APP_CODE
      : 'Der Anmeldecode ist ungültig oder abgelaufen.',
  );
}

/** Whether a challenge was a sign-in with the app, used up or not. */
const appLogin = (ctx: Ctx, challenge: unknown): boolean =>
  typeof challenge === 'string' &&
  (
    ctx.db
      .prepare(
        "SELECT code_hash FROM account_tokens WHERE token_hash = ? AND purpose = 'login'",
      )
      .get(hashToken(challenge)) as { code_hash: string | null } | undefined
  )?.code_hash === null;

export function purgeAccountTokens(ctx: Ctx): void {
  ctx.db
    .prepare('DELETE FROM account_tokens WHERE expires <= ?')
    .run(ctx.wall());
  ctx.db
    .prepare(
      'DELETE FROM login_failures WHERE at + ? <= ? AND locked_until <= ?',
    )
    .run(FAILURE_LIFE, ctx.wall(), ctx.wall());
}

export const roundReset = [
  { keeps: ['account_tokens', 'login_failures'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'account_tokens',
    handling: 'cascade',
    reason: 'the login codes and tokens of the account',
  },
  {
    table: 'login_failures',
    handling: 'cascade',
    reason: 'the failed second-factor attempts of the account',
  },
] satisfies readonly AccountDeletion[];
