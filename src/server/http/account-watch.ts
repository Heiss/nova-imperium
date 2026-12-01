// The request side of the account watch (#540): every API request counts
// for the proxy check of the day, every action of a signed-in account leaves
// its marks (the keyed hashes of session, address and device), and the sweep
// looks for multiple accounts. Nothing here ever fails a request: an error
// goes into the error log.
//   The proxy check warns when (a) almost all requests of a day come from one
//   address, or (b) from private addresses (at least MIN_REQUESTS requests and
//   two accounts that acted that day, [V]), or (c) X-Forwarded-For or
//   X-Real-IP arrive while NOVA_TRUST_PROXY is off. The counts of the day are
//   kept in memory ([V]): a restart counts the day anew.
import type { IncomingMessage } from 'node:http';
import {
  dayOf,
  noteAction,
  proxyWarning,
  raiseWarning,
  sweepWatch,
  type WarningCode,
} from '../game/account-watch.ts';
import { isPrivateAddress, keyed, marksOf } from '../game/account-device.ts';
import type { Ctx } from '../game/context.ts';
import type { User } from '../db/repos/players.ts';
import { noteServerError } from '../error-log.ts';
import { clientIp } from './request.ts';

/** A day needs this many requests before it can warn ([V]). */
export const MIN_REQUESTS = 200;

/** „Almost all“: this share of the requests of a day ([V]). */
export const ALMOST_ALL = 0.95;

/** The requests of one day. */
export interface DayCount {
  day: number;
  total: number;
  /** Requests from private addresses. */
  hidden: number;
  /** Requests per keyed address. */
  addresses: Map<string, number>;
  /** The accounts that acted. */
  accounts: Set<string>;
}

export const freshDay = (day: number): DayCount => ({
  day,
  total: 0,
  hidden: 0,
  addresses: new Map(),
  accounts: new Set(),
});

/** The warning of the counts of a day, or null. */
export function warningOf(count: DayCount): WarningCode | null {
  if (count.total < MIN_REQUESTS || count.accounts.size < 2) return null;
  const share = (part: number): boolean => part >= count.total * ALMOST_ALL;
  if (share(count.hidden)) return 2;
  if (share(Math.max(...count.addresses.values()))) return 1;
  return null;
}

/** Whether a request carries the forwarding headers of a proxy that is not trusted. */
export const forwardedUntrusted = (
  req: IncomingMessage,
  trustProxy: boolean,
): boolean =>
  !trustProxy &&
  (req.headers['x-forwarded-for'] !== undefined ||
    req.headers['x-real-ip'] !== undefined);

/** What the watch needs of the app. */
export interface WatchDeps {
  ctx: Ctx;
  trustProxy: boolean;
  salt: Uint8Array;
  log?: (msg: string, e?: unknown) => void;
}

/** The account watch of an app. */
export interface RequestWatch {
  /** Counts an API request for the proxy check. */
  request(req: IncomingMessage): void;
  /** Keeps the marks of an action of a signed-in account. */
  action(user: User, req: IncomingMessage, token: string | undefined): void;
  /** Looks for multiple accounts and deletes what is older than 30 days. */
  sweep(): void;
}

export function requestWatch(d: WatchDeps): RequestWatch {
  const { ctx, trustProxy, salt } = d;
  let count = freshDay(dayOf(ctx.now()));
  const failed = (action: string) => (error: unknown) =>
    noteServerError(ctx, { action, error }, d.log);
  // A warning, no failure: the text alone, without a stack.
  const note = (text: string): void =>
    failed('proxyCheck')(`Proxy-Prüfung: ${text}`);
  const safely = (action: string, work: () => void): void => {
    try {
      work();
    } catch (error) {
      failed(action)(error);
    }
  };
  const today = (): DayCount => {
    const day = dayOf(ctx.now());
    if (count.day !== day) count = freshDay(day);
    return count;
  };
  const check = (): void => {
    const code = warningOf(count);
    if (code !== null) raiseWarning(ctx, code, note);
  };
  return {
    request: (req) =>
      safely('accountWatch', () => {
        if (forwardedUntrusted(req, trustProxy)) raiseWarning(ctx, 3, note);
        const address = clientIp(req, trustProxy);
        const day = today();
        day.total++;
        if (isPrivateAddress(address)) day.hidden++;
        const key = keyed(salt, `address:${address}`);
        day.addresses.set(key, (day.addresses.get(key) ?? 0) + 1);
        check();
      }),
    action: (user, req, token) =>
      safely('accountWatch', () => {
        today().accounts.add(user.id);
        check();
        if (!token) return;
        const address = clientIp(req, trustProxy);
        const mark = marksOf(salt, token, address, req.headers['user-agent']);
        noteAction(ctx, user, mark, proxyWarning(ctx) !== null);
      }),
    sweep: () =>
      safely('accountWatch', () => sweepWatch(ctx, proxyWarning(ctx) !== null)),
  };
}
