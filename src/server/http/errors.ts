// What signed-in browsers send about problems (issue #126): their errors and
// the problem reports of their players, each with a limit per player.
import {
  CLIENT_ERRORS_PER_DAY,
  CLIENT_ERRORS_PER_MINUTE,
  CSP_REPORTS_PER_DAY,
  CSP_REPORTS_PER_MINUTE,
  REPORTS_PER_HOUR,
} from '../../core/error-log.ts';
import { DAY } from '../audit.ts';
import type { User } from '../db/repos/players.ts';
import {
  readCspReport,
  readReport,
  recordClientError,
  recordCspReport,
  recordReport,
} from '../error-log.ts';
import { fail } from '../game/context.ts';
import type { AppDeps, Call, Handler } from './app.ts';
import { contracts } from './contracts/errors.ts';
import { RateLimiter } from './rate-limit.ts';
import { Refusal, route } from './route.ts';
import { clientIp } from './request.ts';

const REPORT_THANKS = 'Danke, die Meldung ist angekommen.';

/**
 * The route of the reports of the content security policy (#623). The
 * browser sends them as `application/csp-report`, often without an Origin,
 * so the check of the origin does not apply here (app.ts): the route takes no
 * session, changes nothing of the game and is limited per address.
 */
export const CSP_REPORT_ROUTE = 'POST /api/csp-report';

export function errorRoutes(
  d: AppDeps,
  sessionUser: (call: Call) => User,
): { routes: Record<string, Handler>; sweep: () => void } {
  const { ctx } = d;
  const minute = new RateLimiter(CLIENT_ERRORS_PER_MINUTE, 60000, ctx.wall);
  const day = new RateLimiter(CLIENT_ERRORS_PER_DAY, DAY, ctx.wall);
  const hour = new RateLimiter(REPORTS_PER_HOUR, 3600000, ctx.wall);
  const cspMinute = new RateLimiter(CSP_REPORTS_PER_MINUTE, 60000, ctx.wall);
  const cspDay = new RateLimiter(CSP_REPORTS_PER_DAY, DAY, ctx.wall);
  const version = d.news?.version ?? '';
  const routes: Record<string, Handler> = {
    ...Object.fromEntries([
      route(contracts.record, sessionUser, (_call, body, u) => {
        // A day is only counted while the minute has room.
        if (minute.limited(u.id) || day.limited(u.id))
          return new Refusal(429, 'Zu viele Fehlermeldungen.');
        recordClientError(ctx, u, body, version);
        return { ok: true };
      }),
    ]),
    // The browser sends it, with no session: from the login page too (#623).
    [CSP_REPORT_ROUTE]: (call) => {
      const ip = clientIp(call.req, d.cfg.trustProxy);
      if (cspMinute.limited(ip) || cspDay.limited(ip))
        return { status: 429, json: { error: 'Zu viele Fehlermeldungen.' } };
      recordCspReport(
        ctx,
        readCspReport(call.body),
        call.req.headers['user-agent'],
        version,
      );
      return { json: { ok: true } };
    },
    'POST /api/report': (call) => {
      const u = sessionUser(call);
      const report = readReport(call.body, version);
      if (hour.limited(u.id))
        fail('Zu viele Meldungen – bitte in einer Stunde nochmal.');
      recordReport(ctx, u, report);
      return { json: { ok: true, msg: REPORT_THANKS } };
    },
  };
  const sweep = (): void => {
    minute.sweep();
    day.sweep();
    hour.sweep();
    cspMinute.sweep();
    cspDay.sweep();
  };
  return { routes, sweep };
}
