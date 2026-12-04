// Auspex-Sondierung (#747, okf/features/auspex-probe-ship.md; owner,
// 2026-12-04): one Auspex-Sondenschiff flies to a free position, stands there
// for the run time its research gives, scans the flights of its range, and
// flies home with what it has left. The server loads 50 Spähschädel and
// 100,000 Promethium into it at the start; the player sends the ship alone.
import { SONAR_OFF_REFUSAL } from '../../../core/sonar-texts.ts';
import type {
  SendError,
  SendFleet,
  SendTarget,
  TargetKind,
} from '../../../core/missions.ts';
import {
  SONAR_PROBES,
  SONAR_TANK,
  runHours,
  sonarOpen,
  sonarSwitch,
} from '../../../core/sonar.ts';
import type { Levels } from '../../../core/types.ts';

export const order = 120;
export const target: TargetKind = 'free';
export const cargo = false;
export const returns = true;
export const silent = false;
export const alertsGuild = false;
/** It stands at its position, but it is no Halten: it defends nothing and burns no fuel for the stay (`station`). */
export const holds = false;

/** Loaded at the start and never again: the probes of the hold and the tank (owner, 2026-12-04). */
export const load = {
  ships: { probe: SONAR_PROBES },
  cargo: { m: 0, c: 0, d: SONAR_TANK },
} as const;

/** Offered while the Auspex-Sondenschiff is on in the round (owner, 2026-12-04: off by default). */
const missionSwitch = {
  name: sonarSwitch.setting.name,
  off: SONAR_OFF_REFUSAL,
  isOn: sonarOpen,
} as const;
export { missionSwitch as switch };

/** The run time at the level of „Auspex-Sondierung“ (owner, 2026-12-04). */
export const station = (research: Levels): number =>
  runHours(research.sonar ?? 0);

/**
 * Exactly one Sondenschiff and nothing else, with level 1 of the research,
 * at a position where none stands yet.
 */
export function canSend(
  fleet: SendFleet,
  place: SendTarget,
): SendError | undefined {
  if (fleet.ships.sonarship !== 1 || Object.keys(fleet.ships).length !== 1)
    return 'sonarShip';
  if ((fleet.research?.sonar ?? 0) < 1) return 'sonarLocked';
  return place.sonarTaken ? 'sonarTaken' : undefined;
}
