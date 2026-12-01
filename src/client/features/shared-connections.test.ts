// The buttons of the shared connections and of the tab „Mehrfachkonten“
// (#540): each sends its action with the data of the button.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientFeature } from './shared-connections.ts';

let typed: string;
beforeEach(() => {
  typed = '';
  vi.stubGlobal('document', {
    querySelector: (selector: string) =>
      selector === '#shared_name' ? { value: typed } : null,
  });
});
afterEach(() => vi.unstubAllGlobals());

const acts = (act = vi.fn(async () => true)) => ({
  act,
  handlers: clientFeature.acts({ act } as never),
});

describe('the shared connections in „Optionen“ (#540)', () => {
  it('report the typed name, trimmed, and nothing without one', async () => {
    const { act, handlers } = acts();
    typed = '  Bert ';
    expect(await handlers.askSharedConnection!({})).toBe(true);
    expect(act).toHaveBeenCalledWith('askSharedConnection', { name: 'Bert' });
    typed = '   ';
    expect(await handlers.askSharedConnection!({})).toBe(false);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('agree, refuse and end by the id of the other player', async () => {
    const { act, handlers } = acts();
    await handlers.answerSharedConnection!({ uid: 'u_Anna', accept: '1' });
    await handlers.answerSharedConnection!({ uid: 'u_Anna', accept: '0' });
    await handlers.endSharedConnection!({ uid: 'u_Anna' });
    expect(act.mock.calls).toEqual([
      ['answerSharedConnection', { uid: 'u_Anna', accept: true }],
      ['answerSharedConnection', { uid: 'u_Anna', accept: false }],
      ['endSharedConnection', { uid: 'u_Anna' }],
    ]);
  });
});

describe('the tab „Mehrfachkonten“ (#540)', () => {
  it('confirms a pair and closes a case', async () => {
    const { act, handlers } = acts();
    await handlers.confirmSharedConnection!({ one: 'u_Anna', other: 'u_Bert' });
    await handlers.closeAccountCase!({ id: '7' });
    expect(act.mock.calls).toEqual([
      ['confirmSharedConnection', { one: 'u_Anna', other: 'u_Bert' }],
      ['closeAccountCase', { id: '7' }],
    ]);
  });
});
