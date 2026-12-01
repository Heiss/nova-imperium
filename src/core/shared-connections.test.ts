// The checks of the shared connections (#540): who may ask, answer, end and
// confirm; a refusal locks a new request of its asker for 24 hours; at most
// 5 open requests.
import { describe, expect, it } from 'vitest';
import {
  connectionError,
  type ConnectionLink,
  MAX_OPEN_ASKS,
  REFUSAL_LOCK,
} from './shared-connections.ts';

const link = (over: Partial<ConnectionLink> = {}): ConnectionLink => ({
  asker: 'a',
  agreed: false,
  confirmed: false,
  refused: false,
  locked: false,
  ...over,
});
const agreed = link({ agreed: true });
const confirmed = link({ agreed: true, confirmed: true });
const refused = link({ refused: true, locked: true });
const unlocked = link({ refused: true });

describe('the checks of a shared connection', () => {
  it('refuse an unknown player and oneself for every action', () => {
    for (const action of ['ask', 'answer', 'end', 'confirm'] as const) {
      expect(connectionError(action, 'a', null, null)).toBe('unknown');
      expect(connectionError(action, 'a', 'a', null)).toBe('self');
    }
  });

  it('ask only once per pair, at most 5 open requests', () => {
    expect([MAX_OPEN_ASKS, REFUSAL_LOCK]).toEqual([5, 86_400_000]);
    expect(connectionError('ask', 'a', 'b', null)).toBeNull();
    expect(connectionError('ask', 'a', 'b', null, 4)).toBeNull();
    expect(connectionError('ask', 'a', 'b', null, 5)).toBe('tooMany');
    expect(connectionError('ask', 'a', 'b', link({ asker: 'b' }))).toBe(
      'exists',
    );
    expect(connectionError('ask', 'a', 'b', link({ asker: 'b' }), 9)).toBe(
      'exists',
    );
  });

  it('lock a new request of the refused asker for 24 hours, not one of the other', () => {
    expect(connectionError('ask', 'a', 'b', refused)).toBe('refused');
    expect(connectionError('ask', 'a', 'b', unlocked)).toBeNull();
    expect(connectionError('ask', 'b', 'a', refused)).toBeNull();
    expect(connectionError('ask', 'a', 'b', unlocked, 5)).toBe('tooMany');
  });

  it('let only the asked player answer an open request, however many requests are open', () => {
    expect(connectionError('answer', 'b', 'a', link())).toBeNull();
    expect(connectionError('answer', 'b', 'a', link(), 5)).toBeNull();
    expect(connectionError('answer', 'a', 'b', link())).toBe('notAsked');
    expect(connectionError('answer', 'b', 'a', agreed)).toBe('notAsked');
    expect(connectionError('answer', 'b', 'a', null)).toBe('none');
    expect(connectionError('answer', 'b', 'a', refused)).toBe('none');
  });

  it('let either player end a connection that exists, not a refused one', () => {
    for (const each of [link(), agreed, confirmed])
      expect(connectionError('end', 'b', 'a', each)).toBeNull();
    expect(connectionError('end', 'b', 'a', null)).toBe('none');
    expect(connectionError('end', 'b', 'a', refused)).toBe('none');
  });

  it('let the admin confirm only an agreed pair, once', () => {
    expect(connectionError('confirm', 'a', 'b', agreed)).toBeNull();
    expect(connectionError('confirm', 'a', 'b', link())).toBe('notAgreed');
    expect(connectionError('confirm', 'a', 'b', confirmed)).toBe('confirmed');
    expect(connectionError('confirm', 'a', 'b', null)).toBe('none');
    expect(connectionError('confirm', 'a', 'b', refused)).toBe('none');
  });
});
