// The key of the settings of the tab „Automatisierung“ in the state of the admin (#468).
import type { BotSetting, BotStage, BotValues } from '../bot-brake.ts';
import type { Signal } from '../bot-list.ts';

/** A player on the list „auffällige Spieler“ (#468, S2). */
export interface BotListEntry {
  player: string;
  /** Since when he is on the list. */
  since: number;
  /** The signals over their thresholds at the last check. */
  signals: Signal[];
  /** His stage now, and whether the list set it. */
  stage: BotStage;
  auto: boolean;
}

export type StateShape = {
  /** Only for the admin: the settings, their saved values and the list. */
  botSettings: {
    specs: readonly BotSetting[];
    values: BotValues;
    list: BotListEntry[];
  } | null;
};
