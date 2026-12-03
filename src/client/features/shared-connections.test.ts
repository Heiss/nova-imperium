// The buttons of the shared connections and of the tab „Mehrfachkonten“
// (#540): each sends its action with the data of the button.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientFeature } from './shared-connections.ts';
import { fakeCtx } from './test-ctx.ts';

let typed: string;
beforeEach(() => {
  typed = '';
  vi.stubGlobal('document', {
    querySelector: (selector: string) =>
      selector === '#shared_name' ? { value: typed } : null,
  });
});
afterEach(() => vi.unstubAllGlobals());

const acts = () => {
  const context = fakeCtx();
  return {
    action: vi.mocked(context.act),
    handlers: clientFeature.acts(context),
  };
};

describe('the shared connections in „Optionen“ (#540)', () => {
  it('report the typed name, trimmed, and nothing without one', async () => {
    const { action, handlers } = acts();
    typed = '  Bert ';
    expect(await handlers.askSharedConnection!()).toBe(true);
    expect(action).toHaveBeenCalledWith('askSharedConnection', {
      name: 'Bert',
    });
    typed = '   ';
    expect(await handlers.askSharedConnection!()).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('agree, refuse and end by the id of the other player', async () => {
    const { action, handlers } = acts();
    await handlers.answerSharedConnection!({ userId: 'u_Anna', accept: '1' });
    await handlers.answerSharedConnection!({ userId: 'u_Anna', accept: '0' });
    await handlers.endSharedConnection!({ userId: 'u_Anna' });
    expect(action.mock.calls).toEqual([
      ['answerSharedConnection', { userId: 'u_Anna', accept: true }],
      ['answerSharedConnection', { userId: 'u_Anna', accept: false }],
      ['endSharedConnection', { userId: 'u_Anna' }],
    ]);
  });
});

describe('the tab „Mehrfachkonten“ (#540)', () => {
  it('confirms a pair and closes a case', async () => {
    const { action, handlers } = acts();
    await handlers.confirmSharedConnection!({
      first: 'u_Anna',
      other: 'u_Bert',
    });
    await handlers.closeAccountCase!({ id: '7' });
    expect(action.mock.calls).toEqual([
      ['confirmSharedConnection', { first: 'u_Anna', other: 'u_Bert' }],
      ['closeAccountCase', { id: '7' }],
    ]);
  });
});
