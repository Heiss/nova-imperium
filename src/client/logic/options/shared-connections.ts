// „Optionen“, the data of the box „Gemeinsamer Internetanschluss“ (#540): the
// own shared connections with the other player's name and where each stands.
import { CONNECTION_STATUS } from '../../../core/account-watch-texts.ts';
import type { SharedConnectionView } from '../../../core/state/shared-connections.ts';
import type { OptionsState } from './state.ts';

/** One shared connection as the box shows it. */
interface ConnectionRow {
  userId: string;
  name: string;
  /** Where it stands ([V]). */
  status: string;
  /** The player is asked: the buttons „Bestätigen“ and „Ablehnen“. */
  asked: boolean;
}

/** The part of the page the box shows. */
export interface SharedConnectionPart {
  connections: ConnectionRow[];
}

/** Where a shared connection stands, in the words of the box ([V]). */
export function statusOf(link: SharedConnectionView): string {
  if (link.confirmed) return CONNECTION_STATUS.confirmed;
  if (link.agreed) return CONNECTION_STATUS.agreed;
  return link.asker ? CONNECTION_STATUS.asked : CONNECTION_STATUS.askedOfYou;
}

/** The rows at the view state, by name. */
export const sharedConnectionPart = ({
  s: state,
}: OptionsState): SharedConnectionPart => ({
  connections: (state.sharedConnections ?? [])
    .map((link) => ({
      userId: link.userId,
      name: state.players[link.userId]?.name ?? '',
      status: statusOf(link),
      asked: !link.asker && !link.agreed,
    }))
    .sort((first, other) => first.name.localeCompare(other.name, 'de')),
});
