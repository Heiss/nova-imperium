// The request side of the account watch (#540): the proxy check of a day,
// the marks of the actions, never a failed request.
import type { IncomingMessage } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { DAY } from '../audit.ts';
import { keyed } from '../game/account-device.ts';
import {
  DETECT,
  minuteOf,
  proxyWarning,
  WARNINGS,
} from '../game/account-watch.ts';
import { addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import {
  ALMOST_ALL,
  forwardedUntrusted,
  freshDay,
  MIN_REQUESTS,
  requestWatch,
  warningOf,
} from './account-watch.ts';

const NOON = Date.UTC(2026, 11, 1, 12, 0, 0);
const SALT = Buffer.alloc(32, 3);
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

/** A request from <address> with the headers given. */
const request = (
  address: string,
  headers: Record<string, string> = {},
): IncomingMessage =>
  ({
    headers,
    socket: { remoteAddress: address },
  }) as unknown as IncomingMessage;

function world(trustProxy = false): {
  ctx: TestCtx;
  watch: ReturnType<typeof requestWatch>;
} {
  const ctx = testCtx(NOON);
  addUser(ctx, 'Anna');
  addUser(ctx, 'Bert');
  ctx.admin.putSettings([[DETECT, 1]]);
  return { ctx, watch: requestWatch({ ctx, trustProxy, salt: SALT }) };
}

const errors = (ctx: TestCtx) =>
  ctx.db.prepare('SELECT action, message FROM error_events').all() as {
    action: string;
    message: string;
  }[];

describe('the warning of a day', () => {
  const day = (
    total: number,
    hidden: number,
    top: number,
    accounts: number,
  ) => {
    const count = freshDay(0);
    count.total = total;
    count.hidden = hidden;
    count.addresses.set('top', top);
    count.addresses.set('rest', total - top);
    for (let index = 0; index < accounts; index++)
      count.accounts.add(`u_${index}`);
    return count;
  };

  it('warns for almost all requests from one address or from private ones', () => {
    expect(MIN_REQUESTS).toBe(200);
    expect(ALMOST_ALL).toBe(0.95);
    expect(warningOf(day(200, 0, 190, 2))).toBe(1);
    expect(warningOf(day(200, 190, 10, 2))).toBe(2);
    expect(warningOf(day(200, 190, 190, 2))).toBe(2);
  });

  it('does not warn below the share, below 200 requests or with one account', () => {
    expect(warningOf(day(200, 189, 189, 2))).toBeNull();
    expect(warningOf(day(199, 199, 199, 2))).toBeNull();
    expect(warningOf(day(1000, 1000, 1000, 1))).toBeNull();
  });
});

describe('the forwarding headers', () => {
  it('count only while the proxy is not trusted', () => {
    expect(
      forwardedUntrusted(
        request('1.2.3.4', { 'x-forwarded-for': '5.6.7.8' }),
        false,
      ),
    ).toBe(true);
    expect(
      forwardedUntrusted(request('1.2.3.4', { 'x-real-ip': '5.6.7.8' }), false),
    ).toBe(true);
    expect(
      forwardedUntrusted(request('1.2.3.4', { 'x-real-ip': '5.6.7.8' }), true),
    ).toBe(false);
    expect(forwardedUntrusted(request('1.2.3.4'), false)).toBe(false);
  });
});

describe('the watch of the requests', () => {
  it('warns and pauses for untrusted forwarding headers, once in the error log', () => {
    const { ctx, watch } = world();
    watch.request(
      request('203.0.113.1', { 'x-forwarded-for': '198.51.100.7' }),
    );
    watch.request(request('203.0.113.1', { 'x-real-ip': '198.51.100.7' }));
    expect(proxyWarning(ctx)?.code).toBe(3);
    expect(errors(ctx)).toEqual([
      { action: 'proxyCheck', message: `Proxy-Prüfung: ${WARNINGS[3]}` },
    ]);
    // Paused: the action leaves no mark.
    watch.action(ctx.players.get('u_Anna')!, request('203.0.113.1'), 'token');
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
  });

  it('warns for a day of almost all requests from one address once two accounts acted', () => {
    const { ctx, watch } = world();
    for (let index = 0; index < 199; index++)
      watch.request(request('203.0.113.1'));
    watch.request(request('198.51.100.9'));
    expect(proxyWarning(ctx)).toBeNull();
    watch.action(ctx.players.get('u_Anna')!, request('203.0.113.1'), undefined);
    expect(proxyWarning(ctx)).toBeNull();
    watch.action(ctx.players.get('u_Bert')!, request('203.0.113.1'), undefined);
    expect(proxyWarning(ctx)?.code).toBe(1);
  });

  it('warns for private addresses, and counts a new day anew', () => {
    const { ctx, watch } = world();
    watch.action(ctx.players.get('u_Anna')!, request('10.0.0.2'), undefined);
    watch.action(ctx.players.get('u_Bert')!, request('10.0.0.3'), undefined);
    for (let index = 0; index < 199; index++)
      watch.request(request(`192.168.0.${index % 250}`));
    expect(proxyWarning(ctx)).toBeNull();
    ctx.clock.t = NOON + DAY;
    watch.request(request('192.168.0.1'));
    expect(proxyWarning(ctx)).toBeNull();
    ctx.clock.t = NOON;
    const fresh = world();
    fresh.watch.action(
      fresh.ctx.players.get('u_Anna')!,
      request('10.0.0.2'),
      undefined,
    );
    fresh.watch.action(
      fresh.ctx.players.get('u_Bert')!,
      request('10.0.0.3'),
      undefined,
    );
    for (let index = 0; index < 200; index++)
      fresh.watch.request(request(`192.168.0.${index % 250}`));
    expect(proxyWarning(fresh.ctx)?.code).toBe(2);
  });

  it('keeps the keyed marks of an action, never the address, and reports two sessions from two addresses', () => {
    const { ctx, watch } = world(true);
    const anna = ctx.players.get('u_Anna')!;
    watch.action(
      anna,
      request('10.0.0.1', { 'x-real-ip': '203.0.113.5' }),
      'token-1',
    );
    watch.action(
      anna,
      request('10.0.0.1', { 'x-real-ip': '198.51.100.6', 'user-agent': PHONE }),
      'token-2',
    );
    const marks = ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON));
    expect(marks.map((found) => found.address).sort()).toEqual(
      [
        keyed(SALT, 'address:203.0.113.5'),
        keyed(SALT, 'address:198.51.100.6'),
      ].sort(),
    );
    expect(JSON.stringify(marks)).not.toMatch(/203\.0\.113|198\.51|token-/);
    expect(ctx.accountWatch.cases()).toMatchObject([
      { kind: 'sharing', members: ['u_Anna'] },
    ]);
  });

  it('reads the device from the User-Agent', () => {
    const { ctx, watch } = world();
    watch.action(
      ctx.players.get('u_Anna')!,
      request('203.0.113.5', { 'user-agent': PHONE }),
      't',
    );
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))[0]!.device).toBe(
      keyed(SALT, 'device:mobile:safari'),
    );
  });

  it('counts the requests of each address apart', () => {
    const { ctx, watch } = world();
    watch.action(ctx.players.get('u_Anna')!, request('203.0.113.1'), undefined);
    watch.action(ctx.players.get('u_Bert')!, request('203.0.113.2'), undefined);
    for (let index = 0; index < 220; index++)
      watch.request(request(`198.51.100.${index % 200}`));
    expect(proxyWarning(ctx)).toBeNull();
  });

  it('sweeps nothing while the warning stands', () => {
    const { ctx, watch } = world();
    const anna = ctx.players.get('u_Anna')!;
    const bert = ctx.players.get('u_Bert')!;
    watch.action(anna, request('203.0.113.9'), 'a');
    watch.action(bert, request('203.0.113.9'), 'b');
    ctx.accountWatch.contact({
      sender: 'u_Anna',
      receiver: 'u_Bert',
      kind: 'attack',
      at: NOON,
    });
    // A warning that stands, raised after the marks (they stay here).
    ctx.admin.putSettings([
      ['proxyWarning', 1],
      ['proxyWarningAt', NOON],
    ]);
    watch.sweep();
    expect(ctx.accountWatch.cases()).toEqual([]);
    ctx.clock.t = NOON + DAY + 1;
    watch.sweep();
    expect(ctx.accountWatch.cases()).toHaveLength(1);
  });

  it('keeps no mark without a session token', () => {
    const { ctx, watch } = world();
    watch.action(ctx.players.get('u_Anna')!, request('203.0.113.5'), undefined);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
  });

  it('never fails a request: an error goes into the error log', () => {
    const { ctx, watch } = world();
    const broken = vi.spyOn(ctx.accountWatch, 'mark').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(() =>
      watch.action(ctx.players.get('u_Anna')!, request('203.0.113.5'), 't'),
    ).not.toThrow();
    vi.spyOn(ctx.accountWatch, 'purge').mockImplementation(() => {
      throw new Error('locked');
    });
    expect(() => watch.sweep()).not.toThrow();
    vi.spyOn(ctx.admin, 'putSettings').mockImplementation(() => {
      throw new Error('busy');
    });
    expect(() =>
      watch.request(request('1.2.3.4', { 'x-real-ip': '5.6.7.8' })),
    ).not.toThrow();
    expect(errors(ctx).map((found) => [found.action, found.message])).toEqual([
      ['accountWatch', 'Error: disk full'],
      ['accountWatch', 'Error: locked'],
      ['accountWatch', 'Error: busy'],
    ]);
    broken.mockRestore();
  });

  it('sweeps for multiple accounts and purges', () => {
    const { ctx, watch } = world();
    const purge = vi.spyOn(ctx.accountWatch, 'purge');
    watch.sweep();
    expect(purge).toHaveBeenCalledWith(NOON - 30 * DAY);
  });
});
