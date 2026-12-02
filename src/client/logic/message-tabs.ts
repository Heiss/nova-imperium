// Which tabs „Nachrichten“ shows, with their labels (#226, #496): „Berichte“,
// „Posteingang“ with its unread messages, „Gesendet“, and „Gilde“ with the new
// entries of the guild chat, only while the state has a chat: a member with a
// chat right, in a round with guilds (owner, 2026-11-28, 4). The lock screen
// of the vacation mode has neither „Berichte“ nor „Gilde“: the vacation
// refuses every action of the guild chat (core/vacation.ts), as Q4 has no
// chat window there (PR #500).
import {
  MESSAGE_TABS,
  privateUnread,
  type MessageTab,
} from './private-messages.ts';
import { guildsOn } from '../../core/guild-chat.ts';
import type { GameState } from './types.ts';

export interface MessageTabModel {
  key: MessageTab;
  label: string;
}

/** `label (n)` while `n` is not 0, as „Posteingang (2)“. */
export const counted = (label: string, n: number): string =>
  n ? `${label} (${n})` : label;

/**
 * The chat of the own guild while guilds are on: switched off, the state
 * keeps it, and the tab and the chat window do not show it (#579).
 */
export const guildChat = (
  s: Pick<GameState, 'guilds' | 'round'>,
): NonNullable<NonNullable<GameState['guilds']>['chat']> | null =>
  guildsOn(s.round) ? (s.guilds?.chat ?? null) : null;

/** The count of the tab „Gilde“: the new entries of the guild chat, 0 without a chat. */
export const guildUnread = (s: Pick<GameState, 'guilds' | 'round'>): number =>
  guildChat(s)?.unreadCount ?? 0;

export function messageTabs(
  s: Pick<GameState, 'guilds' | 'privateMessages' | 'round'>,
  lock: boolean,
): MessageTabModel[] {
  const counts: Partial<Record<MessageTab, number>> = {
    inbox: privateUnread(s),
    guild: guildUnread(s),
  };
  return (Object.keys(MESSAGE_TABS) as MessageTab[])
    .filter((key) => !(lock && (key === 'reports' || key === 'guild')))
    .filter((key) => key !== 'guild' || !!guildChat(s))
    .map((key) => ({
      key,
      label: counted(MESSAGE_TABS[key], counts[key] ?? 0),
    }));
}

/**
 * The tab shown of the tabs there: the chosen one, or „Posteingang“ when it
 * went (the player left the guild); the view then keeps „Posteingang“, so it
 * does not jump back when the tab comes again (PR #500).
 */
export const keptTab = (
  tabs: readonly MessageTab[],
  chosen: MessageTab,
): MessageTab => (tabs.includes(chosen) ? chosen : 'inbox');
