// The operator commands on accounts and the exports (#594, owner,
// 2026-12-01): `nova user show|suspend|unsuspend|logout-all`,
// `nova password-link` and `nova errors export` / `nova audit export`, the
// work of the admin panel for an operator without a shell in the container.
// Each one is audited as `source: operator`; no token or code is in an entry.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { issueReset } from './account-security.ts';
import { audited, DAY, type AuditEntry } from './audit.ts';
import { hasAuthenticator } from './authenticator.ts';
import type { Config } from './config.ts';
import type { User } from './db/repos/players.ts';
import { auditExport, errorExport, exportRange } from './error-export.ts';
import type { Ctx } from './game/context.ts';
import { cleanReason } from './game/moderation.ts';
import { SealedValueRefused } from './data-key.ts';
import { passkeysOf } from './passkeys.ts';
import { vapidKeys } from './web-push.ts';

export interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

const count = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? '' : 's'}`;
const iso = (ms: number): string => new Date(ms).toISOString();

/** The audit entry of a command of the operator: the changes `audited` keeps, a read `admin.read`. */
const entry = (
  action: string,
  target?: string,
  write = true,
): AuditEntry & { detail: Record<string, unknown> } => ({
  category: write ? 'admin.write' : 'admin.read',
  action,
  ...(target ? { target } : {}),
  detail: { source: 'operator' },
});

function playerOf(ctx: Ctx, name: string | undefined, o: Output): User | null {
  const user = name ? ctx.players.byName(name) : null;
  if (!user) o.err(`No player named "${name ?? ''}".`);
  return user;
}

function show(ctx: Ctx, user: User, o: Output): number {
  audited(ctx, entry('userShow', user.id, false), () => {
    const suspended = ctx.admin.suspension(user.id, ctx.wall());
    const sessions = ctx.db
      .prepare('SELECT count(*) FROM sessions WHERE user_id = ?')
      .pluck()
      .get(user.id) as number;
    o.out(`id: ${user.id}`);
    o.out(`name: ${user.name}`);
    o.out(`email: ${user.email ?? '-'}`);
    o.out(`admin: ${user.admin ? 'yes' : 'no'}`);
    o.out(`created: ${iso(user.created)}`);
    o.out(
      `suspended: ${
        suspended
          ? `yes, until ${suspended.until === null ? 'it is lifted' : iso(suspended.until)}: ${suspended.reason}`
          : 'no'
      }`,
    );
    o.out(`sessions: ${sessions}`);
    o.out(`authenticator: ${hasAuthenticator(ctx, user.id) ? 'yes' : 'no'}`);
    o.out(`passkeys: ${passkeysOf(ctx, user).length}`);
  });
  return 0;
}

/** The sessions and the sign-ins under way of the account end; how many sessions. */
const endSessions = (ctx: Ctx, uid: string): number => {
  ctx.players.deleteLoginTokens(uid);
  return ctx.players.deleteSessions(uid);
};

function suspend(
  ctx: Ctx,
  user: User,
  rest: readonly string[],
  o: Output,
): number {
  const [hoursText, ...words] = rest;
  const hours = /^\d+$/.test(hoursText ?? '') ? Number(hoursText) : NaN;
  // As the admin panel stores it: no control or bidi characters, 200 at most.
  const reason = cleanReason(words.join(' '));
  if (!(hours >= 0 && hours <= 720) || !reason) {
    o.err(
      'Usage: nova user suspend <name> <hours 0 to 720, 0 = until lifted> <reason>',
    );
    return 1;
  }
  const until = hours ? ctx.wall() + (hours * DAY) / 24 : null;
  const log = entry('ban', user.id);
  const sessions = audited(ctx, log, () => {
    ctx.admin.suspend(user.id, reason, until);
    const ended = endSessions(ctx, user.id);
    Object.assign(log.detail, { reason, hours, sessions: ended });
    return ended;
  });
  o.out(
    `${user.name} is suspended ${hours ? `for ${count(hours, 'hour')}` : 'until it is lifted'}; ${count(sessions, 'session')} ended.`,
  );
  return 0;
}

function unsuspend(ctx: Ctx, user: User, o: Output): number {
  audited(ctx, entry('unban', user.id), () => ctx.admin.unsuspend(user.id));
  o.out(`${user.name} is no longer suspended.`);
  return 0;
}

function logoutAll(ctx: Ctx, user: User, o: Output): number {
  const log = entry('logoutAll', user.id);
  const sessions = audited(ctx, log, () => {
    const ended = endSessions(ctx, user.id);
    Object.assign(log.detail, { sessions: ended });
    return ended;
  });
  o.out(
    `${user.name} is signed out everywhere: ${count(sessions, 'session')} ended.`,
  );
  return 0;
}

function user(ctx: Ctx, args: readonly string[], o: Output): number | null {
  const [, sub, name, ...rest] = args;
  const known = ['show', 'suspend', 'unsuspend', 'logout-all'];
  if (!sub || !known.includes(sub)) return null;
  const found = playerOf(ctx, name, o);
  if (!found) return 1;
  if (sub === 'show') return show(ctx, found, o);
  if (sub === 'suspend') return suspend(ctx, found, rest, o);
  if (sub === 'unsuspend') return unsuspend(ctx, found, o);
  return logoutAll(ctx, found, o);
}

function passwordLink(
  ctx: Ctx,
  cfg: Config,
  name: string | undefined,
  o: Output,
): number {
  const found = playerOf(ctx, name, o);
  if (!found) return 1;
  if (!found.email) {
    o.err(`${found.name} has no address a link could be made for.`);
    return 1;
  }
  const reset = issueReset(ctx, found.email);
  if (!reset) {
    o.err(
      `A link for ${found.name} was made less than a minute ago; wait and try again.`,
    );
    return 1;
  }
  // Only a link that was made is audited, and never its token.
  audited(ctx, entry('passwordLink', found.id), () => undefined);
  o.out(`Link to set a new password for ${found.name}, valid for 30 minutes:`);
  o.out(`${cfg.publicUrl}/#reset=${reset.token}`);
  return 0;
}

/** `--days N`: the range of an export, 1 to 365 days back from now (7 by default). */
function range(ctx: Ctx, rest: readonly string[], o: Output) {
  if (rest.length === 0) return exportRange({}, ctx.wall());
  const days =
    rest[0] === '--days' && /^\d+$/.test(rest[1] ?? '') ? Number(rest[1]) : NaN;
  if (!(days >= 1 && days <= 365)) {
    o.err('Use --days with a whole number from 1 to 365.');
    return null;
  }
  return exportRange({ since: ctx.wall() - days * DAY }, ctx.wall());
}

/** Writes an export into /data/exports, private, never over an earlier one. */
function writeExport(
  cfg: Config,
  name: string,
  data: Uint8Array | string,
  o: Output,
): boolean {
  const dir = path.join(cfg.dataDir, 'exports');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, name);
  try {
    writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    o.err(`An export of this name exists: ${file}.`);
    return false;
  }
  o.out(`Export written: ${file}`);
  return true;
}

function exportCommand(
  ctx: Ctx,
  cfg: Config,
  kind: 'errors' | 'audit',
  rest: readonly string[],
  o: Output,
): number {
  const span = range(ctx, rest, o);
  if (!span) return 1;
  const log = entry(
    kind === 'errors' ? 'errorsExport' : 'auditExport',
    undefined,
    false,
  );
  const written = audited(ctx, log, () => {
    const made =
      kind === 'errors' ? errorExport(ctx, span) : auditExport(ctx, span);
    const ok = writeExport(
      cfg,
      made.name,
      'zip' in made ? made.zip : made.text,
      o,
    );
    Object.assign(
      log.detail,
      'counts' in made ? { counts: made.counts } : { count: made.count },
    );
    return ok;
  });
  return written ? 0 : 1;
}

/**
 * `nova push key` (#657): the PUBLIC VAPID key, by the code of the server
 * (`vapidKeys`: it makes the key as the server would, sealed with the key of
 * NOVA_DATA_KEY_FILE). The private key is never printed, and no text of a
 * failure is passed on: it could hold key material.
 */
function pushKey(context: Ctx, output: Output): number {
  try {
    audited(context, entry('pushKey'), () =>
      output.out(vapidKeys(context).publicKey),
    );
    return 0;
  } catch (error) {
    // The key file is named only when the sealed key does not open; any other
    // failure is named by its kind, never by its text.
    output.err(
      error instanceof SealedValueRefused
        ? 'The push key cannot be opened: the key file (NOVA_DATA_KEY_FILE) is wrong or new.'
        : `The push key could not be read or made (${error instanceof Error ? error.name : 'unknown'}); the key file is not the cause.`,
    );
    return 1;
  }
}

/**
 * Runs the command if it is one of these; `null` when it is not, so the usage
 * of `nova` is shown.
 */
export function accountCommand(
  ctx: Ctx,
  cfg: Config,
  args: readonly string[],
  o: Output,
): number | null {
  const [cmd, sub, ...rest] = args;
  if (cmd === 'user') return user(ctx, args, o);
  if (cmd === 'password-link') return passwordLink(ctx, cfg, sub, o);
  if (cmd === 'push' && sub === 'key') return pushKey(ctx, o);
  if ((cmd === 'errors' || cmd === 'audit') && sub === 'export')
    return exportCommand(ctx, cfg, cmd, rest, o);
  return null;
}
