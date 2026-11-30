// The key of the settings of the tab „Automatisierung“ in the state of the admin (#468).
import type { BotSetting, BotValues } from '../bot-brake.ts';

export type StateShape = {
  /** Only for the admin: the settings and their saved values. */
  botSettings: { specs: readonly BotSetting[]; values: BotValues } | null;
};
