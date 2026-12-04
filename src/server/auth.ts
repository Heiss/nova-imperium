// Accounts, sessions and invitations. Passwords are hashed with scrypt;
// session and invitation tokens are random and only their SHA-256 is stored.
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { DEFAULT_EXPLAIN } from '../core/explain.ts';
import { DEFAULT_LEVEL_MODE } from '../core/level-overview.ts';
import { type Config, MAX_PASSWORD, NUMBERS } from './config.ts';
import type { Invitation } from './db/repos/invitations.ts';
import type { User } from './db/repos/players.ts';
import { clean, type Ctx, fail, int, str } from './game/context.ts';
import { playerNamed } from './game/player-named.ts';
import { recordActivity } from './game/activity.ts';
import { recordVisitDay } from './game/achievements.ts';
import { nameTaken } from './name-key.ts';
import { ensureActive, suspension } from './game/moderation.ts';
import { placePlanet } from './game/planets.ts';
import { planetNameError } from '../core/planet-name.ts';
import { PLANET_NAME_ERROR } from '../core/planet-name-texts.ts';
import { playerNameError } from '../core/player-name.ts';
import { PLAYER_NAME_ERROR } from '../core/player-name-texts.ts';

const DAY = 86400000;

// OWASP's scrypt profile with 32 MiB and three parallelization rounds.
const PROFILE = 'scrypt-v2:';
const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export const hashPassword = (pw: string, salt: string): string =>
  PROFILE + scryptSync(pw, salt, 64, SCRYPT).toString('hex');

export function passwordFields(pw: string): Pick<User, 'salt' | 'pw'> {
  const salt = randomBytes(16).toString('hex');
  return { salt, pw: hashPassword(pw, salt) };
}

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export const newToken = (): string => randomBytes(32).toString('base64url');

export function passwordMatches(u: User, pw: string): boolean {
  if (pw.length > MAX_PASSWORD * 2) return false;
  const modern = u.pw.startsWith(PROFILE);
  const a = scryptSync(pw, u.salt, 64, modern ? SCRYPT : {});
  const b = Buffer.from(modern ? u.pw.slice(PROFILE.length) : u.pw, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// ----- invitations -----

/**
 * An address: a domain with a dot that is neither its first nor its last
 * character. The domain reads up to its first dot after the first character,
 * so a domain of many dots costs linear time (#367).
 */
export const EMAIL =
  /^[^\s@<>"',;]+@[^\s@<>"',;][^\s@<>"',;.]*\.[^\s@<>"',;]+$/;

export function inviteLink(cfg: Config, token: string): string {
  // The token is in the fragment: browsers never send it to a server or in a Referer.
  return `${cfg.publicUrl}/#invite=${token}`;
}

export interface NewInvitation {
  invitation: Invitation;
  link: string;
}

/** Creates an invitation; an open invitation for the same address is revoked. */
export function createInvitation(
  ctx: Ctx,
  cfg: Config,
  by: string | null,
  raw: unknown,
): NewInvitation {
  const email = str(raw, 254).toLowerCase();
  if (!EMAIL.test(email)) fail('Bitte eine gültige E-Mail-Adresse eingeben.');
  if (ctx.players.byEmail(email))
    fail('Mit dieser Adresse spielt schon jemand.');
  const t = ctx.wall();
  ctx.invitations.revoke({ email }, t);
  const token = newToken();
  const invitation: Invitation = {
    id: ctx.id(),
    email,
    tokenHash: hashToken(token),
    createdBy: by,
    created: t,
    expires: t + cfg.inviteDays * DAY,
    usedAt: null,
    revokedAt: null,
  };
  ctx.invitations.add(invitation);
  return { invitation, link: inviteLink(cfg, token) };
}

/** The open invitation of a token, or a message for the player. */
export function openInvitation(ctx: Ctx, token: unknown): Invitation {
  const inv = ctx.invitations.byToken(hashToken(String(token ?? '')));
  const ok =
    inv &&
    inv.usedAt === null &&
    inv.revokedAt === null &&
    inv.expires > ctx.wall();
  if (!ok) fail('Diese Einladung ist ungültig, abgelaufen oder schon benutzt.');
  return inv!;
}

// ----- accounts -----

export interface Registration {
  token: unknown;
  name: unknown;
  password: unknown;
  planet: unknown;
  gal: unknown;
}

function checkAccount(
  ctx: Ctx,
  name: string,
  pw: string,
  minimum: number,
): void {
  const nameError = playerNameError(name);
  if (nameError) fail(PLAYER_NAME_ERROR[nameError]);
  validatePassword(pw, minimum);
  if (nameTaken(ctx.players.all(), name)) fail('Der Name ist schon vergeben.');
}

export function validatePassword(pw: string, minimum: number): void {
  const length = [...pw].length;
  if (length < minimum)
    fail(`Das Passwort braucht mindestens ${minimum} Zeichen.`);
  if (length > MAX_PASSWORD)
    fail(`Das Passwort darf höchstens ${MAX_PASSWORD} Zeichen haben.`);
}

/** Registers with an invitation. Nobody becomes admin here (see the CLI). */
export function register(
  ctx: Ctx,
  d: Registration,
  minimum: number = NUMBERS.passwordMinLength.def,
): User {
  const inv = openInvitation(ctx, d.token);
  const name = clean(d.name);
  const pw = String(d.password ?? '');
  checkAccount(ctx, name, pw, minimum);
  const planet = clean(d.planet) || 'Heimatplanet';
  const planetError = planetNameError(planet);
  if (planetError) fail(PLANET_NAME_ERROR[planetError]);
  if (ctx.players.byEmail(inv.email))
    fail('Mit dieser Adresse spielt schon jemand.');
  const u: User = {
    id: 'u' + ctx.id(),
    name,
    email: inv.email,
    ...passwordFields(pw),
    admin: false,
    probes: 1,
    explain: DEFAULT_EXPLAIN,
    levelTable: DEFAULT_LEVEL_MODE,
    readAt: ctx.wall(),
    created: ctx.wall(),
    research: {},
    rq: null,
    mainPlanet: null,
    mainSwitched: null,
    mainLockEnd: null,
    vacation: null,
  };
  ctx.players.save(u);
  ctx.invitations.use(inv.id, ctx.wall());
  const galaxies = ctx.admin.universe().galaxies;
  placePlanet(ctx, u.id, planet, int(d.gal, 1, galaxies));
  return u;
}

export function login(ctx: Ctx, name: unknown, password: unknown): User {
  const account = playerNamed(ctx, name);
  const pw = String(password ?? '');
  if (!account) {
    if (pw.length <= MAX_PASSWORD * 2) hashPassword(pw, 'unknown-account');
    return fail('Name oder Passwort falsch.');
  }
  if (!passwordMatches(account, pw)) return fail('Name oder Passwort falsch.');
  ensureActive(ctx, account.id);
  if (!account.pw.startsWith(PROFILE)) {
    const upgraded = passwordFields(pw);
    const update = ctx.db
      .prepare(
        'UPDATE users SET pw_hash = ?, salt = ? WHERE id = ? AND pw_hash = ? AND salt = ?',
      )
      .run(upgraded.pw, upgraded.salt, account.id, account.pw, account.salt);
    if (!update.changes) return fail('Name oder Passwort falsch.');
    Object.assign(account, upgraded);
  }
  return account;
}

// ----- sessions -----

/** A session without „angemeldet bleiben“ ends on the server after this long (#619) [V]. */
const SHORT_SESSION = 12 * 3_600_000;

export function startSession(
  ctx: Ctx,
  cfg: Config,
  uid: string,
  remember = true,
): string {
  ensureActive(ctx, uid);
  // A login sets activity on the main planet (#229) and counts as a day of the streak (D3 of #480).
  recordActivity(ctx, ctx.players.get(uid)!, 'login');
  recordVisitDay(ctx, uid);
  const token = newToken();
  ctx.players.addSession(
    hashToken(token),
    uid,
    ctx.wall() + (remember ? cfg.sessionDays * DAY : SHORT_SESSION),
  );
  return token;
}

export function sessionUser(ctx: Ctx, token: string | undefined): User | null {
  if (!token) return null;
  const uid = ctx.players.sessionUser(hashToken(token), ctx.wall());
  if (!uid || suspension(ctx, uid)) return null;
  // The first authenticated request of a day counts it for the streak (D3 of #480).
  recordVisitDay(ctx, uid);
  return ctx.players.get(uid);
}

export function endSession(ctx: Ctx, token: string | undefined): void {
  if (token) ctx.players.deleteSession(hashToken(token));
}
