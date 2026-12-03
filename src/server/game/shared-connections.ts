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
  connectionError,
  REFUSAL_LOCK,
} from '../../core/shared-connections.ts';
import type {
  AccountWatchView,
  SharedConnectionView,
  StateShape,
  WatchedAccount,
} from '../../core/state/shared-connections.ts';
import {
  CASE_CLOSED,
  CONNECTION_AGREED,
  CONNECTION_ENDED,
  CONNECTION_ERROR,
  CONNECTION_REFUSED,
  connectionAsked,
  connectionConfirmed,
  GONE,
  NO_OPEN_CASE,
} from '../../core/account-watch-texts.ts';
import type { SharedConnection } from '../db/repos/account-watch.ts';
import type { User } from '../db/repos/players.ts';
import { readRows } from '../db/typed-rows.ts';
import { proxyWarning } from './account-watch.ts';
import type { Handler } from './actions.ts';
import { requireAdmin } from './admin.ts';
import { type Ctx, fail, int, str } from './context.ts';
import { playerNamed } from './player-named.ts';
import type { ServerFeature, StatePart } from './feature.ts';

/** The link of a stored connection as the check sees it, at <now>. */
const linkOf = (record: SharedConnection | undefined, current: number) =>
  record
    ? {
        asker: record.asker,
        agreed: record.agreed !== null,
        confirmed: record.confirmed !== null,
        refused: record.refused !== null,
        locked:
          record.refused !== null && current - record.refused < REFUSAL_LOCK,
      }
    : null;

/** Refuses <action> of <me> with <other> unless the check lets it through. */
function check(
  context: Ctx,
  action: ConnectionAction,
  viewer: string,
  other: User | undefined,
): User {
  if (!other) return fail(CONNECTION_ERROR.unknown);
  const link = linkOf(
    context.accountWatch.connection(viewer, other.id),
    context.now(),
  );
  const open = context.accountWatch.openAsks(viewer);
  const error = connectionError(action, viewer, other.id, link, open);
  return error ? fail(CONNECTION_ERROR[error]) : other;
}

/** The longest ID of an account and the smallest ID of a case, as the actions of the rounds take them. */
const MAX_USER_ID = 40;
const FIRST_CASE_ID = 0;

const byId = (context: Ctx, userId: unknown): User | undefined =>
  context.players.get(str(userId, MAX_USER_ID)) ?? undefined;

/** „Melden“: names the player <d.name> as sharing the connection. */
const askSharedConnection: Handler<'askSharedConnection'> = (
  context,
  user,
  data,
) => {
  const named = playerNamed(context, data.name);
  const other = check(context, 'ask', user.id, named ?? undefined);
  // A refusal whose lock is over gives way to the new request.
  context.accountWatch.finish(user.id, other.id);
  context.accountWatch.request(user.id, other.id, context.now());
  return connectionAsked(other.name);
};

/** Agrees to (`d.accept` true) or refuses the shared connection <d.userId> named. */
const answerSharedConnection: Handler<'answerSharedConnection'> = (
  context,
  user,
  data,
) => {
  const other = check(context, 'answer', user.id, byId(context, data.userId));
  if (data.accept !== true) {
    // The row stays as the lock on a new request for 24 hours.
    context.accountWatch.refuse(user.id, other.id, context.now());
    return CONNECTION_REFUSED;
  }
  context.accountWatch.stamp(user.id, other.id, 'agreed', context.now());
  return CONNECTION_AGREED;
};

/** Ends the shared connection with <d.userId>; either player may. */
const endSharedConnection: Handler<'endSharedConnection'> = (
  context,
  user,
  data,
) => {
  const other = check(context, 'end', user.id, byId(context, data.userId));
  context.accountWatch.finish(user.id, other.id);
  return CONNECTION_ENDED;
};

/** The admin confirms the shared connection of <d.first> and <d.other>. */
const confirmSharedConnection: Handler<'confirmSharedConnection'> = (
  context,
  user,
  data,
  event,
) => {
  requireAdmin(user);
  const leading = byId(context, data.first) ?? fail(CONNECTION_ERROR.unknown);
  const other = check(
    context,
    'confirm',
    leading.id,
    byId(context, data.other),
  );
  context.accountWatch.stamp(leading.id, other.id, 'confirmed', context.now());
  if (event) event.detail = { pair: [leading.id, other.id].sort() };
  return connectionConfirmed(leading.name, other.name);
};

/** The admin closes a case of the account watch: decided. */
const closeAccountCase: Handler<'closeAccountCase'> = (
  context,
  user,
  data,
  event,
) => {
  requireAdmin(user);
  const id = int(data.id, FIRST_CASE_ID, Number.MAX_SAFE_INTEGER);
  if (!context.accountWatch.close(id, context.now())) fail(NO_OPEN_CASE);
  if (event) event.detail = { case: id };
  return CASE_CLOSED;
};

/** The own shared connections, the other player by id. */
export function connectionsOf(
  context: Ctx,
  userId: string,
): SharedConnectionView[] {
  return context.accountWatch.connectionsOf(userId).map((record) => ({
    userId: record.lower === userId ? record.high : record.lower,
    asker: record.asker === userId,
    agreed: record.agreed !== null,
    confirmed: record.confirmed !== null,
  }));
}

/** An account by id and name; one that is gone is „(gelöscht)“. */
const accountOf =
  (context: Ctx) =>
  (id: string): WatchedAccount => ({
    id,
    name: context.players.get(id)?.name ?? GONE,
  });

/** What the admin sees of the account watch. */
export function watchView(context: Ctx): AccountWatchView {
  const account = accountOf(context);
  const warning = proxyWarning(context);
  return {
    cases: context.accountWatch.cases().map((found) => ({
      id: found.id,
      kind: found.kind,
      members: found.members.map(account),
      first: found.first,
      last: found.last,
      times: found.times,
      contacts: readRows(
        Array.isArray(found.detail.contacts) ? found.detail.contacts : [],
        { sender: 'string', kind: 'string', moment: 'number' },
      ).map((contact) => ({
        ...contact,
        sender: account(contact.sender).name,
      })),
      closed: found.closed,
    })),
    connections: context.accountWatch.agreedConnections().map((record) => ({
      first: account(record.lower),
      other: account(record.high),
      agreed: record.agreed,
      confirmed: record.confirmed,
    })),
    warning: warning && { text: warning.text, moment: warning.moment },
  };
}

export const serverFeature = {
  state: {
    order: 260,
    keys: ['sharedConnections', 'accountWatch'],
    build: (context, user) => ({
      sharedConnections: connectionsOf(context, user.id),
      accountWatch: user.admin ? watchView(context) : null,
    }),
  } satisfies StatePart<StateShape>,
  actions: {
    askSharedConnection,
    answerSharedConnection,
    endSharedConnection,
  },
  adminActions: { confirmSharedConnection, closeAccountCase },
} satisfies ServerFeature;
