// The Auspex-Sondenschiff overhears battles (#775, owner, 2026-12-05; okf/
// features/auspex-probe-ship.md): the owner of a ship that stands in range of
// a battle gets a shortened report, once per battle, unless he took part.
// Behind the switch of the round, like the ship itself.
import { sonarOpen } from '../../core/sonar.ts';
import {
  inSonarRange,
  levelOfRun,
  stationOf,
} from '../../core/sonar-station.ts';
import { missionRules } from '../../core/missions.ts';
import { SONAR_OVERHEARD } from '../../core/sonar-texts.ts';
import { countUnits } from '../../core/flight.ts';
import type { Coords, Levels } from '../../core/types.ts';
import { type Ctx, addReport, coords } from './context.ts';
import { roundRules } from './round.ts';

/** A battle as the owners of the ships that overhear it need it. */
export interface Overheard {
  /** Where it took place. */
  place: Coords;
  /** When it ended. */
  time: number;
  /** Who fought: nobody of them overhears it. */
  participants: readonly string[];
  /** The result from the attacker's side, in words. */
  outcome: string;
  rounds: number;
  attShips: Levels;
  defShips: Levels;
}

/** The owners of the standing ships in range of the battle, each once. */
export function overhearers(game: Ctx, battle: Overheard): string[] {
  if (!sonarOpen(roundRules(game))) return [];
  const moment = game.now();
  const owners = game.fleets
    .all()
    .filter(
      (ship) =>
        missionRules(ship.mission)?.station !== undefined &&
        ship.state === 'hold' &&
        !battle.participants.includes(ship.owner) &&
        !stationOf(ship, moment).spent &&
        inSonarRange(ship.toC, battle.place, levelOfRun(ship.hold ?? 0)),
    )
    .map((ship) => ship.owner);
  return [...new Set(owners)];
}

/** Tells every overhearing owner of the battle, with the report of the Auspex-Sondenschiff. */
export function overhearBattle(game: Ctx, battle: Overheard): void {
  for (const owner of overhearers(game, battle))
    addReport(
      game,
      owner,
      {
        time: battle.time,
        type: 'info',
        title: SONAR_OVERHEARD.title(coords(battle.place)),
        participants: [],
        text: SONAR_OVERHEARD.text({
          outcome: battle.outcome,
          rounds: battle.rounds,
          attShips: countUnits(battle.attShips),
          defShips: countUnits(battle.defShips),
        }),
      },
      { topic: 'fleet' },
    );
}
