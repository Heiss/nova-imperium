// The tabs of „Nachrichten“ with their counts (#226, #496).
import { describe, expect, it } from 'vitest';
import { counted, guildUnread, keptTab, messageTabs } from './message-tabs.ts';
import type { GameState } from './types.ts';

const state = (unread: number, chat: number | null, guilds = 1) =>
  ({
    round: { guilds },
    privateMessages: {
      friendsOnly: false,
      blocked: [],
      conversations: [{ with: 'Bert', unread, more: false, last: null }],
    },
    guilds:
      chat === null
        ? { directory: [], own: null, management: null, chat: null }
        : {
            directory: [],
            own: { id: 'g1', status: 'member' },
            management: null,
            chat: {
              read: true,
              write: true,
              messages: [],
              unread: chat > 0,
              unreadCount: chat,
            },
          },
  }) as unknown as GameState;

describe('the tabs of „Nachrichten“', () => {
  it('has „Gilde“ with its count for a member with a chat, after „Gesendet“', () => {
    expect(messageTabs(state(2, 3), false)).toEqual([
      { key: 'reports', label: 'Berichte' },
      { key: 'inbox', label: 'Posteingang (2)' },
      { key: 'sent', label: 'Gesendet' },
      { key: 'guild', label: 'Gilde (3)' },
    ]);
    expect(messageTabs(state(0, 0), false).map((t) => t.label)).toEqual([
      'Berichte',
      'Posteingang',
      'Gesendet',
      'Gilde',
    ]);
  });

  it('has no „Gilde“ without a chat (no guild, no chat right, guilds off)', () => {
    expect(messageTabs(state(0, null), false).map((t) => t.key)).toEqual([
      'reports',
      'inbox',
      'sent',
    ]);
    const off = {
      privateMessages: undefined,
      guilds: undefined,
      round: { guilds: 1 },
    } as unknown as GameState;
    expect(messageTabs(off, false).map((t) => t.key)).toEqual([
      'reports',
      'inbox',
      'sent',
    ]);
  });

  it('has no „Gilde“ and counts nothing while guilds are off: the state keeps the chat (#579)', () => {
    const off = state(0, 3, 0);
    expect(messageTabs(off, false).map((t) => t.key)).toEqual([
      'reports',
      'inbox',
      'sent',
    ]);
    expect(guildUnread(off)).toBe(0);
    expect(guildUnread(state(0, 3))).toBe(3);
  });

  it('has neither „Berichte“ nor „Gilde“ on the lock screen of the vacation mode (PR #500)', () => {
    expect(messageTabs(state(0, 1), true).map((t) => t.key)).toEqual([
      'inbox',
      'sent',
    ]);
  });

  it('counts only a count that is not 0', () => {
    expect(counted('Gilde', 0)).toBe('Gilde');
    expect(counted('Gilde', 12)).toBe('Gilde (12)');
    expect(guildUnread(state(0, null))).toBe(0);
    expect(guildUnread(state(0, 4))).toBe(4);
  });

  it('keeps the chosen tab while it is there, else „Posteingang“ (PR #500)', () => {
    expect(keptTab(['inbox', 'sent', 'guild'], 'guild')).toBe('guild');
    expect(keptTab(['inbox', 'sent'], 'guild')).toBe('inbox');
    expect(keptTab(['reports', 'inbox'], 'reports')).toBe('reports');
  });
});
