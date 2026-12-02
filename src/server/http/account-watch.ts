// The request side of the account watch (#540): every action of a signed-in
// account (POST /api/action) counts for the proxy check of the day and leaves
// its marks (the keyed hashes of session, address and device); the sweep
// looks for multiple accounts. While „Erkennung“ is off nothing is computed,
// counted or kept. Nothing here ever fails a request: an error goes into the
// error log.
//   The proxy check counts only signed-in actions, never other requests (no
//   health check, nothing before a sign-in), and warns when (a) 90 % of the
//   actions of the last 12 hours come from one address, or (b) from private
//   addresses (owner, 2026-12-01; the 12 hours are a sliding window, owner,
//   2026-12-01, Q12), once the day has MIN_ACTIONS actions of two accounts, or (c)
//   at least HEADER_ACTIONS actions of at least two accounts carried
//   X-Forwarded-For or X-Real-IP while NOVA_TRUST_PROXY is off. It only
//   warns (owner, 2026-12-01). The counts are kept in memory: a restart
//   counts anew; at most MAX_ADDRESSES addresses of the window are told
//   apart.
import type { IncomingMessage } from 'node:http';
import {
  proxyCheckNote,
  type WarningCode,
} from '../../core/account-watch-texts.ts';
import {
  dayOf,
  noteAction,
  raiseWarning,
  sweepWatch,
  watchSwitches,
} from '../game/account-watch.ts';
import { isPrivateAddress, keyed, marksOf } from '../game/account-device.ts';
import type { Ctx } from '../game/context.ts';
import type { User } from '../db/repos/players.ts';
import { noteServerError } from '../error-log.ts';
import { clientIp } from './request.ts';

/** A day needs this many actions of two accounts before it can warn (owner, 2026-12-01). */
export const MIN_ACTIONS = 200;

/** „Almost all“: this share of the actions of the window (owner, 2026-12-01). */
export const ALMOST_ALL = 0.9;

/** The span the share is measured over: the last 12 hours, a sliding window (owner, 2026-12-01, Q12). */
export const SHARE_SPAN = 12 * 60 * 60_000;

/** Actions with an untrusted forwarding header that warn, from two accounts or more ([V]). */
export const HEADER_ACTIONS = 10;

/** The addresses of the window told apart; more count only in the total ([V]). */
export const MAX_ADDRESSES = 10_000;

/** One action in the window: when, from which keyed address (null: not told apart), private or not. */
interface WindowAction {
  at: number;
  address: string | null;
  hidden: boolean;
}

/** The actions of the last SHARE_SPAN, the span of the share. */
export interface ShareWindow {
  /** The actions in the window, oldest first, from `head` on. */
  actions: WindowAction[];
  head: number;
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
  /** The last 12 hours; it slides on over the end of the day. */
  window: ShareWindow;
}

const freshWindow = (): ShareWindow => ({
  actions: [],
  head: 0,
  total: 0,
  hidden: 0,
  addresses: new Map(),
  top: 0,
});

export const freshDay = (
  day: number,
  window: ShareWindow = freshWindow(),
): DayCount => ({
  day,
  total: 0,
  accounts: new Set(),
  forwarded: 0,
  forwarders: new Set(),
  window,
});

/** The most actions of one address in the window. */
const topOf = (addresses: ReadonlyMap<string, number>): number =>
  Math.max(0, ...addresses.values());

/** Takes one action out of the window; true when it was of the address with the most. */
function drop(window: ShareWindow, old: WindowAction): boolean {
  window.total--;
  if (old.hidden) window.hidden--;
  if (old.address === null) return false;
  const left = (window.addresses.get(old.address) ?? 1) - 1;
  if (left) window.addresses.set(old.address, left);
  else window.addresses.delete(old.address);
  return left + 1 === window.top;
}

/** Drops the actions older than SHARE_SPAN before <now> from the window. */
export function slide(window: ShareWindow, now: number): void {
  const { actions } = window;
  let recount = false;
  for (
    let old = actions[window.head];
    old && old.at <= now - SHARE_SPAN;
    old = actions[window.head]
  ) {
    window.head++;
    recount = drop(window, old) || recount;
  }
  if (recount) window.top = topOf(window.addresses);
  // The dropped actions go once they are half the list.
  if (window.head * 2 > actions.length) {
    window.actions = actions.slice(window.head);
    window.head = 0;
  }
}

/** The warning of the counts of a day and its window, or null. */
export function warningOf(count: DayCount): WarningCode | null {
  if (count.forwarded >= HEADER_ACTIONS && count.forwarders.size >= 2) return 3;
  if (count.total < MIN_ACTIONS || count.accounts.size < 2) return null;
  const { window } = count;
  const share = (part: number): boolean => part >= window.total * ALMOST_ALL;
  if (share(window.hidden)) return 2;
  if (share(window.top)) return 1;
  return null;
}

/** Counts an action of <account> from the keyed <address> at <now> into the day and its window. */
export function countAction(
  count: DayCount,
  account: string,
  address: string,
  hidden: boolean,
  forwarded: boolean,
  now: number,
): void {
  count.total++;
  count.accounts.add(account);
  if (forwarded) {
    count.forwarded++;
    count.forwarders.add(account);
  }
  const { window } = count;
  slide(window, now);
  window.total++;
  if (hidden) window.hidden++;
  const known = window.addresses.get(address);
  const told = known !== undefined || window.addresses.size < MAX_ADDRESSES;
  window.actions.push({ at: now, address: told ? address : null, hidden });
  if (!told) return;
  const actions = (known ?? 0) + 1;
  window.addresses.set(address, actions);
  window.top = Math.max(window.top, actions);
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
    failed('proxyCheck')(proxyCheckNote(text));
  const safely = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      failed('accountWatch')(error);
    }
  };
  // A new day counts anew; the window of the last 12 hours slides on.
  const today = (): DayCount => {
    const day = dayOf(ctx.now());
    if (count.day !== day) count = freshDay(day, count.window);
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
          ctx.now(),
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
