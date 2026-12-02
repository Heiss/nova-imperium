// The account watch through the HTTP API (#540, acceptance; the security
// review of the coordinator): two sessions of one account act from two
// addresses in one minute and the admin gets a case; requests without a
// sign-in, the health check above all, raise no proxy warning.
import { describe, expect, it } from 'vitest';
import { DAY } from '../audit.ts';
import { startSession } from '../auth.ts';
import {
  DETECT,
  LEARN_DAYS,
  minuteOf,
  proxyWarning,
} from '../game/account-watch.ts';
import { addPlanet, addUser, setClock } from '../test-helpers.ts';
import { start } from '../../test/http.ts';
import { COOKIE } from './app.ts';

const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('the account watch of the API', () => {
  it('reports two sessions of one account from two addresses in one minute', async () => {
    const {
      ctx: context,
      cfg: config,
      call,
    } = await start({ ['cfg']: { trustProxy: true } });
    context.admin.putSettings([[DETECT, 1]]);
    const anna = addUser(context, 'Anna');
    addPlanet(context, anna.id);
    // The learning period is over: marks on 7 earlier days.
    for (let back = 1; back <= LEARN_DAYS; back++)
      context.accountWatch.mark(anna.id, minuteOf(context.now() - back * DAY), {
        session: 's',
        address: 'a',
        device: 'd',
      });
    const first = startSession(context, config, anna.id);
    const second = startSession(context, config, anna.id);
    const action = { type: 'read' };
    const asker = await call('POST', '/api/action', action, {
      cookie: `${COOKIE}=${first}`,
      'x-real-ip': '203.0.113.5',
    });
    expect(asker.status).toBe(200);
    expect(context.accountWatch.cases()).toEqual([]);
    const other = await call('POST', '/api/action', action, {
      cookie: `${COOKIE}=${second}`,
      'x-real-ip': '198.51.100.6',
      'user-agent': PHONE,
    });
    expect(other.status).toBe(200);
    expect(context.accountWatch.cases()).toMatchObject([
      { kind: 'sharing', members: [anna.id], times: 1 },
    ]);
    const kept = JSON.stringify(
      context.db.prepare('SELECT * FROM access_marks').all(),
    );
    expect(kept).not.toMatch(/203\.0\.113\.5|198\.51\.100\.6/);
    expect(kept).not.toContain(first);
  });

  it('raises no warning for requests without a sign-in: the health check, forwarding headers', async () => {
    const { ctx: context, call } = await start({
      ['cfg']: { trustProxy: false },
    });
    context.admin.putSettings([[DETECT, 1]]);
    for (let index = 0; index < 250; index++)
      await call('GET', '/healthz', undefined, {
        'x-forwarded-for': '198.51.100.6',
      });
    await call(
      'POST',
      '/api/action',
      { type: 'read' },
      {
        'x-forwarded-for': '198.51.100.6',
      },
    );
    expect(proxyWarning(context)).toBeNull();
  });

  it('runs the sweep of the app', async () => {
    const { ctx: context, app: server } = await start();
    context.admin.putSettings([[DETECT, 1]]);
    context.accountWatch.mark(addUser(context, 'Anna').id, 0, {
      session: 's',
      address: 'a',
      device: 'd',
    });
    // 31 days later the mark of minute 0 is gone.
    setClock(context, 31 * DAY);
    server.sweep();
    expect(context.accountWatch.marksAt('u_Anna', 0)).toEqual([]);
  });
});
