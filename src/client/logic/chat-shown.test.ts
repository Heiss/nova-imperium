// The places that show the guild chat now (#496).
import { describe, expect, it, vi } from 'vitest';
import {
  guildChatShown,
  onGuildChatShown,
  pageInSight,
  showGuildChat,
} from './chat-shown.ts';

describe('the guild chat in sight', () => {
  it('is in sight while a place shows it, and a place that comes into sight is a visit', () => {
    const visit = vi.fn();
    onGuildChatShown(visit);
    expect(guildChatShown()).toBe(false);
    showGuildChat('window', true);
    expect(guildChatShown()).toBe(true);
    expect(visit).toHaveBeenCalledOnce();
    // Shown again: no second visit; a second place is one.
    showGuildChat('window', true);
    expect(visit).toHaveBeenCalledOnce();
    showGuildChat('messages', true);
    expect(visit).toHaveBeenCalledTimes(2);
    showGuildChat('window', false);
    expect(guildChatShown()).toBe(true);
    showGuildChat('messages', false);
    expect(guildChatShown()).toBe(false);
    // Hiding is no visit.
    expect(visit).toHaveBeenCalledTimes(2);
  });

  it('is out of sight in a page in the background; back in sight with the chat shown is a visit (PR #500)', () => {
    const visit = vi.fn();
    onGuildChatShown(visit);
    pageInSight(false);
    showGuildChat('window', true);
    expect(guildChatShown()).toBe(false);
    expect(visit).not.toHaveBeenCalled();
    pageInSight(false);
    pageInSight(true);
    expect(guildChatShown()).toBe(true);
    expect(visit).toHaveBeenCalledOnce();
    pageInSight(true);
    expect(visit).toHaveBeenCalledOnce();
    // Back in sight without a chat shown: no visit.
    showGuildChat('window', false);
    pageInSight(false);
    pageInSight(true);
    expect(visit).toHaveBeenCalledOnce();
  });
});
