// The watch of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01). Two server-wide switches of the tab
// „Automatisierung“: „Erkennung“ keeps the marks of the actions and reports
// a case to the admin, „Automatisch sperren“ also suspends the accounts of a
// new case until the admin decides. Off by default ([V]).
//   Sharing: two sessions of one account act in the same minute from two
//   addresses, and the devices do not match the account: one of them is not
//   known (not used before the day of the minute, [V]), or both are the same
//   known device with two different browser versions.
//   Multiple accounts: a fleet of one account reached the planet of another
//   (a transport, an attack, a missile attack) and both accounts acted from
//   one address in the last 30 days; a pair that shares a connection with
//   the admin's confirmation is no case.
// While the proxy check warns (proxy-watch.ts), nothing is reported and
// nothing suspended. Every new case and every suspension is in the audit log.
import { ACCOUNT_DETECT, ACCOUNT_SUSPEND } from '../../core/bot-brake.ts';
import { DAY, record } from '../audit.ts';
import type { CaseKind, Contact, Mark } from '../db/repos/account-watch.ts';
import type { User } from '../db/repos/players.ts';
import type { Ctx } from './context.ts';

export const MINUTE = 60_000;

/** How long the marks and contacts are kept, and closed cases after closing. */
export const KEEP = 30 * DAY;

/** The keys of the switches in the table `settings` (core/bot-brake.ts). */
export const DETECT = ACCOUNT_DETECT;
export const SUSPEND = ACCOUNT_SUSPEND;

/** The last sweep of the multiple accounts (a time in the table `settings`). */
export const SWEPT = 'accountSwept';

/** The missions that count as a contact between two accounts ([V]). */
export const CONTACTS: ReadonlySet<string> = new Set([
  'transport',
  'attack',
  'missile',
]);

/** The reasons of an automatic suspension ([V]). */
export const REASONS: Readonly<Record<CaseKind, string>> = {
  sharing:
    'Automatisch gesperrt: Verdacht auf ein geteiltes Konto. Die Spielleitung prüft den Fall.',
  multiple:
    'Automatisch gesperrt: Verdacht auf Mehrfachkonten. Die Spielleitung prüft den Fall.',
};

/** The switches as saved; missing ones are off. */
export function watchSwitches(ctx: Ctx): { detect: boolean; suspend: boolean } {
  const detect = ctx.admin.setting(DETECT) === 1;
  return { detect, suspend: detect && ctx.admin.setting(SUSPEND) === 1 };
}

/** The minute of a time. */
export const minuteOf = (time: number): number => time - (time % MINUTE);

/** The start of the UTC day of a time. */
export const dayOf = (time: number): number => time - (time % DAY);

/**
 * Whether the marks of one account in one minute are sharing: two sessions
 * from two addresses whose devices do not match the account (<known>).
 */
export function isSharing(
  marks: readonly Mark[],
  known: (device: string) => boolean,
): boolean {
  // Each pair is seen twice, and a mark with itself never counts: one session.
  return marks.some((one) =>
    marks.some(
      (other) =>
        one.session !== other.session &&
        one.address !== other.address &&
        (!known(one.device) ||
          !known(other.device) ||
          (one.device === other.device && one.version !== other.version)),
    ),
  );
}

/**
 * Opens or counts a case; a new one goes into the audit log and, with
 * „Automatisch sperren“, suspends its accounts until the admin decides.
 */
export function reportCase(
  ctx: Ctx,
  kind: CaseKind,
  members: readonly string[],
  detail: object,
): void {
  const fresh = ctx.accountWatch.report(kind, members, ctx.now(), detail);
  if (!fresh) return;
  record(ctx, {
    category: 'system',
    action: 'accountCase',
    target: members[0] ?? null,
    detail: { kind, members },
  });
  if (watchSwitches(ctx).suspend) suspendAll(ctx, kind, members);
}

/** Suspends the accounts of a new case, never an admin or one already suspended. */
function suspendAll(
  ctx: Ctx,
  kind: CaseKind,
  members: readonly string[],
): void {
  for (const id of members) {
    const player = ctx.players.get(id);
    if (!player || player.admin || ctx.admin.suspension(id, ctx.now()))
      continue;
    ctx.admin.suspend(id, REASONS[kind], null);
    ctx.players.deleteLoginTokens(id);
    const sessions = ctx.players.deleteSessions(id);
    record(ctx, {
      category: 'system',
      action: 'accountSuspend',
      target: id,
      detail: { kind, sessions },
    });
  }
}

/**
 * Keeps the marks of an action and reports sharing. Nothing while the
 * detection is off or <paused>: under a proxy that hides the addresses
 * every account would share the address of the proxy.
 */
export function noteAction(
  ctx: Ctx,
  player: User,
  mark: Mark,
  paused: boolean,
): void {
  if (paused || !watchSwitches(ctx).detect) return;
  const minute = minuteOf(ctx.now());
  ctx.accountWatch.mark(player.id, minute, mark);
  const day = dayOf(minute);
  const marks = ctx.accountWatch.marksAt(player.id, minute);
  if (
    isSharing(marks, (device) => ctx.accountWatch.knows(player.id, device, day))
  )
    reportCase(ctx, 'sharing', [player.id], { minute });
}

/** Keeps a fleet of one account that reached the planet of another. */
export function noteContact(
  ctx: Ctx,
  sender: string,
  receiver: string,
  mission: string,
  at: number,
): void {
  if (sender === receiver || !CONTACTS.has(mission)) return;
  if (!watchSwitches(ctx).detect) return;
  ctx.accountWatch.contact({ sender, receiver, kind: mission, at });
}

/** The contacts by pair of accounts, the pair sorted. */
export function byPair(contacts: readonly Contact[]): Map<string, Contact[]> {
  const pairs = new Map<string, Contact[]>();
  for (const contact of contacts) {
    const key = [contact.sender, contact.receiver].sort().join(' ');
    pairs.set(key, [...(pairs.get(key) ?? []), contact]);
  }
  return pairs;
}

/** Whether the admin confirmed that the two share a connection. */
const confirmedPair = (ctx: Ctx, one: string, other: string): boolean =>
  ctx.accountWatch.connection(one, other)?.confirmed != null;

/**
 * The sweep: reports the multiple accounts of the contacts since the last
 * sweep (nothing while off or <paused>), then deletes what is older than 30
 * days.
 */
export function sweepWatch(ctx: Ctx, paused: boolean): void {
  const now = ctx.now();
  if (watchSwitches(ctx).detect && !paused) {
    const since = Math.max(ctx.admin.setting(SWEPT) ?? 0, now - KEEP);
    const contacts = ctx.accountWatch
      .sharedContacts(now - KEEP)
      .filter((contact) => contact.at >= since);
    for (const [key, found] of byPair(contacts)) {
      const members = key.split(' ');
      if (confirmedPair(ctx, members[0]!, members[1]!)) continue;
      reportCase(ctx, 'multiple', members, {
        contacts: found.map(({ sender, kind, at }) => ({ sender, kind, at })),
      });
    }
    ctx.admin.putSettings([[SWEPT, now + 1]]);
  }
  ctx.accountWatch.purge(now - KEEP);
}

/** The keys of the proxy warning in the table `settings`: its code and when it was last seen. */
export const WARNING = 'proxyWarning';
export const WARNING_AT = 'proxyWarningAt';

/** The kinds of the proxy warning. */
export type WarningCode = 1 | 2 | 3;

/** What the admin reads for each kind of warning ([V]). */
export const WARNINGS: Readonly<Record<WarningCode, string>> = {
  1: 'Fast alle Anfragen eines Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  2: 'Fast alle Anfragen eines Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  3: 'Anfragen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
};

/** A warning stands this long after it was last seen ([V]). */
export const WARNING_HOLD = DAY;

/** The proxy warning that stands, or null; while one stands the watch pauses. */
export function proxyWarning(
  ctx: Ctx,
): { code: WarningCode; text: string; at: number } | null {
  const code = ctx.admin.setting(WARNING) as WarningCode | undefined;
  const at = ctx.admin.setting(WARNING_AT) ?? 0;
  if (!code || !WARNINGS[code] || at < ctx.now() - WARNING_HOLD) return null;
  return { code, text: WARNINGS[code], at };
}

/**
 * Raises or keeps the proxy warning <code>. A new one (or another kind)
 * goes into the error log and deletes the marks of the day, which were taken
 * behind that proxy; a standing one is stamped again at most once a minute.
 * True when it is new.
 */
export function raiseWarning(
  ctx: Ctx,
  code: WarningCode,
  note: (text: string) => void,
): boolean {
  const now = ctx.now();
  const standing = proxyWarning(ctx);
  if (standing?.code === code) {
    if (now - standing.at >= MINUTE) ctx.admin.putSettings([[WARNING_AT, now]]);
    return false;
  }
  ctx.admin.putSettings([
    [WARNING, code],
    [WARNING_AT, now],
  ]);
  ctx.accountWatch.forget(dayOf(now));
  note(WARNINGS[code]);
  return true;
}
