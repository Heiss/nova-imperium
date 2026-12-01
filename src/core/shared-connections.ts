// The shared connections (#540, owner, 2026-11-30): a player names in
// „Optionen“ another player with whom he shares a connection; the other
// agrees, the admin confirms, and a confirmed pair is no case of multiple
// accounts. The checks of the actions (patterns, section 7): an error code,
// worded by the server.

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
  | 'confirmed';

/** The shared connection of two players as the check sees it. */
export interface ConnectionLink {
  asker: string;
  agreed: boolean;
  confirmed: boolean;
}

/** The check of each action on the pair's link as it stands. */
const CHECKS: Readonly<
  Record<
    ConnectionAction,
    (me: string, link: ConnectionLink | null) => ConnectionError | null
  >
> = {
  ask: (_me, link) => (link ? 'exists' : null),
  answer: (me, link) => {
    if (!link) return 'none';
    return link.asker === me || link.agreed ? 'notAsked' : null;
  },
  end: (_me, link) => (link ? null : 'none'),
  confirm: (_me, link) => {
    if (!link) return 'none';
    if (!link.agreed) return 'notAgreed';
    return link.confirmed ? 'confirmed' : null;
  },
};

/**
 * The refusal of <action> of <me> with <other> (null: no such player), the
 * pair's link as it stands (null: none), or null when it may go ahead.
 * `confirm` is the admin's: <me> is one of the pair.
 */
export function connectionError(
  action: ConnectionAction,
  me: string,
  other: string | null,
  link: ConnectionLink | null,
): ConnectionError | null {
  if (other === null) return 'unknown';
  if (other === me) return 'self';
  return CHECKS[action](me, link);
}
