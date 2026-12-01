// „Optionen“, the data of the box „Gemeinsamer Internetanschluss“ (#540): the
// own shared connections with the other player's name and where each stands.
import type { SharedConnectionView } from '../../../core/state/shared-connections.ts';
import type { OptionsState } from './state.ts';

/** One shared connection as the box shows it. */
export interface ConnectionRow {
  uid: string;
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
  if (link.confirmed) return 'bestätigt';
  if (link.agreed) return 'wartet auf die Spielleitung';
  return link.asker
    ? 'wartet auf die Bestätigung des anderen Spielers'
    : 'bittet um deine Bestätigung';
}

/** The rows at the view state, by name. */
export const sharedConnectionPart = ({
  s,
}: OptionsState): SharedConnectionPart => ({
  connections: (s.sharedConnections ?? [])
    .map((link) => ({
      uid: link.uid,
      name: s.players[link.uid]?.name ?? '',
      status: statusOf(link),
      asked: !link.asker && !link.agreed,
    }))
    .sort((one, other) => one.name.localeCompare(other.name, 'de')),
});
