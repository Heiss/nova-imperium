// The Auspex-Sondenschiff (#747, okf/features/auspex-probe-ship.md; owner,
// 2026-12-04): the rules of its run time. The ship is loaded once with
// `SONAR_PROBES` Spähschädel and `SONAR_TANK` Promethium; both are used up
// evenly and end at the same moment, after `runHours(level)` hours, with
// `level` the player's level of „Auspex-Sondierung“. The range is that of the
// Auspex-Phalanx at the same level. Nothing here reads the clock or a store.
import { phalanxRange } from './phalanx.ts';

/** Spähschädel in the hold of a ship when it is placed (owner, 2026-12-04). */
export const SONAR_PROBES = 50;

/** Promethium in the tank of a ship when it is placed (owner, 2026-12-04). */
export const SONAR_TANK = 100_000;

/** The range in systems at a level: that of the Auspex-Phalanx. */
export const sonarRange = (level: number): number => phalanxRange(level);

/** The run time in hours at a level: 25 + 25 · level (owner, 2026-12-04). */
export const runHours = (level: number): number => 25 + 25 * level;

/**
 * Spähschädel lost after `hours` of operation at `level`: the n-th probe goes
 * at n · T / 50 hours, whole hours rounded down, at most all of them.
 */
export const probesLost = (level: number, hours: number): number =>
  Math.min(
    SONAR_PROBES,
    Math.max(0, Math.floor((hours * SONAR_PROBES) / runHours(level))),
  );

/** Promethium used after `hours` at `level`, whole units, at most the tank. */
export const promethiumUsed = (level: number, hours: number): number =>
  Math.min(
    SONAR_TANK,
    Math.max(0, Math.floor((SONAR_TANK * hours) / runHours(level))),
  );

/** Whether a ship at `level` that has run `hours` hours is spent and must fly home. */
export const isSpent = (level: number, hours: number): boolean =>
  hours >= runHours(level);
