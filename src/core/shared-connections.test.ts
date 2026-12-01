// The checks of the shared connections (#540).
import { describe, expect, it } from 'vitest';
import { connectionError, type ConnectionLink } from './shared-connections.ts';

const asked = (asker: string): ConnectionLink => ({
  asker,
  agreed: false,
  confirmed: false,
});
const agreed: ConnectionLink = { asker: 'a', agreed: true, confirmed: false };
const confirmed: ConnectionLink = { asker: 'a', agreed: true, confirmed: true };

describe('the checks of a shared connection', () => {
  it('refuse an unknown player and oneself for every action', () => {
    for (const action of ['ask', 'answer', 'end', 'confirm'] as const) {
      expect(connectionError(action, 'a', null, null)).toBe('unknown');
      expect(connectionError(action, 'a', 'a', null)).toBe('self');
    }
  });

  it('ask only once per pair', () => {
    expect(connectionError('ask', 'a', 'b', null)).toBeNull();
    expect(connectionError('ask', 'a', 'b', asked('b'))).toBe('exists');
  });

  it('let only the asked player answer an open request', () => {
    expect(connectionError('answer', 'b', 'a', asked('a'))).toBeNull();
    expect(connectionError('answer', 'a', 'b', asked('a'))).toBe('notAsked');
    expect(connectionError('answer', 'b', 'a', agreed)).toBe('notAsked');
    expect(connectionError('answer', 'b', 'a', null)).toBe('none');
  });

  it('let either player end a connection that exists', () => {
    for (const link of [asked('a'), agreed, confirmed])
      expect(connectionError('end', 'b', 'a', link)).toBeNull();
    expect(connectionError('end', 'b', 'a', null)).toBe('none');
  });

  it('let the admin confirm only an agreed pair, once', () => {
    expect(connectionError('confirm', 'a', 'b', agreed)).toBeNull();
    expect(connectionError('confirm', 'a', 'b', asked('a'))).toBe('notAgreed');
    expect(connectionError('confirm', 'a', 'b', confirmed)).toBe('confirmed');
    expect(connectionError('confirm', 'a', 'b', null)).toBe('none');
  });
});
