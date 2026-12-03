// The keys of the account watch in the state (#540): the own shared
// connections for every player, the cases for the admin.

/** A shared connection of the player, the other one by id. */
export interface SharedConnectionView {
  userId: string;
  /** The player asked for it. */
  asker: boolean;
  agreed: boolean;
  confirmed: boolean;
}

/** An account as the admin sees it. */
export interface WatchedAccount {
  id: string;
  /** The name, „(gelöscht)“ for an account that is gone. */
  name: string;
}

/** A case of the account watch for the admin. */
interface AccountCaseView {
  id: number;
  kind: 'sharing' | 'multiple';
  members: WatchedAccount[];
  first: number;
  last: number;
  times: number;
  /** The contacts of a case of multiple accounts, the sender by name. */
  contacts: { sender: string; kind: string; moment: number }[];
  closed: number | null;
}

/** What the admin sees of the account watch. */
export interface AccountWatchView {
  cases: AccountCaseView[];
  /** The shared connections both players agreed to, confirmed or waiting for the admin. */
  connections: {
    first: WatchedAccount;
    other: WatchedAccount;
    agreed: number;
    confirmed: number | null;
  }[];
  /** The proxy warning that stands; it only warns, the watch goes on (owner, #540). */
  warning: { text: string; moment: number } | null;
}

export type StateShape = {
  /** The own shared connections (#540). */
  sharedConnections: SharedConnectionView[];
  /** Only for the admin: the account watch (#540). */
  accountWatch: AccountWatchView | null;
};
