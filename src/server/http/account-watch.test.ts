// The request side of the account watch (#540; the security review of the
// coordinator): only signed-in actions count, nothing at all while the
// detection is off, the proxy check only warns, the counts of a day stay
// bounded, and nothing here fails a request.
import type { IncomingMessage } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { WARNINGS } from '../../core/account-watch-texts.ts';
import { DAY } from '../audit.ts';
import { keyed } from '../game/account-device.ts';
import { DETECT, minuteOf, proxyWarning } from '../game/account-watch.ts';
import { addUser, testCtx, type TestCtx, setClock } from '../test-helpers.ts';
import {
  ALMOST_ALL,
  countAction,
  forwardedUntrusted,
  freshDay,
  slide,
  HEADER_ACTIONS,
  MAX_ADDRESSES,
  MIN_ACTIONS,
  requestWatch,
  SHARE_SPAN,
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

function world(
  trustProxy = false,
  detect = 1,
): { context: TestCtx; watch: ReturnType<typeof requestWatch> } {
  const context = testCtx(NOON);
  addUser(context, 'Anna');
  addUser(context, 'Bert');
  context.admin.putSettings([[DETECT, detect]]);
  return {
    context,
    watch: requestWatch({ context, trustProxy, salt: SALT }),
  };
}

const user = (context: TestCtx, name: string) =>
  context.players.get(`u_${name}`)!;

const errors = (context: TestCtx) =>
  context.db.prepare('SELECT action, message FROM error_events').all() as {
    action: string;
    message: string;
  }[];

describe('the warning of a day', () => {
  /**
   * A day of <total> actions of <accounts> accounts, whose window of 12
   * hours has <half> actions, <hidden> private, <top> of one address.
   */
  const dayIndex = (
    total: number,
    hidden: number,
    highest: number,
    accounts: number,
    half = total,
  ) => {
    const count = freshDay(0);
    return {
      ...count,
      total,
      accounts: new Set(
        Array.from({ length: accounts }, (_unused, index) => `u_${index}`),
      ),
      window: { ...count.window, total: half, hidden, highest },
    };
  };

  it('warns for 90 % of the last 12 hours from one address or from private ones (owner, 2026-12-01)', () => {
    expect([
      MIN_ACTIONS,
      ALMOST_ALL,
      SHARE_SPAN,
      HEADER_ACTIONS,
      MAX_ADDRESSES,
    ]).toEqual([200, 0.9, 12 * 60 * 60_000, 10, 10_000]);
    expect(warningOf(dayIndex(200, 0, 180, 2))).toBe(1);
    expect(warningOf(dayIndex(200, 180, 10, 2))).toBe(2);
    expect(warningOf(dayIndex(200, 180, 180, 2))).toBe(2);
    // The share is of the window: 90 of its 100, in a day of 200.
    expect(warningOf(dayIndex(200, 0, 90, 2, 100))).toBe(1);
    expect(warningOf(dayIndex(200, 0, 89, 2, 100))).toBeNull();
  });

  it('does not warn below the share, below 200 actions a day or with one account', () => {
    expect(warningOf(dayIndex(200, 179, 179, 2))).toBeNull();
    expect(warningOf(dayIndex(199, 199, 199, 2))).toBeNull();
    expect(warningOf(dayIndex(1000, 1000, 1000, 1))).toBeNull();
  });

  it('warns for forwarding headers only from 10 actions of at least two accounts', () => {
    const count = freshDay(0);
    for (let index = 0; index < 9; index++)
      countAction(count, 'u_A', 'a', false, true, 0);
    countAction(count, 'u_B', 'b', false, false, 0);
    expect(warningOf(count)).toBeNull();
    countAction(count, 'u_A', 'a', false, true, 0);
    expect(warningOf(count)).toBeNull();
    countAction(count, 'u_B', 'b', false, true, 0);
    expect(warningOf(count)).toBe(3);
    // Two accounts alone are not enough: 10 actions.
    const fewer = freshDay(0);
    countAction(fewer, 'u_A', 'a', false, true, 0);
    countAction(fewer, 'u_B', 'b', false, true, 0);
    expect(warningOf(fewer)).toBeNull();
  });
});

describe('the counts of a day', () => {
  it('keep the most actions of one address, private ones and accounts apart', () => {
    const count = freshDay(0);
    countAction(count, 'u_A', 'one', true, false, 0);
    countAction(count, 'u_A', 'one', false, false, 0);
    countAction(count, 'u_B', 'two', false, false, 0);
    expect(count.total).toBe(3);
    expect(count.window).toMatchObject({ total: 3, hidden: 1, highest: 2 });
    expect(count.accounts).toEqual(new Set(['u_A', 'u_B']));
    expect(count.window.addresses).toEqual(
      new Map([
        ['one', 2],
        ['two', 1],
      ]),
    );
  });

  it('tell at most 10 000 addresses apart: more count only in the total', () => {
    const count = freshDay(0);
    for (let index = 0; index < MAX_ADDRESSES; index++)
      count.window.addresses.set(`a${index}`, 1);
    countAction(count, 'u_A', 'new', false, false, 0);
    expect(count.window.addresses.size).toBe(MAX_ADDRESSES);
    expect(count.window.addresses.has('new')).toBe(false);
    expect(count.total).toBe(1);
    expect(count.window.total).toBe(1);
    // A known address still counts.
    countAction(count, 'u_A', 'a7', false, false, 0);
    expect(count.window.addresses.get('a7')).toBe(2);
    expect(count.window.highest).toBe(2);
  });
});

describe('the window of 12 hours (owner, 2026-12-01, Q12: sliding)', () => {
  const HOUR = 60 * 60_000;

  it('drops an action once it is 12 hours old, and the count of its address', () => {
    const count = freshDay(0);
    countAction(count, 'u_A', 'one', true, false, 0);
    countAction(count, 'u_A', 'one', false, false, HOUR);
    countAction(count, 'u_B', 'two', false, false, 2 * HOUR);
    expect(count.window).toMatchObject({ total: 3, hidden: 1, highest: 2 });
    // Just under 12 hours after the first: all three still count.
    slide(count.window, SHARE_SPAN - 1);
    expect(count.window.total).toBe(3);
    slide(count.window, SHARE_SPAN);
    expect(count.window).toMatchObject({ total: 2, hidden: 0, highest: 1 });
    expect(count.window.addresses).toEqual(
      new Map([
        ['one', 1],
        ['two', 1],
      ]),
    );
    slide(count.window, SHARE_SPAN + 2 * HOUR);
    expect(count.window).toMatchObject({ total: 0, hidden: 0, highest: 0 });
    expect(count.window.addresses.size).toBe(0);
    // The day keeps its count: only the window slides.
    expect(count.total).toBe(3);
  });

  it('keeps the top of another address when a smaller one leaves, and frees the list', () => {
    const count = freshDay(0);
    countAction(count, 'u_A', 'small', false, false, 0);
    for (let index = 0; index < 3; index++)
      countAction(count, 'u_A', 'big', false, false, HOUR);
    slide(count.window, SHARE_SPAN);
    expect(count.window.highest).toBe(3);
    // One of four dropped: the list is kept until half of it is dropped.
    expect(count.window.head).toBe(1);
    expect(count.window.actions).toHaveLength(4);
    slide(count.window, SHARE_SPAN + HOUR);
    expect(count.window.highest).toBe(0);
    expect(count.window.actions).toEqual([]);
  });

  it('counts an address that was not told apart only in the total and drops it so', () => {
    const count = freshDay(0);
    for (let index = 0; index < MAX_ADDRESSES; index++)
      count.window.addresses.set(`a${index}`, 1);
    countAction(count, 'u_A', 'new', true, false, 0);
    expect(count.window.actions).toEqual([
      { moment: 0, address: null, hidden: true },
    ]);
    slide(count.window, SHARE_SPAN);
    expect(count.window).toMatchObject({ total: 0, hidden: 0 });
    expect(count.window.addresses.size).toBe(MAX_ADDRESSES);
  });

  it('warns for 90 % of the last 12 hours across the end of the day', () => {
    const count = freshDay(0);
    // 20 actions of another address in the morning, then 180 of one.
    for (let index = 0; index < 20; index++)
      countAction(count, 'u_B', 'other', false, false, 0);
    for (let index = 0; index < 180; index++)
      countAction(count, 'u_A', 'one', false, false, 6 * HOUR);
    expect(warningOf(count)).toBe(1);
    // 12 hours on, the morning has left the window, the day count stays.
    const next = freshDay(1, count.window);
    countAction(next, 'u_A', 'one', false, false, SHARE_SPAN + HOUR);
    expect(next.window.total).toBe(181);
    expect(next.total).toBe(1);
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

describe('the watch of the actions', () => {
  it('computes, counts and keeps nothing while the detection is off', () => {
    const { context, watch } = world(false, 0);
    const settings = vi.spyOn(context.admin, 'putSettings');
    for (let index = 0; index < 20; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request('10.0.0.1', { 'x-real-ip': '1.2.3.4' }),
        't',
      );
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
    expect(proxyWarning(context)).toBeNull();
    expect(settings).not.toHaveBeenCalled();
  });

  it('warns for untrusted forwarding headers of two accounts, once in the error log, and keeps the marks', () => {
    const { context, watch } = world();
    for (let index = 0; index < 10; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request('203.0.113.1', { 'x-forwarded-for': '198.51.100.7' }),
        `t${index % 2}`,
      );
    expect(proxyWarning(context)?.code).toBe(3);
    expect(errors(context)).toEqual([
      { action: 'proxyCheck', message: `Proxy-Prüfung: ${WARNINGS[3]}` },
    ]);
    // It only warns: the marks stay and the watch goes on.
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(
      1,
    );
  });

  it('warns for a day of almost all actions from one address once two accounts acted', () => {
    const { context, watch } = world();
    for (let index = 0; index < 199; index++)
      watch.action(user(context, 'Anna'), request('203.0.113.1'), undefined);
    watch.action(user(context, 'Anna'), request('198.51.100.9'), undefined);
    expect(proxyWarning(context)).toBeNull();
    watch.action(user(context, 'Bert'), request('203.0.113.1'), undefined);
    expect(proxyWarning(context)?.code).toBe(1);
  });

  it('measures the share over the last 12 hours, the 200 actions over the day (owner, 2026-12-01)', () => {
    const { context, watch } = world();
    // Half past midnight: 150 actions from many addresses, more than 12
    // hours before the afternoon, so they leave the window (Q12).
    setClock(context, NOON - 11.5 * 60 * 60_000);
    for (let index = 0; index < 150; index++)
      watch.action(
        user(context, 'Anna'),
        request(`203.0.113.${index % 200}`),
        undefined,
      );
    // One in the afternoon: 50 actions of two accounts from one address.
    setClock(context, NOON + 60 * 60_000);
    for (let index = 0; index < 49; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request('198.51.100.1'),
        undefined,
      );
    expect(proxyWarning(context)).toBeNull();
    watch.action(user(context, 'Bert'), request('198.51.100.1'), undefined);
    expect(proxyWarning(context)?.code).toBe(1);
  });

  it('keeps the morning in the window within 12 hours: no fixed halves of the day (Q12)', () => {
    const { context, watch } = world();
    // Two hours before noon: 150 actions from many addresses.
    setClock(context, NOON - 2 * 60 * 60_000);
    for (let index = 0; index < 150; index++)
      watch.action(
        user(context, 'Anna'),
        request(`203.0.113.${index % 200}`),
        undefined,
      );
    // An hour after noon: 50 of one address are a quarter of the window.
    setClock(context, NOON + 60 * 60_000);
    for (let index = 0; index < 50; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request('198.51.100.1'),
        undefined,
      );
    expect(proxyWarning(context)).toBeNull();
  });

  it('warns for private addresses, and counts a new day anew', () => {
    const { context, watch } = world();
    for (let index = 0; index < 199; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request(`192.168.0.${index % 250}`),
        undefined,
      );
    expect(proxyWarning(context)).toBeNull();
    setClock(context, NOON + DAY);
    watch.action(user(context, 'Anna'), request('192.168.0.1'), undefined);
    expect(proxyWarning(context)).toBeNull();
    const fresh = world();
    for (let index = 0; index < 200; index++)
      fresh.watch.action(
        user(fresh.context, index % 2 ? 'Anna' : 'Bert'),
        request(`192.168.0.${index % 250}`),
        undefined,
      );
    expect(proxyWarning(fresh.context)?.code).toBe(2);
  });

  it('counts the actions of each address apart', () => {
    const { context, watch } = world();
    for (let index = 0; index < 220; index++)
      watch.action(
        user(context, index % 2 ? 'Anna' : 'Bert'),
        request(`198.51.100.${index % 200}`),
        undefined,
      );
    expect(proxyWarning(context)).toBeNull();
  });

  it('keeps the keyed marks of an action with its device, never the address or the token', () => {
    const { context, watch } = world(true);
    watch.action(
      user(context, 'Anna'),
      request('10.0.0.1', { 'x-real-ip': '203.0.113.5', 'user-agent': PHONE }),
      'token-1',
    );
    const marks = context.accountWatch.marksAt('u_Anna', minuteOf(NOON));
    expect(marks).toEqual([
      {
        session: keyed(SALT, 'session:token-1'),
        address: keyed(SALT, 'address:203.0.113.5'),
        device: keyed(SALT, 'device:mobile:safari'),
      },
    ]);
    expect(JSON.stringify(marks)).not.toMatch(/203\.0\.113|token-/);
  });

  it('keeps no mark without a session token', () => {
    const { context, watch } = world();
    watch.action(user(context, 'Anna'), request('203.0.113.5'), undefined);
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
  });

  it('never fails a request: an error goes into the error log', () => {
    const { context, watch } = world();
    vi.spyOn(context.accountWatch, 'mark').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(() =>
      watch.action(user(context, 'Anna'), request('203.0.113.5'), 't'),
    ).not.toThrow();
    vi.spyOn(context.accountWatch, 'purge').mockImplementation(() => {
      throw new Error('locked');
    });
    expect(() => watch.sweep()).not.toThrow();
    expect(
      errors(context).map((found) => [found.action, found.message]),
    ).toEqual([
      ['accountWatch', 'Error: disk full'],
      ['accountWatch', 'Error: locked'],
    ]);
  });

  it('sweeps for multiple accounts and purges', () => {
    const { context, watch } = world();
    const purge = vi.spyOn(context.accountWatch, 'purge');
    watch.sweep();
    expect(purge).toHaveBeenCalledWith(NOON - 30 * DAY);
  });
});
