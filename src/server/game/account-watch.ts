// The watch of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01). One server-wide switch of the tab
// „Automatisierung“: „Erkennung“ keeps the marks of the actions and reports
// a case to the admin. Off by default ([V]); while it is off nothing is
// computed or kept. Nothing is ever suspended automatically (owner,
// 2026-12-01): a case is a note for the admin, who decides.
//   Sharing: two sessions of one account act in the same minute from two
//   addresses, and one of the devices is not known: not seen on an earlier
//   UTC day within the last KNOWN_DAYS days (owner, 2026-12-01). Two
//   versions of one device are no sign of their own (owner, 2026-12-01). No
//   case for an account that has marks on fewer than LEARN_DAYS days before
//   that day ([V], the learning period: the first days after the switch
//   know no device).
//   Multiple accounts: a fleet of one account reached the planet of another
//   (a transport, an attack, a missile attack, a deployment or a hold;
//   owner, 2026-12-01) and both accounts acted from one address, both
//   within the last 30 days in any order; a pair that shares a connection
//   with the admin's confirmation is no case.
// The proxy check (http/account-watch.ts) only warns; it never pauses the
// watch or deletes a mark by itself (owner, 2026-12-01). Every new case is
// in the audit log.
import { ACCOUNT_DETECT } from '../../core/bot-brake.ts';
import { DAY, record } from '../audit.ts';
import {
  type CaseKind,
  type Contact,
  GONE,
  type Mark,
} from '../db/repos/account-watch.ts';
import type { User } from '../db/repos/players.ts';
import { parsePlain, readRows } from '../db/typed-rows.ts';
import type { Ctx } from './context.ts';

export const MINUTE = 60_000;

/** How long the marks and contacts are kept, and closed cases after closing. */
export const KEEP = 30 * DAY;

/** The key of the switch in the table `settings` (core/bot-brake.ts). */
export const DETECT = ACCOUNT_DETECT;

/** Days with marks an account needs before it can be a case of sharing ([V]). */
export const LEARN_DAYS = 7;

/** A device is known when it was seen on an earlier UTC day within these days (owner, 2026-12-01). */
export const KNOWN_DAYS = 7;

/** The missions that count as a contact between two accounts (owner, 2026-12-01). */
export const CONTACTS: ReadonlySet<string> = new Set([
  'transport',
  'attack',
  'missile',
  'deploy',
  'hold',
]);

/** The switch as saved; a missing one is off. */
export function watchSwitches(ctx: Ctx): { detect: boolean } {
  return { detect: ctx.admin.setting(DETECT) === 1 };
}

/** The minute of a time. */
export const minuteOf = (time: number): number => time - (time % MINUTE);

/** The start of the UTC day of a time. */
export const dayOf = (time: number): number => time - (time % DAY);

/**
 * Whether the marks of one account in one minute are sharing: two sessions
 * from two addresses, one of whose devices the account does not know.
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
        (!known(one.device) || !known(other.device)),
    ),
  );
}

/** Opens or counts a case for the admin; a new one goes into the audit log. */
export function reportCase(
  ctx: Ctx,
  kind: CaseKind,
  members: readonly string[],
  detail: object,
): void {
  const fresh = ctx.accountWatch.report(kind, members, ctx.now(), detail);
  if (fresh)
    record(ctx, {
      category: 'system',
      action: 'accountCase',
      target: members[0] ?? null,
      detail: { kind, members },
    });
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
    isSharing(marks, (device) =>
      ctx.accountWatch.knows(player.id, device, day - KNOWN_DAYS * DAY, day),
    )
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

/** Two accounts, sorted, and the contacts between them. */
export interface Pair<C extends Contact = Contact> {
  members: [string, string];
  contacts: C[];
}

/** The contacts by pair of accounts, the pair sorted, in the order of the first contact. */
export function byPair<C extends Contact>(contacts: readonly C[]): Pair<C>[] {
  const pairs = new Map<string, Pair<C>>();
  for (const contact of contacts) {
    const members: [string, string] =
      contact.sender < contact.receiver
        ? [contact.sender, contact.receiver]
        : [contact.receiver, contact.sender];
    const key = members.join(' ');
    const pair = pairs.get(key) ?? { members, contacts: [] };
    pair.contacts.push(contact);
    pairs.set(key, pair);
  }
  return [...pairs.values()];
}

/** Whether the admin confirmed that the two share a connection. */
const confirmedPair = (ctx: Ctx, one: string, other: string): boolean =>
  ctx.accountWatch.connection(one, other)?.confirmed != null;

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
    for (const { members, contacts: found } of byPair(contacts)) {
      if (confirmedPair(ctx, ...members)) continue;
      reportCase(ctx, 'multiple', members, {
        contacts: found.map(({ sender, kind, at }) => ({ sender, kind, at })),
      });
    }
    ctx.accountWatch.reported(
      contacts.map((contact) => contact.id),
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

/** What the admin reads for each kind of warning ([V]; „eines halben Tages“ since the span of 12 hours). */
export const WARNINGS: Readonly<Record<WarningCode, string>> = {
  1: 'Fast alle Aktionen eines halben Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  2: 'Fast alle Aktionen eines halben Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  3: 'Aktionen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
};

/** Whether a stored setting is the code of a warning. */
const isWarningCode = (value: number | undefined): value is WarningCode =>
  value === 1 || value === 2 || value === 3;

/** A warning stands this long after it was last seen ([V]). */
export const WARNING_HOLD = DAY;

/** The proxy warning that stands, or null. */
export function proxyWarning(
  ctx: Ctx,
): { code: WarningCode; text: string; at: number } | null {
  const code = ctx.admin.setting(WARNING);
  const at = ctx.admin.setting(WARNING_AT) ?? 0;
  if (!isWarningCode(code) || at < ctx.now() - WARNING_HOLD) return null;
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

/**
 * An account is deleted (owner, 2026-12-02, #540): its id leaves the open
 * cases and the audit lines of the cases, marked „(gelöscht)“; a case with
 * fewer than two living accounts is closed. Call it before the account's
 * audit lines are deleted: those of the cases are kept for the others.
 */
export function forgetAccount(ctx: Ctx, id: string): void {
  ctx.accountWatch.forget(id, ctx.now());
  const rows = readRows(
    ctx.db
      .prepare(
        "SELECT id, target, detail FROM audit_events WHERE action = 'accountCase' AND (target = ? OR detail LIKE ?)",
      )
      .all(id, `%${id}%`),
    { id: 'number', target: 'string?', detail: 'string' },
  );
  const update = ctx.db.prepare(
    'UPDATE audit_events SET target = ?, detail = ? WHERE id = ?',
  );
  for (const row of rows) {
    const detail = parsePlain(row.detail);
    const members: unknown = detail.members;
    if (Array.isArray(members))
      detail.members = members.map((m: unknown) => (m === id ? GONE : m));
    update.run(
      row.target === id ? GONE : row.target,
      JSON.stringify(detail),
      row.id,
    );
  }
}
