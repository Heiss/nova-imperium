// The Auspex-Sondenschiff (#747, okf/features/auspex-probe-ship.md; owner,
// 2026-12-04): the rules of its run time. The ship is loaded once with
// `SONAR_PROBES` Spähschädel and `SONAR_TANK` Promethium; both are used up
// evenly and end at the same moment, after `runHours(level)` hours, with
// `level` the player's level of „Auspex-Sondierung“. The range is that of the
// Auspex-Phalanx at the same level (`phalanxRange`; a test holds them equal:
// this module imports nothing, because the mission rules take it and must not
// pull the economy into the generated index; live-switch.ts and the text
// modules import none either). Nothing here reads the clock or
// a store; the position and the scan are src/core/sonar-station.ts. The
// switch of the round is here too (feature-switches.md).
import { SONAR_NAME } from './feature-names.ts';
import { switchSetting } from './live-switch.ts';
import type { RoundSetting } from './round.ts';
import { SONAR_SWITCH_EXPLAIN } from './sonar-texts.ts';

/** Spähschädel in the hold of a ship when it is placed (owner, 2026-12-04). */
export const SONAR_PROBES = 50;

/** Promethium in the tank of a ship when it is placed (owner, 2026-12-04). */
export const SONAR_TANK = 100_000;

/** The range in systems at a level: that of the Auspex-Phalanx. */
export const sonarRange = (level: number): number => level * level - 1;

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

// ----- the switch of the round (owner, 2026-12-04) -----

/** The heading of the switch in the settings: the name of the feature. */
export const roundHeading = SONAR_NAME;

/**
 * The switch of the Auspex-Sondenschiff (#747; owner, 2026-12-04: the admin
 * can turn it off as a customization of the round, and it is off by default;
 * okf/ops/feature-switches.md, switchSetting of #579). „Aus“ in a universe
 * without the key, a running one too.
 */
export const sonarSwitch = switchSetting({
  key: 'roundSonarOn',
  explain: { text: SONAR_SWITCH_EXPLAIN },
  name: 'sonarOn',
  label: SONAR_NAME,
  order: 570,
  def: 0,
});

/** The setting as the registry of the round settings takes it (round-settings.gen.ts). */
export const roundSettings = [
  sonarSwitch.setting,
] as const satisfies readonly RoundSetting[];

/** Whether the Auspex-Sondenschiff is on in the round: off unless the admin turned it on. */
export const sonarOpen = sonarSwitch.isOn;
