// The authenticator app of an account (#401, owner, 2026-11-25): a further
// second factor (97b). With one set up, a sign-in with the password asks for
// its code and never for a mail code (102a); a lost app is reset by the admin
// only (103c); „Passwort vergessen“ asks for its code too and keeps it (104).
// The secret is stored sealed (#620, replacing 127a) in the table `totp`
// that no reader of `users` sees; it never leaves the server but once, as
// the address of the QR code at the setup.
import type { AccountDeletion } from './db/account-deletion.ts';
import { passwordMatches } from './auth.ts';
import type { User } from './db/repos/players.ts';
import type { TotpRow } from './db/repos/totp.ts';
import type { RoundReset } from './db/round-reset.ts';
import { fail, type Ctx } from './game/context.ts';
import { newSecret, otpauthUri, verifyTotp } from './totp.ts';

/** A setup shown but not confirmed lasts ten minutes, as a mail code. */
const SETUP_LIFE = 10 * 60_000;
const ATTEMPTS = 5;

/** A wrong code of the app, also after too many (owner, 2026-11-25, 137a). */
export const WRONG_APP_CODE = 'Der Code der Authenticator-App ist ungültig.';
/** A request the page does not send: a setup while one is set up. */
const REFUSED = 'Anfrage abgelehnt.';

type Row = TotpRow;

/** Where the secret of an account is sealed (#620). */
const placeOf = (uid: string): string => `totp:${uid}`;

/** The row of the account, its secret opened (#620). */
function rowOf(ctx: Ctx, uid: string): Row | undefined {
  const row = ctx.totp.find(uid);
  return row && { ...row, secret: ctx.vault.open(row.secret, placeOf(uid)) };
}

/** Whether the account signs in with the code of its app. */
export const hasAuthenticator = (ctx: Ctx, uid: string): boolean =>
  rowOf(ctx, uid)?.confirmed === 1;

/**
 * Takes a code of the set-up app: a step after the last one taken, which
 * becomes the last; false for a wrong or used code, or no app.
 */
export function takeAppCode(ctx: Ctx, uid: string, code: unknown): boolean {
  const row = rowOf(ctx, uid);
  if (row?.confirmed !== 1) return false;
  const step = verifyTotp(row.secret, code, ctx.wall(), row.last_step);
  if (step === null) return false;
  ctx.totp.takeStep(uid, step);
  return true;
}

/** „Einrichten“: a new secret, shown once as the address of the QR code. */
export function beginSetup(
  ctx: Ctx,
  user: User,
): { uri: string; secret: string } {
  if (hasAuthenticator(ctx, user.id)) return fail(REFUSED);
  const secret = newSecret();
  ctx.totp.begin(user.id, ctx.vault.seal(secret, placeOf(user.id)), ctx.wall());
  return { uri: otpauthUri(secret, user.name), secret };
}

/**
 * The first code of the app confirms the setup; from then on the account
 * signs in with it, and a sign-in by mail code under way ends. A wrong code
 * counts; the fifth ends the setup.
 */
export function confirmSetup(ctx: Ctx, user: User, code: unknown): void {
  const row = rowOf(ctx, user.id);
  if (!row || row.confirmed === 1 || row.created + SETUP_LIFE <= ctx.wall())
    return fail(WRONG_APP_CODE);
  const step = verifyTotp(row.secret, code, ctx.wall(), null);
  if (step === null) {
    if (row.attempts + 1 >= ATTEMPTS) ctx.totp.remove(user.id);
    else ctx.totp.countAttempt(user.id);
    return fail(WRONG_APP_CODE);
  }
  // A sign-in by mail code under way in another browser ends with it (102a).
  ctx.tx(() => {
    ctx.totp.confirm(user.id, step);
    ctx.db
      .prepare(
        "DELETE FROM account_tokens WHERE user_id = ? AND purpose = 'login'",
      )
      .run(user.id);
  });
}

/** „Entfernen“ asks for the password and a code of the app (text 4). */
export function removeAuthenticator(
  ctx: Ctx,
  user: User,
  password: unknown,
  code: unknown,
): void {
  if (!passwordMatches(user, String(password ?? '')))
    return fail('Das bisherige Passwort ist falsch.');
  if (!takeAppCode(ctx, user.id, code)) return fail(WRONG_APP_CODE);
  ctx.totp.remove(user.id);
}

/** The admin resets a lost app (103c); the account signs in by mail again. */
export function resetAuthenticator(ctx: Ctx, uid: string): void {
  ctx.totp.remove(uid);
}

/** The app of an account stays across rounds, as the account does. */
export const roundReset = [{ keeps: ['totp'] }] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'totp',
    handling: 'cascade',
    reason: 'the authenticator of the account',
  },
] satisfies readonly AccountDeletion[];
