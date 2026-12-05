// Commands for the operator (docker compose exec app nova …). Making someone
// admin is only possible here, never through the web.
import { audited } from './audit.ts';
import { createInvitation } from './auth.ts';
import type { Config } from './config.ts';
import type { Ctx } from './game/context.ts';
import { invitationMail, type Mailer } from './mail.ts';
import { clockCommand } from './clock-command.ts';
import { accountCommand } from './operator-accounts.ts';
import { nameFindings } from './name-key.ts';

export const USAGE = `Usage: nova <command>
  admin <name>      make the player <name> admin
  unadmin <name>    take the admin rights of <name>
  admins            list the admins
  names             list player and guild names with hidden characters or that are one name (#618, #626)
  invite <email>    create an invitation (prints the link, sends a mail if SMTP is set)
  maintenance on|off|status
                    keep players out with „Wartung“ (works without the database)
  clock pause|resume|status
                    stop the game time, let it run on, show it (players can still act)
  clock advance <duration>
                    move the game time forward, e.g. 3h or 1h30m (not in production)
  version           the version of the image
  whoami            the numeric user id the server runs as
  config check      the effective settings, secrets only as set or unset
  health [--cmdline]
                    ask /healthz of this server (exit 0 = ok); --cmdline: the command line of process 1
  backup            a verified copy of the database in /data/backups
  db check          integrity_check and foreign_key_check of the database
  migrations status the migrations applied and pending (runs none)
  user show|unsuspend|logout-all <name>
                    the record of a player; end a suspension; end every session
  user suspend <name> <hours 0-720> <reason>
                    suspend a player (0 hours = until lifted)
  password-link <name>
                    a link that sets a new password (valid 30 minutes)
  errors export [--days N]
                    the ZIP of the error log in /data/exports
  audit export [--days N]
                    the audit log as JSON Lines in /data/exports
  push key          the public key of web push, made as the server would (never the private one)
  stats             players, planets, fleets, schema and size of the database`;

export interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

function setAdmin(
  ctx: Ctx,
  name: string | undefined,
  admin: boolean,
  o: Output,
): number {
  const u = name ? ctx.players.byName(name) : null;
  if (!u) {
    o.err(`No player named "${name ?? ''}".`);
    return 1;
  }
  audited(
    ctx,
    {
      category: 'admin.write',
      action: admin ? 'grantAdmin' : 'revokeAdmin',
      target: u.id,
      detail: { source: 'operator', before: u.admin, after: admin },
    },
    () => {
      u.admin = admin;
      ctx.players.save(u);
    },
  );
  o.out(`${u.name} is ${admin ? 'now' : 'no longer'} admin.`);
  return 0;
}

async function invite(
  ctx: Ctx,
  cfg: Config,
  mailer: Mailer | null,
  email: string | undefined,
  o: Output,
): Promise<number> {
  const entry = {
    category: 'admin.write',
    action: 'invite',
    detail: { source: 'operator' },
  } as const;
  const { invitation, link } = audited(ctx, entry, () => {
    const created = createInvitation(ctx, cfg, null, email);
    Object.assign(entry.detail, { invitation: created.invitation.id });
    return created;
  });
  o.out(
    `Invitation for ${invitation.email}, valid until ${new Date(invitation.expires).toISOString()}:`,
  );
  o.out(link);
  if (!mailer) return 0;
  try {
    await mailer(
      invitationMail(invitation.email, link, invitation.expires, 'Der Admin'),
    );
    o.out('The invitation mail was sent.');
  } catch (e) {
    o.err(
      `The mail could not be sent (${(e as Error).message}); give the link yourself.`,
    );
  }
  return 0;
}

function listAdmins(ctx: Ctx, o: Output): number {
  const list = audited(
    ctx,
    {
      category: 'admin.read',
      action: 'admins',
      detail: { source: 'operator' },
    },
    () => ctx.players.all().filter((u) => u.admin),
  );
  o.out(list.length ? list.map((u) => u.name).join('\n') : 'No admin yet.');
  return 0;
}

function listNames(ctx: Ctx, o: Output): number {
  const findings = audited(
    ctx,
    {
      category: 'admin.read',
      action: 'names',
      detail: { source: 'operator' },
    },
    () => [
      ...nameFindings(ctx.players.all()),
      ...nameFindings(ctx.guilds.all()).map((line) => `guild ${line}`),
    ],
  );
  o.out(findings.length ? findings.join('\n') : 'No name needs a look.');
  return 0;
}

export async function runCommand(
  ctx: Ctx,
  cfg: Config,
  mailer: Mailer | null,
  args: string[],
  o: Output,
): Promise<number> {
  const [cmd, arg] = args;
  try {
    if (cmd === 'admin') return setAdmin(ctx, arg, true, o);
    if (cmd === 'unadmin') return setAdmin(ctx, arg, false, o);
    if (cmd === 'admins') return listAdmins(ctx, o);
    if (cmd === 'names') return listNames(ctx, o);
    if (cmd === 'invite') return await invite(ctx, cfg, mailer, arg, o);
    if (cmd === 'clock') return clockCommand(ctx, cfg, args.slice(1), o);
    const handled = accountCommand(ctx, cfg, args, o);
    if (handled !== null) return handled;
  } catch (e) {
    o.err((e as Error).message);
    return 1;
  }
  o.err(USAGE);
  return 2;
}
