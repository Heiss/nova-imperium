// The request side of the account watch (#540): every action of a signed-in
// account (POST /api/action) counts for the proxy check of the day and leaves
// its marks (the keyed hashes of session, address and device); the sweep
// looks for multiple accounts. While „Erkennung“ is off nothing is computed,
// counted or kept. Nothing here ever fails a request: an error goes into the
// error log.
//   The proxy check counts only signed-in actions, never other requests (no
//   health check, nothing before a sign-in), and warns when (a) 90 % of the
//   actions of the last 12 hours come from one address, or (b) from private
//   addresses (owner, 2026-12-01; the 12 hours are the UTC halves of the
//   day, [V]), once the day has MIN_ACTIONS actions of two accounts, or (c)
//   at least HEADER_ACTIONS actions of at least two accounts carried
//   X-Forwarded-For or X-Real-IP while NOVA_TRUST_PROXY is off. It only
//   warns (owner, 2026-12-01). The counts are kept in memory: a restart
//   counts anew; at most MAX_ADDRESSES addresses a half day are told apart.
import type { IncomingMessage } from 'node:http';
import {
  dayOf,
  noteAction,
  raiseWarning,
  sweepWatch,
  type WarningCode,
  watchSwitches,
} from '../game/account-watch.ts';
import { isPrivateAddress, keyed, marksOf } from '../game/account-device.ts';
import type { Ctx } from '../game/context.ts';
import type { User } from '../db/repos/players.ts';
import { noteServerError } from '../error-log.ts';
import { clientIp } from './request.ts';

/** A day needs this many actions of two accounts before it can warn (owner, 2026-12-01). */
export const MIN_ACTIONS = 200;

/** „Almost all“: this share of the actions of the half day (owner, 2026-12-01). */
export const ALMOST_ALL = 0.9;

/** The span the share is measured over: 12 hours, the UTC halves of a day (owner, 2026-12-01; the halves [V]). */
export const SHARE_SPAN = 12 * 60 * 60_000;

/** Actions with an untrusted forwarding header that warn, from two accounts or more ([V]). */
export const HEADER_ACTIONS = 10;

/** The addresses of a half day told apart; more count only in the total ([V]). */
export const MAX_ADDRESSES = 10_000;

/** The actions of one half day, the span of the share. */
export interface HalfCount {
  start: number;
  total: number;
  /** Actions from private addresses. */
  hidden: number;
  /** Actions per keyed address, at most MAX_ADDRESSES of them. */
  addresses: Map<string, number>;
  /** The most actions of one address. */
  top: number;
}

/** The actions of one day. */
export interface DayCount {
  day: number;
  total: number;
  /** The accounts that acted. */
  accounts: Set<string>;
  /** Actions with an untrusted forwarding header, and their accounts. */
  forwarded: number;
  forwarders: Set<string>;
  /** The current half day. */
  half: HalfCount;
}

const freshHalf = (start: number): HalfCount => ({
  start,
  total: 0,
  hidden: 0,
  addresses: new Map(),
  top: 0,
});

export const freshDay = (day: number): DayCount => ({
  day,
  total: 0,
  accounts: new Set(),
  forwarded: 0,
  forwarders: new Set(),
  half: freshHalf(day),
});

/** The start of the half day of a time. */
export const halfOf = (time: number): number => time - (time % SHARE_SPAN);

/** The warning of the counts of a day and its half, or null. */
export function warningOf(count: DayCount): WarningCode | null {
  if (count.forwarded >= HEADER_ACTIONS && count.forwarders.size >= 2) return 3;
  if (count.total < MIN_ACTIONS || count.accounts.size < 2) return null;
  const { half } = count;
  const share = (part: number): boolean => part >= half.total * ALMOST_ALL;
  if (share(half.hidden)) return 2;
  if (share(half.top)) return 1;
  return null;
}

/** Counts an action of <account> from the keyed <address> into the day and its half. */
export function countAction(
  count: DayCount,
  account: string,
  address: string,
  hidden: boolean,
  forwarded: boolean,
): void {
  count.total++;
  count.accounts.add(account);
  if (forwarded) {
    count.forwarded++;
    count.forwarders.add(account);
  }
  const { half } = count;
  half.total++;
  if (hidden) half.hidden++;
  const known = half.addresses.get(address);
  if (known === undefined && half.addresses.size >= MAX_ADDRESSES) return;
  const now = (known ?? 0) + 1;
  half.addresses.set(address, now);
  half.top = Math.max(half.top, now);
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
  /** Counts an action of a signed-in account and keeps its marks. */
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
  const safely = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      failed('accountWatch')(error);
    }
  };
  const today = (): DayCount => {
    const now = ctx.now();
    const day = dayOf(now);
    if (count.day !== day) count = freshDay(day);
    const half = halfOf(now);
    if (count.half.start !== half) count.half = freshHalf(half);
    return count;
  };
  return {
    action: (user, req, token) =>
      safely(() => {
        if (!watchSwitches(ctx).detect) return;
        const address = clientIp(req, trustProxy);
        const day = today();
        countAction(
          day,
          user.id,
          keyed(salt, `address:${address}`),
          isPrivateAddress(address),
          forwardedUntrusted(req, trustProxy),
        );
        const code = warningOf(day);
        if (code !== null) raiseWarning(ctx, code, note);
        if (!token) return;
        const mark = marksOf(salt, token, address, req.headers['user-agent']);
        noteAction(ctx, user, mark);
      }),
    sweep: () => safely(() => sweepWatch(ctx)),
  };
}
