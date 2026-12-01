// The admin routes of the error reports to GitHub (#549) and their hourly
// sweep. Every route is for an admin outside vacation mode, like the other
// admin routes; none ever answers with a token. The connection, its end, the
// switch and every report are written into the audit log.
import { record, type AuditEntry } from '../audit.ts';
import { noteServerError } from '../error-log.ts';
import { requireAdmin } from '../game/admin.ts';
import { type Ctx, fail, GameError } from '../game/context.ts';
import { VACATION_REFUSED } from '../game/vacation.ts';
import type { User } from '../db/repos/players.ts';
import { type Fetch, GithubError, githubApi } from '../error-report/github.ts';
import { tokenKey } from '../error-report/token.ts';
import {
  disconnect,
  type ReportDeps,
  reportErrors,
  type ReportResult,
  pollConnection,
  reportStatus,
  setAuto,
  startConnection,
} from '../error-report/report.ts';
import type { AppDeps, Call, Handler } from './app.ts';

/** The App of the reports: the one the tests pass in, else the one of the settings, else none. */
export function reportDeps(d: AppDeps, fetcher: Fetch = fetch): ReportDeps {
  const app = d.cfg.githubApp;
  const github =
    d.github !== undefined
      ? d.github
      : app &&
        githubApi(app.clientId, fetcher, d.ctx.now, {
          api: app.apiUrl,
          web: app.webUrl,
        });
  let key: string | undefined;
  return {
    github: github ?? null,
    // The key file is made only when a token is sealed or read.
    key: () => (key ??= tokenKey(d.cfg.dataDir)),
  };
}

/** What the admin sees after a report by hand [V]. */
export function reportNote(r: ReportResult): string {
  if (r.created) return 'An GitHub gemeldet: ein neuer Fehlerbericht.';
  if (r.commented) return 'An GitHub gemeldet: ein Kommentar am Fehlerbericht.';
  if (r.waiting)
    return 'Noch nicht gemeldet: höchstens ein Kommentar je Stunde und 20 neue Fehlerarten am Tag.';
  return 'Nichts Neues zu melden.';
}

/** A refusal of GitHub as a message for the admin, never with a token [V]. */
async function github<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof GithubError)
      fail(`GitHub hat die Anfrage abgelehnt (Status ${error.status}).`);
    throw error;
  }
}

/** An admin write that may wait for GitHub: written into the audit log after it, also when refused. */
async function written<T>(
  ctx: Ctx,
  entry: AuditEntry,
  work: () => Promise<T> | T,
): Promise<T> {
  try {
    const result = await work();
    record(ctx, entry);
    return result;
  } catch (error) {
    record(ctx, entry, error instanceof GameError ? 'rejected' : 'error');
    throw error;
  }
}

type AdminWork = (
  work: (call: Call, u: User) => ReturnType<Handler>,
) => Handler;

/** The audit entry of an admin write of the reports. */
const entry = (action: string, u: User, call: Call): AuditEntry => ({
  category: 'admin.write',
  action,
  actor: u.id,
  requestId: call.requestId,
});

/** The routes of the connection: its state, to GitHub and back, its end and the switch. */
function connectionRoutes(
  ctx: Ctx,
  deps: ReportDeps,
  admin: AdminWork,
): Record<string, Handler> {
  const status = () => ({ json: { github: reportStatus(ctx, deps) } });
  return {
    'POST /api/admin/github': admin(status),
    // „Mit GitHub verbinden“: the code to type on GitHub (device flow).
    'POST /api/admin/github/start': admin(async (_call, u) => ({
      json: await github(() => startConnection(ctx, deps, u.id)),
    })),
    // The page asks until the admin typed the code; the connection is
    // written into the audit log once it is made or refused, not per poll.
    'POST /api/admin/github/connect': admin(async (call, u) => {
      const e = entry('githubConnect', u, call);
      try {
        const poll = await github(() => pollConnection(ctx, deps, u.id));
        if (!poll.connected) return { json: { wait: poll.wait } };
      } catch (error) {
        record(ctx, e, error instanceof GameError ? 'rejected' : 'error');
        throw error;
      }
      record(ctx, e);
      return status();
    }),
    'POST /api/admin/github/disconnect': admin(async (call, u) => {
      await written(ctx, entry('githubDisconnect', u, call), () =>
        disconnect(ctx),
      );
      return status();
    }),
    'POST /api/admin/github/auto': admin(async (call, u) => {
      const e = entry('githubAuto', u, call);
      await written(ctx, e, () => {
        const on = call.body.on;
        if (typeof on !== 'boolean') return fail('Bitte an oder aus wählen.');
        e.detail = { on };
        setAuto(ctx, on);
      });
      return status();
    }),
  };
}

/** „Jetzt an GitHub melden“ of the tab „Fehler“: every kind with something new, one button (owner, 2026-12-01). */
function reportRoute(ctx: Ctx, deps: ReportDeps, admin: AdminWork): Handler {
  return admin(async (_call, u) => {
    const result = await github(() => reportErrors(ctx, deps, u.id));
    return { json: { msg: reportNote(result) } };
  });
}

export function errorReportRoutes(
  d: AppDeps,
  sessionUser: (call: Call) => User,
  deps: ReportDeps = reportDeps(d),
): { routes: Record<string, Handler>; sweep: () => void } {
  const { ctx } = d;
  const admin: AdminWork = (work) => (call) => {
    const u = sessionUser(call);
    requireAdmin(u);
    if (u.vacation !== null) fail(VACATION_REFUSED);
    return work(call, u);
  };
  return {
    routes: {
      ...connectionRoutes(ctx, deps, admin),
      'POST /api/admin/github/report': reportRoute(ctx, deps, admin),
    },
    // The switch „Fehler automatisch an GitHub melden“: the hourly sweep
    // reports; a failure goes into the error log, never to the admin.
    sweep: () => {
      const s = reportStatus(ctx, deps);
      if (!s.configured || !s.connected || !s.auto) return;
      reportErrors(ctx, deps, null).catch((error: unknown) => {
        // A connection that was just lost is its audit entry, not an error
        // (#561); the next sweep finds it unconnected and does nothing.
        if (error instanceof GameError) return;
        noteServerError(ctx, { action: 'errorReport', error }, d.log);
      });
    },
  };
}
