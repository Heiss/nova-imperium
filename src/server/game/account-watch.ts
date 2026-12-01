// The watch of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01). Two server-wide switches of the tab
// „Automatisierung“: „Erkennung“ keeps the marks of the actions and reports
// a case to the admin, „Automatisch sperren“ also suspends the accounts of a
// new case until the admin decides. Off by default ([V]); while „Erkennung“
// is off nothing is computed or kept.
//   Sharing: two sessions of one account act in the same minute from two
//   addresses, and the devices do not match the account: one of them is not
//   known (not used before the day of the minute), or both are the same
//   known device with two different browser versions. No case for an account
//   that has marks on fewer than LEARN_DAYS days before that day ([V], the
//   learning period: the first days after the switch knows no device).
//   Multiple accounts: a fleet of one account reached the planet of another
//   (a transport, an attack, a missile attack) and both accounts acted from
//   one address, both within the last 30 days in any order; a pair that
//   shares a connection with the admin's confirmation is no case. Only a
//   transport suspends automatically ([V]): an attack or a missile attack
//   opens a case for the admin and never suspends, its defender least of all.
// The proxy check (http/account-watch.ts) only warns; it never pauses the
// watch or deletes a mark by itself ([V], the admin decides). Every new case
// and every suspension is in the audit log.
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

/** Days with marks an account needs before it can be a case of sharing ([V]). */
export const LEARN_DAYS = 7;

/** The missions that count as a contact between two accounts ([V]). */
export const CONTACTS: ReadonlySet<string> = new Set([
  'transport',
  'attack',
  'missile',
]);

/** The contacts that may suspend automatically: a gift to the other ([V]). */
export const SUSPENDING: ReadonlySet<string> = new Set(['transport']);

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
 * When a report suspends with „Automatisch sperren“: only a new case, every
 * report (each brings new evidence), or never.
 */
export type SuspendWhen = 'new' | 'always' | 'never';

/**
 * Opens or counts a case; a new one goes into the audit log. With
 * „Automatisch sperren“ its accounts are suspended until the admin decides,
 * as <when> says.
 */
export function reportCase(
  ctx: Ctx,
  kind: CaseKind,
  members: readonly string[],
  detail: object,
  when: SuspendWhen = 'new',
): void {
  const fresh = ctx.accountWatch.report(kind, members, ctx.now(), detail);
  if (fresh)
    record(ctx, {
      category: 'system',
      action: 'accountCase',
      target: members[0] ?? null,
      detail: { kind, members },
    });
  const suspends = when === 'always' || (when === 'new' && fresh);
  if (suspends && watchSwitches(ctx).suspend) suspendAll(ctx, kind, members);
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
 * Keeps the marks of an action and reports sharing; the caller computes
 * nothing while the detection is off (http/account-watch.ts).
 */
export function noteAction(ctx: Ctx, player: User, mark: Mark): void {
  const minute = minuteOf(ctx.now());
  ctx.accountWatch.mark(player.id, minute, mark);
  const day = dayOf(minute);
  // The learning period: no case before the devices could be learned.
  if (ctx.accountWatch.daysBefore(player.id, day) < LEARN_DAYS) return;
  const marks = ctx.accountWatch.marksAt(player.id, minute);
  if (
    isSharing(marks, (device) => ctx.accountWatch.knows(player.id, device, day))
  )
    reportCase(ctx, 'sharing', [player.id], { minute });
}

/** Keeps a fleet of one account that reached the planet of another, at the time it happened. */
export function noteContact(
  ctx: Ctx,
  sender: string,
  receiver: string,
  mission: string,
): void {
  if (sender === receiver || !CONTACTS.has(mission)) return;
  if (!watchSwitches(ctx).detect) return;
  ctx.accountWatch.contact({ sender, receiver, kind: mission, at: ctx.now() });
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
const confirmedPair = (ctx: Ctx, one: string, other: string): boolean => {
  const link = ctx.accountWatch.connection(one, other);
  return link?.confirmed != null && link.refused === null;
};

/**
 * The sweep: reports the multiple accounts of the contacts no case holds
 * yet, whose two accounts used one address, both within 30 days in any
 * order (nothing while the detection is off); then deletes what is older
 * than 30 days.
 */
export function sweepWatch(ctx: Ctx): void {
  const now = ctx.now();
  if (watchSwitches(ctx).detect) {
    const contacts = ctx.accountWatch.sharedContacts(now - KEEP);
    for (const [key, found] of byPair(contacts)) {
      const members = key.split(' ');
      if (confirmedPair(ctx, members[0]!, members[1]!)) continue;
      reportCase(
        ctx,
        'multiple',
        members,
        {
          contacts: found.map(({ sender, kind, at }) => ({ sender, kind, at })),
        },
        found.some((contact) => SUSPENDING.has(contact.kind))
          ? 'always'
          : 'never',
      );
    }
    ctx.accountWatch.reported(
      contacts.map((contact) => contact.id!),
      now,
    );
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
  1: 'Fast alle Aktionen eines Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  2: 'Fast alle Aktionen eines Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  3: 'Aktionen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
};

/** A warning stands this long after it was last seen ([V]). */
export const WARNING_HOLD = DAY;

/** The proxy warning that stands, or null. */
export function proxyWarning(
  ctx: Ctx,
): { code: WarningCode; text: string; at: number } | null {
  const code = ctx.admin.setting(WARNING) as WarningCode | undefined;
  const at = ctx.admin.setting(WARNING_AT) ?? 0;
  if (!code || !WARNINGS[code] || at < ctx.now() - WARNING_HOLD) return null;
  return { code, text: WARNINGS[code], at };
}

/**
 * Raises or keeps the proxy warning <code>: a new one (or another kind)
 * goes into the error log; a standing one is stamped again at most once a
 * minute. It warns only: the watch goes on. True when it is new.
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
  note(WARNINGS[code]);
  return true;
}
