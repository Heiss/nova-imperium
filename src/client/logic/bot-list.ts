// The rows of the list „auffällige Spieler“ in the tab „Automatisierung“
// (#468, S2): each player with since when he is on the list, his stage and
// each signal that put him there, with its value and threshold [V].
import { stageLabel } from '../../core/bot-brake.ts';
import { signalLine } from '../../core/bot-list.ts';
import type { BotListEntry } from '../../core/state/bot-settings.ts';
import { dt } from './format.ts';
import type { Players } from './types.ts';

export interface BotListRow {
  player: string;
  name: string;
  /** „seit <Datum, Uhrzeit>“ and the stage. */
  note: string;
  lines: string[];
}

/** The rows of the list, in the order the server gives (newest first). */
export const botListRows = (
  list: readonly BotListEntry[],
  players: Players,
): BotListRow[] =>
  list.map((e) => ({
    player: e.player,
    name: players[e.player]?.name ?? e.player,
    note: `auf der Liste seit ${dt(e.since)} · ${stageLabel(e.stage)}${e.auto ? ' (von der Liste gesetzt)' : ''}`,
    lines: e.signals.map(signalLine),
  }));
