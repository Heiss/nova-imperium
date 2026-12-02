// The shape of a live on/off switch of the round (okf/ops/feature-switches.md):
// a number of 1 („An“) and 0 („Aus“), because a switch of the registry
// (`kind: 'switch'`) cannot be live; a universe without the key reads the
// default, „An“ (owner, 2026-11-27, 261a). „Wache stellen“ (#440) and
// „Verbandsangriff“ (#466) are such switches. Its own module without
// imports, so the settings of a feature can take it without a cycle through
// the registry (round.ts imports every feature's settings).

import type { RoundNumber, SettingExplain } from './round.ts';

/** The range, the default, the choices and `live` of a live on/off switch. */
const LIVE_SWITCH = {
  min: 0,
  max: 1,
  def: 1,
  choices: [
    { value: 1, label: 'An' },
    { value: 0, label: 'Aus' },
  ],
  live: true,
} as const;

/** What a switch of a feature takes besides its range and choices (#579). */
interface SwitchSpec<N extends string> extends Pick<
  RoundNumber<N>,
  'group' | 'refusal' | 'agrees' | 'mark' | 'note'
> {
  /** The value in `RoundRules`. */
  name: N;
  /** The stored setting. */
  key: `round${string}`;
  /** The German label in the dialog „Neue Runde“ and the universe settings. */
  label: string;
  /** The place among the settings (round.ts). */
  order: number;
  /** „An“ (1) by default: a running universe gets the feature (261a). */
  def?: 0 | 1;
  /** The explanation behind its „?“ in the admin panel (#358). */
  explain: SettingExplain;
  /** Shown in „Neue Runde“ only while another entry has this value (#237). */
  shownWhen?: { name: string; value: number };
  /** The parts of an action or a view it blocks while off (#579, round.ts). */
  blocks?: RoundNumber<N>['blocks'];
}

/**
 * A switch of a feature (owner, 2026-12-01, #579): the entry of the registry
 * of the round settings, live, „An“/„Aus“ as the policy says
 * (okf/ops/feature-switches.md), marked as a switch, and the one rule of
 * whether it is on in a round: its value is 1; a round without the value
 * reads the default.
 */
export function switchSetting<const N extends string>(spec: SwitchSpec<N>) {
  const setting = {
    kind: 'number',
    ...spec,
    ...LIVE_SWITCH,
    def: spec.def ?? LIVE_SWITCH.def,
    onOff: true,
  } as const;
  const isOn = (round: Partial<Readonly<Record<N, number>>>): boolean =>
    (round[spec.name] ?? setting.def) === 1;
  return { setting, isOn };
}

/**
 * The keys of the three switches that were yes or no switches of a new round
 * before #579 (achievements, daily reward, guilds): the Lexicanum table and the
 * round archive keep the words they had for them, „ja“/„nein“ and „an“/„aus“
 * [V], where nothing in the live switch forces another.
 */
export const OLD_YES_NO_KEYS: readonly string[] = [
  'roundAchievements',
  'roundDaily',
  'roundGuilds',
];
