// The shared connections and the admin's side of the account watch (#540,
// owner, 2026-11-30): a player names another with whom he shares a
// connection, the other agrees, the admin confirms; a confirmed pair is no
// case of multiple accounts (sharing still counts). A refused request
// locks a new one of its asker for 24 hours; at most 5 open requests ([V]).
// The admin sees the
// cases, the pairs and the proxy warning, confirms a pair and closes a case.
// Every action is audited with its entry (actions.ts).
import {
  type ConnectionAction,
  type ConnectionError,
  connectionError,
  MAX_OPEN_ASKS,
  REFUSAL_LOCK,
} from '../../core/shared-connections.ts';
import type {
  AccountWatchView,
  SharedConnectionView,
  StateShape,
  WatchedAccount,
} from '../../core/state/shared-connections.ts';
import type { SharedConnection } from '../db/repos/account-watch.ts';
import type { User } from '../db/repos/players.ts';
import { readRows } from '../db/typed-rows.ts';
import { proxyWarning } from './account-watch.ts';
import type { Handler } from './actions.ts';
import { requireAdmin } from './admin.ts';
import { type Ctx, fail, int, str } from './context.ts';
import type { ServerFeature, StatePart } from './feature.ts';

/** The German message of each refusal ([V]). */
export const CONNECTION_ERROR: Readonly<Record<ConnectionError, string>> = {
  unknown: 'Spieler nicht gefunden.',
  self: 'Das bist du selbst.',
  exists: 'Mit diesem Spieler ist bereits ein gemeinsamer Anschluss gemeldet.',
  none: 'Diesen gemeinsamen Anschluss gibt es nicht.',
  notAsked: 'Diese Anfrage gibt es nicht.',
  notAgreed: 'Beide Spieler müssen den gemeinsamen Anschluss erst bestätigen.',
  confirmed: 'Dieser gemeinsame Anschluss ist bereits bestätigt.',
  refused:
    'Dieser Spieler hat deine Anfrage abgelehnt. Eine neue Anfrage ist erst nach 24 Stunden möglich.',
  tooMany: `Du hast schon ${MAX_OPEN_ASKS} offene Anfragen. Warte, bis sie beantwortet sind.`,
};

/** The link of a stored connection as the check sees it, at <now>. */
const linkOf = (row: SharedConnection | undefined, now: number) =>
  row
    ? {
        asker: row.asker,
        agreed: row.agreed !== null,
        confirmed: row.confirmed !== null,
        refused: row.refused !== null,
        locked: row.refused !== null && now - row.refused < REFUSAL_LOCK,
      }
    : null;

/** Refuses <action> of <me> with <other> unless the check lets it through. */
function check(
  ctx: Ctx,
  action: ConnectionAction,
  me: string,
  other: User | undefined,
): User {
  if (!other) return fail(CONNECTION_ERROR.unknown);
  const link = linkOf(ctx.accountWatch.connection(me, other.id), ctx.now());
  const open = ctx.accountWatch.openAsks(me);
  const error = connectionError(action, me, other.id, link, open);
  return error ? fail(CONNECTION_ERROR[error]) : other;
}

const byId = (ctx: Ctx, uid: unknown): User | undefined =>
  ctx.players.get(str(uid, 40)) ?? undefined;

/** „Melden“: names the player <d.name> as sharing the connection. */
const askSharedConnection: Handler<'askSharedConnection'> = (ctx, u, d) => {
  const named = ctx.players.byName(str(d.name, 20));
  const other = check(ctx, 'ask', u.id, named ?? undefined);
  // A refusal whose lock is over gives way to the new request.
  ctx.accountWatch.end(u.id, other.id);
  ctx.accountWatch.ask(u.id, other.id, ctx.now());
  return `Gemeinsamer Anschluss mit ${other.name} gemeldet. ${other.name} muss ihn noch bestätigen.`;
};

/** Agrees to (`d.accept` true) or refuses the shared connection <d.uid> named. */
const answerSharedConnection: Handler<'answerSharedConnection'> = (
  ctx,
  u,
  d,
) => {
  const other = check(ctx, 'answer', u.id, byId(ctx, d.uid));
  if (d.accept !== true) {
    // The row stays as the lock on a new request for 24 hours.
    ctx.accountWatch.refuse(u.id, other.id, ctx.now());
    return 'Gemeinsamen Anschluss abgelehnt.';
  }
  ctx.accountWatch.stamp(u.id, other.id, 'agreed', ctx.now());
  return 'Gemeinsamen Anschluss bestätigt. Die Spielleitung prüft ihn noch.';
};

/** Ends the shared connection with <d.uid>; either player may. */
const endSharedConnection: Handler<'endSharedConnection'> = (ctx, u, d) => {
  const other = check(ctx, 'end', u.id, byId(ctx, d.uid));
  ctx.accountWatch.end(u.id, other.id);
  return 'Gemeinsamer Anschluss beendet.';
};

/** The admin confirms the shared connection of <d.one> and <d.other>. */
const confirmSharedConnection: Handler<'confirmSharedConnection'> = (
  ctx,
  u,
  d,
  event,
) => {
  requireAdmin(u);
  const one = byId(ctx, d.one) ?? fail(CONNECTION_ERROR.unknown);
  const other = check(ctx, 'confirm', one.id, byId(ctx, d.other));
  ctx.accountWatch.stamp(one.id, other.id, 'confirmed', ctx.now());
  if (event) event.detail = { pair: [one.id, other.id].sort() };
  return `Gemeinsamer Anschluss von ${one.name} und ${other.name} bestätigt.`;
};

/** The admin closes a case of the account watch: decided. */
const closeAccountCase: Handler<'closeAccountCase'> = (ctx, u, d, event) => {
  requireAdmin(u);
  const id = int(d.id, 0, Number.MAX_SAFE_INTEGER);
  if (!ctx.accountWatch.close(id, ctx.now()))
    fail('Diesen offenen Fall gibt es nicht.');
  if (event) event.detail = { case: id };
  return 'Fall erledigt.';
};

/** The own shared connections, the other player by id. */
export function connectionsOf(ctx: Ctx, uid: string): SharedConnectionView[] {
  return ctx.accountWatch.connectionsOf(uid).map((row) => ({
    uid: row.low === uid ? row.high : row.low,
    asker: row.asker === uid,
    agreed: row.agreed !== null,
    confirmed: row.confirmed !== null,
  }));
}

/** An account by id and name; one that is gone is „(gelöscht)“. */
const accountOf =
  (ctx: Ctx) =>
  (id: string): WatchedAccount => ({
    id,
    name: ctx.players.get(id)?.name ?? '(gelöscht)',
  });

/** What the admin sees of the account watch. */
export function watchView(ctx: Ctx): AccountWatchView {
  const account = accountOf(ctx);
  const warning = proxyWarning(ctx);
  return {
    cases: ctx.accountWatch.cases().map((found) => ({
      id: found.id,
      kind: found.kind,
      members: found.members.map(account),
      first: found.first,
      last: found.last,
      times: found.times,
      contacts: readRows(
        Array.isArray(found.detail.contacts) ? found.detail.contacts : [],
        { sender: 'string', kind: 'string', at: 'number' },
      ).map((contact) => ({
        ...contact,
        sender: account(contact.sender).name,
      })),
      closed: found.closed,
    })),
    connections: ctx.accountWatch.agreedConnections().map((row) => ({
      one: account(row.low),
      other: account(row.high),
      agreed: row.agreed,
      confirmed: row.confirmed,
    })),
    warning: warning && { text: warning.text, at: warning.at },
  };
}

export const serverFeature = {
  state: {
    order: 260,
    keys: ['sharedConnections', 'accountWatch'],
    build: (ctx, u) => ({
      sharedConnections: connectionsOf(ctx, u.id),
      accountWatch: u.admin ? watchView(ctx) : null,
    }),
  } satisfies StatePart<StateShape>,
  actions: {
    askSharedConnection,
    answerSharedConnection,
    endSharedConnection,
  },
  adminActions: { confirmSharedConnection, closeAccountCase },
} satisfies ServerFeature;
