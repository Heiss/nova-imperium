// The shared connections (#540, owner, 2026-11-30): a player names in
// „Optionen“ another player with whom he shares a connection; the other
// agrees, the admin confirms, and a confirmed pair is no case of multiple
// accounts. A refused request locks a new one of the same asker for
// REFUSAL_LOCK, and a player has at most MAX_OPEN_ASKS open requests ([V]).
// The checks of the actions (patterns, section 7): an error code, worded by
// the server.

/** What the player does with a shared connection. */
export type ConnectionAction = 'ask' | 'answer' | 'end' | 'confirm';

/** Why an action is refused. */
export type ConnectionError =
  | 'unknown'
  | 'self'
  | 'exists'
  | 'none'
  | 'notAsked'
  | 'notAgreed'
  | 'confirmed'
  | 'refused'
  | 'tooMany';

/** How long a refused request locks a new one of its asker ([V]). */
export const REFUSAL_LOCK = 86_400_000;

/** The open requests a player may have ([V]). */
export const MAX_OPEN_ASKS = 5;

/** The shared connection of two players as the check sees it. */
export interface ConnectionLink {
  asker: string;
  agreed: boolean;
  confirmed: boolean;
  /** The other refused it: no connection, at most a lock. */
  refused: boolean;
  /** Refused less than REFUSAL_LOCK ago. */
  locked: boolean;
}

/** The check of each action on the pair's link (a refused one is none). */
const CHECKS: Readonly<
  Record<
    ConnectionAction,
    (me: string, link: ConnectionLink | null) => ConnectionError | null
  >
> = {
  ask: (me, link) => {
    if (!link?.refused) return link ? 'exists' : null;
    return link.asker === me && link.locked ? 'refused' : null;
  },
  answer: (me, link) => {
    if (!link || link.refused) return 'none';
    return link.asker === me || link.agreed ? 'notAsked' : null;
  },
  end: (_me, link) => (link && !link.refused ? null : 'none'),
  confirm: (_me, link) => {
    if (!link || link.refused) return 'none';
    if (!link.agreed) return 'notAgreed';
    return link.confirmed ? 'confirmed' : null;
  },
};

/**
 * The refusal of <action> of <me> with <other> (null: no such player), the
 * pair's link as it stands (null: none) and the open requests of <me>, or
 * null when it may go ahead. `confirm` is the admin's: <me> is one of the
 * pair.
 */
export function connectionError(
  action: ConnectionAction,
  me: string,
  other: string | null,
  link: ConnectionLink | null,
  openAsks = 0,
): ConnectionError | null {
  if (other === null) return 'unknown';
  if (other === me) return 'self';
  const error = CHECKS[action](me, link);
  if (error || action !== 'ask') return error;
  return openAsks >= MAX_OPEN_ASKS ? 'tooMany' : null;
}
