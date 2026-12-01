// Lost attacker cargo into the Trümmerfeld (#505; owner, 2026-11-30, #520):
// after a battle every attacking fleet keeps of the cargo it brought what its
// surviving holds carry. With the round setting „Verlorene Ladung ins
// Trümmerfeld“ on, the Adamant and Psikristall that no longer fit go into
// the field at 100 %, Promethium not; with it off, the classic rule of #95
// holds: the cargo is lost. The same for the Weltenbrecher lost in a
// Mondbruch. The field keeps this cargo part apart from the wreckage of the
// ships, because only the wreckage counts for the moon chance (#520).
// Its own module without imports of the registry, so round.ts can take its
// settings without a cycle.
import type { Debris } from './debris.ts';
import { LIVE_SWITCH } from './live-switch.ts';
import type { RoundSetting } from './round.ts';
import type { Resources } from './types.ts';

/** The heading of the setting in the admin panel (#357) [V]. */
export const roundHeading = 'Trümmerfeld';

/**
 * The setting of the round (owner, 2026-11-30, #520): off in „Klassisch“;
 * [V] „An“/„Aus“, off by default, live like the other switches
 * (okf/ops/feature-switches.md); a universe without the key reads „Aus“.
 */
export const roundSettings = [
  {
    kind: 'number',
    key: 'roundCargoDebris',
    explain: {
      text: 'Schaltet ein, dass Adamant und Psikristall, die nach einem Kampf nicht mehr in die überlebenden Schiffe einer angreifenden Flotte passen, vollständig ins Trümmerfeld gehen, auch die Ladung der Weltenbrecher, die ein Mondbruch zerreißt, und die Beute, die danach nicht mehr passt. Promethium geht verloren. Für die Mondchance zählen nur die Wracks der Schiffe. Aus: Die überzählige Ladung geht verloren.',
    },
    name: 'cargoDebris',
    label: 'Verlorene Ladung ins Trümmerfeld',
    order: 570,
    ...LIVE_SWITCH,
    def: 0,
  },
] as const satisfies readonly RoundSetting[];

/** Whether lost attacker cargo goes into the field in the round (#520): „Aus“ without the value. */
export const cargoDebrisOn = (round: { cargoDebris?: number }): boolean =>
  round.cargoDebris === 1;

/** The Adamant and Psikristall of `cargo` that `kept` does not hold: the cargo part of a field. */
export const lostCargo = (cargo: Resources, kept: Resources): Debris => ({
  m: cargo.m - kept.m,
  c: cargo.c - kept.c,
});
