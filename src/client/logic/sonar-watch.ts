// The scan of the Auspex-Sondenschiff in the fleet view (#747, owner,
// 2026-12-04): a ship of the player that stands has „Scan“ at its row, and
// the answer (`data.watch`) shows in a panel above the movements: what the
// ship has left and per flight its ships, origin, target and arrival, by
// arrival. Free of charge while probes are aboard (src/server/game/sonar.ts).
import type { ScannedFlight } from '../../core/phalanx.ts';
import { SONAR_PANEL, SONAR_STARMAP } from '../../core/sonar-texts.ts';
import type { Coords } from '../../core/types.ts';
import type { GameState } from './types.ts';
import { fmt } from './format.ts';
import { type Countdown, countdown } from './overview.ts';
import { placeText, shipsText } from './phalanx.ts';

/** The answer of a scan of the ship: where it stands, the range and what it has left. */
export interface Watch {
  fleet: string;
  place: string;
  range: number;
  probes: number;
  tank: number;
  flights: ScannedFlight[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isFlight = (value: unknown): value is ScannedFlight =>
  isRecord(value) &&
  isRecord(value.ships) &&
  typeof value.from === 'string' &&
  typeof value.to === 'string' &&
  typeof value.arr === 'number';

/** The watch in the data of an action's answer, or null when there is none. */
export function watchOf(data: unknown): Watch | null {
  const answer = isRecord(data) ? data.watch : null;
  if (!isRecord(answer)) return null;
  const { fleet, place, range, probes, tank, flights } = answer;
  if (typeof fleet !== 'string' || typeof place !== 'string') return null;
  if (
    typeof range !== 'number' ||
    typeof probes !== 'number' ||
    typeof tank !== 'number'
  )
    return null;
  if (!Array.isArray(flights) || !flights.every(isFlight)) return null;
  return { fleet, place, range, probes, tank, flights };
}

/** One flight of the scan. */
interface WatchLine {
  ships: string;
  from: string;
  to: string;
  due: Countdown;
}

/** The panel of the last scan of a ship. */
export interface WatchPanel {
  title: string;
  /** What the ship has left: probes and Promethium. */
  left: string;
  flights: WatchLine[];
}

/** The panel of the scan the player asked for. */
export const watchPanel = (watch: Watch, moment: number): WatchPanel => ({
  title: SONAR_PANEL.title(placeText(watch.place), watch.range),
  left: SONAR_PANEL.left(fmt(watch.probes), fmt(watch.tank)),
  flights: watch.flights.map((flight) => ({
    ships: shipsText(flight.ships),
    from: placeText(flight.from),
    to: flight.holds
      ? SONAR_PANEL.holds(placeText(flight.to))
      : placeText(flight.to),
    due: countdown(flight.arr, moment),
  })),
});

/**
 * The note of a free position (#782): the ship that stands there, with its
 * owner, after what the position said so far („–“ says nothing).
 */
export function shipNote(
  state: Pick<GameState, 'sonarShips' | 'players'>,
  spot: Coords,
  base: string,
): string {
  const ship = (state.sonarShips ?? []).find(
    (entry) => entry.g === spot.g && entry.s === spot.s && entry.p === spot.p,
  );
  if (!ship) return base;
  const note = SONAR_STARMAP.note(state.players[ship.owner]?.name ?? '?');
  return base === '–' ? note : `${base} · ${note}`;
}
