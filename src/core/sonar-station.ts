// The Sondenschiff that stands at its position (#747, okf/features/auspex-probe-ship.md;
// owner, 2026-12-04): what it has left at a time, the load it takes home, and
// the flights of its range. The rules of the run time are src/core/sonar.ts.
import { HOUR_MS } from './holding.ts';
import { missionRules } from './missions.ts';
import { type ScannedFlight, legOf } from './phalanx.ts';
import {
  SONAR_PROBES,
  SONAR_TANK,
  isSpent,
  probesLost,
  promethiumUsed,
  sonarRange,
} from './sonar.ts';
import type { Coords, Fleet } from './types.ts';

/** The hours of operation of a ship that stands since `arr`, whole hours, at `moment`. */
export const stationHours = (arrival: number, moment: number): number =>
  Math.max(0, Math.floor((moment - arrival) / HOUR_MS));

/**
 * The level a ship was placed with, from its run time: the ship keeps the
 * run time in `hold` (milliseconds, real time: the speed of the universe does
 * not shorten it [V]), and `runHours` is 25 + 25 · level.
 */
export const levelOfRun = (hold: number): number =>
  Math.round((hold / HOUR_MS - 25) / 25);

/** What a ship at its position has left: probes, Promethium, and whether it must fly home. */
export interface Station {
  probes: number;
  tank: number;
  spent: boolean;
}

/** The probes and the Promethium left after `hours` of operation at `level`. */
export const stationAt = (level: number, hours: number): Station => ({
  probes: SONAR_PROBES - probesLost(level, hours),
  tank: SONAR_TANK - promethiumUsed(level, hours),
  spent: isSpent(level, hours),
});

/** What a ship that stands at its position has left at `moment`. */
export const stationOf = (
  ship: Pick<Fleet, 'arr' | 'hold'>,
  moment: number,
): Station =>
  stationAt(levelOfRun(ship.hold ?? 0), stationHours(ship.arr, moment));

/**
 * The ships and the cargo of a Sondenschiff that leaves its position at
 * `moment`: the probes and the Promethium the operation has not used, nothing
 * else changes. No probe or Promethium of the load is ever a key with 0.
 */
export function afterStation(
  ship: Pick<Fleet, 'arr' | 'hold' | 'ships' | 'cargo'>,
  moment: number,
): Pick<Fleet, 'ships' | 'cargo'> {
  const { probes, tank } = stationOf(ship, moment);
  const ships = { ...ship.ships };
  if (probes > 0) ships.probe = probes;
  else delete ships.probe;
  return { ships, cargo: { ...ship.cargo, d: tank } };
}

/** Whether a flight at `target` is in the range of a ship at `origin`: the same galaxy, ±range systems. */
export const inSonarRange = (
  origin: Coords,
  target: Coords,
  level: number,
): boolean =>
  origin.g === target.g && Math.abs(origin.s - target.s) <= sonarRange(level);

/**
 * Every flight in the range of a ship that stands at `origin` with `level`, by
 * arrival (owner, 2026-12-04): the fleets of the other players that start or
 * end at a position of the range, ships, origin, target and arrival, no
 * cargo. The own fleets are known and a ship that stands at its position is
 * no flight, so neither is listed.
 */
export function sonarFlights(
  fleets: readonly Fleet[],
  origin: Coords,
  owner: string,
  level: number,
): ScannedFlight[] {
  return fleets
    .filter(
      (fleet) =>
        fleet.owner !== owner &&
        !(isStation(fleet) && fleet.state === 'hold') &&
        (inSonarRange(origin, fleet.fromC, level) ||
          inSonarRange(origin, fleet.toC, level)),
    )
    .map(legOf)
    .sort((first, second) => first.arr - second.arr);
}

/** Whether the fleet is a Sondenschiff: the mission that has a run time (#747). */
export const isStation = (fleet: Pick<Fleet, 'mission'>): boolean =>
  missionRules(fleet.mission)?.station !== undefined;

/** Whether the fleet is an own Auspex-Sondenschiff that stands and can scan (#747). */
export const canWatch = (
  fleet: Pick<Fleet, 'owner' | 'state' | 'mission'>,
  owner: string,
): boolean =>
  fleet.owner === owner && fleet.state === 'hold' && isStation(fleet);
