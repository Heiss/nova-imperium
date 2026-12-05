// The Auspex-Sondenschiff on the server (#747, okf/features/auspex-probe-ship.md;
// owner, 2026-12-04): which ship stands at a position, and the scan of the
// ship that stands: every flight of the other players in its range, free of
// charge while probes are aboard, and nothing told to the scanned players.
// The rules (run time, use of probes and Promethium, range) are
// src/core/sonar.ts; the mission is src/features/missions/sonar/.
import { sonarOpen, sonarRange, sonarSwitch } from '../../core/sonar.ts';
import {
  afterStation,
  isStation,
  levelOfRun,
  sonarFlights,
  stationOf,
} from '../../core/sonar-station.ts';
import {
  SONAR_ERROR,
  SONAR_OFF_REFUSAL,
  SONAR_SWITCHED_OFF,
} from '../../core/sonar-texts.ts';

import type { Fleet } from '../../core/types.ts';
import { type Handler } from './actions.ts';
import { type Ctx, addReport, coords, fail } from './context.ts';
import { turnBack } from './missions.ts';
import { roundRules } from './round.ts';
import type { ServerFeature, StatePart } from './feature.ts';
import type { StateShape } from '../../core/state/sonar.ts';

/** The ship that stands at, or flies to, the place besides `except`, or undefined. */
export const sonarAt = (
  game: Ctx,
  place: string,
  except?: string,
): Fleet | undefined =>
  game.fleets.at(place).find((ship) => isStation(ship) && ship.id !== except);

/** Whether another ship already stands at the place (one per position, owner, 2026-12-04). */
export const stationedAt = (
  game: Ctx,
  place: string,
  except: string,
): boolean =>
  game.fleets
    .at(place)
    .some(
      (ship) => isStation(ship) && ship.state === 'hold' && ship.id !== except,
    );

/**
 * The scan of the ship `input.fleet` that stands: all flights in its range as
 * `data.watch`, with what the ship has left.
 */
const sonarScan: Handler<'sonarScan'> = (game, user, input, event) => {
  const ship = game.fleets.get(String(input.fleet));
  if (
    !ship ||
    ship.owner !== user.id ||
    !isStation(ship) ||
    ship.state !== 'hold'
  )
    return fail(SONAR_ERROR.gone);
  const left = stationOf(ship, game.now());
  if (left.spent) return fail(SONAR_ERROR.spent);
  const level = levelOfRun(ship.hold ?? 0);
  const flights = sonarFlights(game.fleets.all(), ship.toC, user.id, level);
  if (event)
    event.detail = { fleet: ship.id, target: ship.to, flights: flights.length };
  return {
    msg: null,
    data: {
      watch: {
        fleet: ship.id,
        place: ship.to,
        range: sonarRange(level),
        probes: left.probes,
        tank: left.tank,
        flights,
      },
    },
  };
};

/**
 * Every Auspex-Sondenschiff, on its way out or standing, flies home at once
 * while the switch of the round is off (owner, 2026-12-04: off by default;
 * okf/ops/feature-switches.md), with the probes and the Promethium it has
 * left, and its owner gets a report. Called when the settings of the round
 * change and at the start of the server, like `recheckHolds` (#440).
 */
export function recheckSonar(game: Ctx): void {
  if (sonarOpen(roundRules(game))) return;
  const moment = game.now();
  const running = game.fleets
    .all()
    .filter((ship) => isStation(ship) && ship.state !== 'back');
  for (const ship of running) {
    // A ship on its way flies back as long as it flew; a standing one as long as its way out took.
    const home =
      ship.state === 'hold'
        ? {
            ...afterStation(ship, moment),
            ret: moment + (ship.arr - ship.dep),
            recalled: true as const,
          }
        : { ret: moment + (moment - ship.dep), recalled: true as const };
    turnBack(game, ship, home);
    addReport(
      game,
      ship.owner,
      {
        time: moment,
        type: 'info',
        title: SONAR_SWITCHED_OFF.title(coords(ship.toC)),
        participants: [],
        text: SONAR_SWITCHED_OFF.text,
      },
      { topic: 'fleet' },
    );
  }
}

/**
 * The ships that stand, for the Sternenkarte (#782): a player sees the own
 * ones, and all of them only with the research Auspex-Kartographie (owner,
 * 2026-12-04). Nothing else of a ship is told: no probes, no run time.
 */
const standingShips = (
  fleets: readonly Fleet[],
  owner: string,
  carto: number,
) =>
  fleets
    .filter(
      (ship) =>
        isStation(ship) &&
        ship.state === 'hold' &&
        (ship.owner === owner || carto >= 1),
    )
    .map((ship) => ({ id: ship.id, owner: ship.owner, ...ship.toC }));

export const serverFeature = {
  actions: { sonarScan },
  state: {
    // The next free ten above the highest (260).
    order: 270,
    keys: ['sonarShips'],
    build: (_ctx, user, view) => ({
      sonarShips: standingShips(view.fleets, user.id, user.research.carto ?? 0),
    }),
  } satisfies StatePart<StateShape>,
  // While the Auspex-Sondenschiff is off, its action is refused (#579).
  switch: { name: sonarSwitch.setting.name, off: SONAR_OFF_REFUSAL },
} satisfies ServerFeature;
