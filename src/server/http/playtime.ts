// The routes of the estimated active play time (#232, #231): the reports of
// the browser, and the player's own statistics. Both take the account from
// the session; no request names another player. The statistics are typed by
// their contract (contracts/playtime.ts, #560).
import type { User } from '../db/repos/players.ts';
import { ownActivity, recordPlaytime } from '../game/playtime.ts';
import type { AppDeps, Call, Handler } from './app.ts';
import { contracts } from './contracts/playtime.ts';
import { route } from './route.ts';

export function playtimeRoutes(
  d: AppDeps,
  sessionUser: (call: Call) => User,
): Record<string, Handler> {
  const { ctx } = d;
  return {
    // A report of a page. It is no manual action: it sets no public
    // activity (#229), the heartbeat of an idle page never does.
    ...Object.fromEntries([
      route(contracts.report, sessionUser, (_call, report, user) => {
        recordPlaytime(ctx, user, report);
        return { ok: true };
      }),
      route(contracts.ownActivity, sessionUser, (_call, _input, user) =>
        ownActivity(ctx, user),
      ),
    ]),
  };
}
