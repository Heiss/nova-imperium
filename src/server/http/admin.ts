import { audited, auditPage, type AuditEntry } from '../audit.ts';
import { resetAuthenticator } from '../authenticator.ts';
import { adminDeleteAccount } from '../delete-account.ts';
import type { User } from '../db/repos/players.ts';
import { errorExport, exportRange } from '../error-export.ts';
import { errorPage } from '../error-log.ts';
import { announce, requireAdmin } from '../game/admin.ts';
import { type Ctx, fail, str } from '../game/context.ts';
import { orders, playerDetail, playerStats } from '../game/diagnostics.ts';
import { switchBotCheck } from '../game/bot-check.ts';
import { adminGuildChat } from '../game/guild-chat.ts';
import { adminMessageReports } from '../game/private-messages.ts';
import { moderate } from '../game/moderation.ts';
import { createMoon } from '../game/moons.ts';
import { accountDeletedMail, type Mail } from '../mail.ts';
import { queueMail } from '../mail-queue.ts';
import { stateFor } from '../game/state.ts';
import { VACATION_REFUSED } from '../game/vacation.ts';
import {
  type ActionKeys,
  freshState,
  keyOf,
  type Seal,
} from './action-keys.ts';
import type { AppDeps, Call, Handler, Reply } from './app.ts';

type AdminWork = (call: Call, user: User) => ReturnType<Handler>;

export function adminRoutes(
  d: AppDeps,
  sessionUser: (call: Call) => User,
  invite: AdminWork,
  keys: ActionKeys,
): Record<string, Handler> {
  const { ctx } = d;
  const admin =
    (work: (call: Call, u: User) => ReturnType<Handler>): Handler =>
    (call) => {
      const u = sessionUser(call);
      requireAdmin(u);
      // One guard for every admin route, the reading ones too (#223, owner,
      // 2026-11-18): an admin in vacation mode has no admin function.
      if (u.vacation !== null) fail(VACATION_REFUSED);
      return work(call, u);
    };
  const read = (
    action: string,
    work: (entry: AuditEntry, call: Call) => object,
  ): Handler =>
    admin((call, u) => {
      const entry: AuditEntry = {
        category: 'admin.read',
        action,
        actor: u.id,
        requestId: call.requestId,
      };
      return { json: audited(ctx, entry, () => work(entry, call)) };
    });

  // An admin write runs once per key (#450, 2A), like a game action, and
  // seals its answer inside its own transaction with its audit entry
  // (owner, 2026-12-01, #551 Q3): a repeat never runs it twice.
  const write: Admin = (work) =>
    admin((call, u) =>
      keys.once(
        u.id,
        keyOf(call.req),
        (seal) => work(call, u, seal),
        (reply) => freshState(reply, () => stateFor(ctx, u)),
      ),
    );

  return {
    ...diagnosticRoutes(ctx, read),
    ...errorLogRoutes(ctx, read, admin),
    ...moderationRoutes(d, write, invite),
  };
}

type Read = (
  action: string,
  work: (entry: AuditEntry, call: Call) => object,
) => Handler;
/** A route of the admin: the guard of every admin route around its work. */
type Guarded = (work: (call: Call, u: User) => ReturnType<Handler>) => Handler;

/** An admin write: guarded, once per key, its answer sealed (#551 Q3). */
type Admin = (
  work: (call: Call, u: User, seal: Seal) => ReturnType<Handler>,
) => Handler;

/**
 * The answer of an admin write, sealed inside the transaction of its audit
 * entry right before the commit (`audited`), so the write, its entry and
 * its key commit together (#551 Q3).
 */
const sealed = (seal: Seal, reply: Reply): Reply => {
  seal(reply);
  return reply;
};

function diagnosticRoutes(ctx: Ctx, read: Read): Record<string, Handler> {
  return {
    'POST /api/admin/invitations': read('invitations', () => ({
      invitations: ctx.invitations
        .open(ctx.now())
        .map(({ id, email, created, expires }) => ({
          id,
          email,
          created,
          expires,
        })),
    })),
    'POST /api/admin/stats': read('stats', () => ({
      players: playerStats(ctx),
    })),
    'POST /api/admin/orders': read('orders', (entry, { body }) => {
      entry.target = str(body.player, 40) || null;
      const reference = str(body.reference, 40);
      entry.detail = { reference };
      return {
        orders: orders(ctx, entry.target ?? '', reference),
        now: ctx.now(),
      };
    }),
    'POST /api/admin/events': read('events', (entry, { body }) => {
      const { filter, result } = auditPage(ctx, body);
      entry.target = filter.player || null;
      entry.detail = { ...filter, page: result.page, limit: result.limit };
      return result;
    }),
    'POST /api/admin/player': read('player', (entry, { body }) => {
      entry.target = str(body.player, 40);
      if (!ctx.players.get(entry.target)) fail('Spieler nicht gefunden.');
      return playerDetail(ctx, entry.target);
    }),
    // Admins read every guild chat; each opening is an entry (#169, D8).
    'POST /api/admin/guild-chat': read('guildChat', (entry, { body }) => {
      const guild = str(body.guild, 32);
      entry.detail = { guild };
      return adminGuildChat(ctx, guild);
    }),
    // The reported private messages, nothing else of any conversation (#226,
    // owner, 2026-11-21, Q24); each opening is an entry that names the reports
    // it showed, never a text.
    'POST /api/admin/message-reports': read('messageReports', (entry) => {
      const reports = adminMessageReports(ctx);
      entry.detail = { reports: reports.map((r) => r.id) };
      return { reports };
    }),
  };
}

/** The admin tab „Fehler“ and its download (issue #126), both admin reads. */
function errorLogRoutes(
  ctx: Ctx,
  read: Read,
  admin: Guarded,
): Record<string, Handler> {
  return {
    'POST /api/admin/errors': read('errors', (entry, { body }) => {
      const { filter, result } = errorPage(ctx, body);
      entry.detail = { kind: filter.kind, page: result.page };
      return result;
    }),
    'POST /api/admin/errors/download': admin((call, u) => {
      const range = exportRange(call.body, ctx.now());
      const entry: AuditEntry = {
        category: 'admin.read',
        action: 'errorDownload',
        actor: u.id,
        requestId: call.requestId,
      };
      const { name, zip } = audited(ctx, entry, () => {
        const result = errorExport(ctx, range);
        entry.detail = { ...range, ...result.counts };
        return result;
      });
      return { file: { type: 'application/zip', name, body: zip } };
    }),
  };
}

function moderationRoutes(
  d: AppDeps,
  admin: Admin,
  invite: AdminWork,
): Record<string, Handler> {
  const { ctx } = d;
  return {
    'POST /api/admin/invite': admin(invite),
    'POST /api/admin/revoke': revocation(ctx, admin),
    'POST /api/admin/announce': announcement(ctx, admin),
    'POST /api/admin/moderate': admin((call, u, seal) => {
      const action = String(call.body.action);
      if (!['ban', 'unban', 'revokeSessions'].includes(action))
        fail('Unbekannte Aktion.');
      const entry: AuditEntry = {
        category: 'admin.write',
        action,
        actor: u.id,
        target: str(call.body.player, 40),
        requestId: call.requestId,
      };
      return audited(ctx, entry, () => {
        moderate(ctx, u, call.body, entry);
        return sealed(seal, { json: { ok: true } });
      });
    }),
    'POST /api/admin/moon': moonCreation(ctx, admin),
    'POST /api/admin/bot-check': botCheckSwitch(ctx, admin),
    'POST /api/admin/totp-reset': totpReset(ctx, admin),
    'POST /api/admin/delete-account': accountDeletion(d, admin),
  };
}

/** „Widerrufen“ of an open invitation, an admin write. */
function revocation(ctx: Ctx, admin: Admin): Handler {
  return admin((call, u, seal) => {
    const id = str(call.body.id, 40);
    const entry = {
      category: 'admin.write',
      action: 'revoke',
      actor: u.id,
      requestId: call.requestId,
      detail: { invitation: id },
    } as const;
    return audited(ctx, entry, () => {
      if (!id || !ctx.invitations.revoke({ id }, ctx.now()))
        fail('Einladung nicht gefunden oder bereits widerrufen.');
      return sealed(seal, {
        json: {
          ok: true,
          msg: 'Einladung widerrufen.',
          state: stateFor(ctx, u),
        },
      });
    });
  });
}

/**
 * „Konto löschen“ in the player record (#541; owner, 2026-11-30), an admin
 * write: the deletion and its entry commit together; the entry names who,
 * whom, the reason and the name of the deleted account (owner, 2026-12-01;
 * the name leaves the audit at the end of the round), never the mail
 * address. The player gets a mail after the commit; one that cannot be sent
 * now waits in the queue and is tried again later (owner, 2026-12-01).
 */
function accountDeletion(d: AppDeps, admin: Admin): Handler {
  return admin(async (call, u) => {
    const entry: AuditEntry = {
      category: 'admin.write',
      action: 'deleteAccount',
      actor: u.id,
      target: str(call.body.player, 40),
      requestId: call.requestId,
    };
    const { user, reason } = audited(d.ctx, entry, () => {
      const done = adminDeleteAccount(d.ctx, u, call.body);
      entry.detail = { reason: done.reason, name: done.user.name };
      return done;
    });
    const mail = user.email
      ? await deletionMail(d, accountDeletedMail(user.email, reason))
      : 'none';
    return {
      json: {
        ok: true,
        msg: `Konto von ${user.name} gelöscht; ${MAIL_NOTE[mail]}`,
        mail,
        state: stateFor(d.ctx, u),
      },
    };
  });
}

/** What became of the mail of a deletion. */
type MailState = 'sent' | 'queued' | 'none';

/** The second half of the admin's note [V]. */
const MAIL_NOTE: Record<MailState, string> = {
  sent: 'die Mail an den Spieler ist gesendet.',
  queued: 'die Mail an den Spieler wird später noch einmal versucht.',
  none: 'das Konto hatte keine Mail-Adresse.',
};

/** Sends the mail now, or queues it when there is no SMTP or it fails. */
async function deletionMail(d: AppDeps, mail: Mail): Promise<MailState> {
  try {
    if (d.mailer) {
      await d.mailer(mail);
      return 'sent';
    }
  } catch (e) {
    d.log?.('Account deletion mail failed', e);
  }
  queueMail(d.ctx, mail, 'deleteAccount');
  return 'queued';
}

/**
 * „Authenticator-App zurücksetzen“ in the tab „Spieler“ (#401, 103c), an
 * admin write: the player signs in with the password and the mail code again.
 */
function totpReset(ctx: Ctx, admin: Admin): Handler {
  return admin((call, u, seal) => {
    const target = str(call.body.player, 40);
    const entry: AuditEntry = {
      category: 'admin.write',
      action: 'totpReset',
      actor: u.id,
      target,
      requestId: call.requestId,
    };
    return audited(ctx, entry, () => {
      const player = ctx.players.get(target) ?? fail('Spieler nicht gefunden.');
      // An admin's app is reset on the server only, as moderation refuses
      // an admin (#619).
      if (player.admin || player.id === u.id)
        fail('Dieses Konto kann nur auf dem Server verwaltet werden.');
      resetAuthenticator(ctx, target);
      return sealed(seal, { json: { ok: true } });
    });
  });
}

/**
 * „Automatisierung prüfen“ in the player record (#181), an admin write: the
 * entry names who (actor), whom (target), when and whether on or off.
 */
function botCheckSwitch(ctx: Ctx, admin: Admin): Handler {
  return admin((call, u, seal) => {
    const entry: AuditEntry = {
      category: 'admin.write',
      action: 'botCheck',
      actor: u.id,
      requestId: call.requestId,
    };
    return audited(ctx, entry, () =>
      sealed(seal, {
        json: { botCheck: switchBotCheck(ctx, call.body, entry) },
      }),
    );
  });
}

/** „Mond anlegen“ in the player record (#53; owner, 2026-11-14), an admin write. */
function moonCreation(ctx: Ctx, admin: Admin): Handler {
  return admin((call, u, seal) => {
    const entry: AuditEntry = {
      category: 'admin.write',
      action: 'createMoon',
      actor: u.id,
      requestId: call.requestId,
    };
    return audited(ctx, entry, () => {
      createMoon(ctx, call.body, entry);
      return sealed(seal, { json: { ok: true, msg: 'Mond angelegt.' } });
    });
  });
}

function announcement(ctx: Ctx, admin: Admin): Handler {
  return admin((call, u, seal) => {
    const entry: AuditEntry = {
      category: 'admin.write',
      action: 'announce',
      actor: u.id,
      requestId: call.requestId,
    };
    return audited(ctx, entry, () => {
      const count = announce(ctx, call.body.message);
      entry.detail = { recipients: count };
      return sealed(seal, { json: { recipients: count } });
    });
  });
}
