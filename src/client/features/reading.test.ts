import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showGuildChat } from '../logic/chat-shown.ts';
import { client } from '../logic/state.svelte.ts';
import { fakeCtx } from './test-ctx.ts';
import { clientFeature } from './reading.ts';

const game = (readAt: number, reports: { time: number }[]) =>
  ({
    me: { id: 'anna', readAt },
    reports,
    guilds: null,
  }) as never;

/** The page of the browser: in sight or in the background, and its listeners (PR #500). */
const page = {
  visibilityState: 'visible',
  listeners: [] as (() => void)[],
  addEventListener(type: string, listener: () => void) {
    if (type === 'visibilitychange') this.listeners.push(listener);
  },
  turn(state: 'visible' | 'hidden') {
    this.visibilityState = state;
    for (const listener of this.listeners) listener();
  },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', page);
  page.visibilityState = 'visible';
  page.listeners = [];
  client.ui.view = 'messages';
});
afterEach(() => {
  vi.unstubAllGlobals();
  showGuildChat('window', false);
  vi.useRealTimers();
  client.game = null;
  client.ui.view = 'overview';
});

describe('marking the reports as read', () => {
  it('tells the server after a moment, once, when a newer report is on the page', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.game = game(5, [{ time: 9 }]);
    clientFeature.afterRender();
    clientFeature.afterRender();
    expect(ctx.act).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.act).toHaveBeenCalledTimes(1);
    expect(ctx.act).toHaveBeenCalledWith('read');
    // After the answer the next newer report is told again.
    clientFeature.afterRender();
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.act).toHaveBeenCalledTimes(2);
  });

  it('says nothing when everything is read or the page is another', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.game = game(9, [{ time: 9 }]);
    clientFeature.afterRender();
    client.game = game(0, [{ time: 9 }]);
    client.ui.view = 'overview';
    clientFeature.afterRender();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctx.act).not.toHaveBeenCalled();
  });

  it('does nothing without a game', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.game = null;
    expect(() => clientFeature.afterRender()).not.toThrow();
    expect(ctx.act).not.toHaveBeenCalled();
  });
});

describe('the guild chat in the window or a tab (#496)', () => {
  const member = (unread: boolean) =>
    ({
      me: { id: 'anna', readAt: 0 },
      reports: [],
      guilds: {
        own: { id: 'g1', status: 'member' },
        chat: { read: true, unread, messages: [{ id: 7 }] },
      },
    }) as never;

  it('is seen when it comes into sight, without a render', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.ui.view = 'overview';
    client.game = member(true);
    showGuildChat('window', true);
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.quiet).toHaveBeenCalledWith('seeGuildChat', { id: 7 });
  });

  it('is seen on the page of the own guild after a render, once while the visit is on its way', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.ui.view = 'guilds';
    client.ui.params = { guild: 'g1' };
    client.game = member(true);
    clientFeature.afterRender();
    clientFeature.afterRender();
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.quiet).toHaveBeenCalledOnce();
    expect(ctx.quiet).toHaveBeenCalledWith('seeGuildChat', { id: 7 });
    client.ui.params = {};
  });

  it('comes into sight without a game: nothing happens', () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.game = null;
    expect(() => showGuildChat('window', true)).not.toThrow();
    expect(ctx.quiet).not.toHaveBeenCalled();
  });

  it('takes a page that starts in the background as out of sight (PR #500)', async () => {
    const ctx = fakeCtx();
    page.visibilityState = 'hidden';
    clientFeature.listen(ctx);
    client.ui.view = 'overview';
    client.game = member(true);
    showGuildChat('window', true);
    clientFeature.afterRender();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctx.quiet).not.toHaveBeenCalled();
    page.turn('visible');
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.quiet).toHaveBeenCalledOnce();
  });

  it('is not seen in a page in the background, and seen when the page comes back (PR #500)', async () => {
    const ctx = fakeCtx();
    clientFeature.listen(ctx);
    client.ui.view = 'overview';
    client.game = member(true);
    page.turn('hidden');
    showGuildChat('window', true);
    clientFeature.afterRender();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctx.quiet).not.toHaveBeenCalled();
    page.turn('visible');
    await vi.advanceTimersByTimeAsync(600);
    expect(ctx.quiet).toHaveBeenCalledWith('seeGuildChat', { id: 7 });
  });
});
