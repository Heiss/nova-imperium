// The cleaning the server and the client share (#581, review of #663).
import { describe, expect, it } from 'vitest';
import { clean, UNSEEN } from './clean-text.ts';

describe('a cleaned text', () => {
  it('has no control, invisible or directional character, and is trimmed', () => {
    expect(clean('  A\u200b\u00ad\u202eB\u0007 ')).toBe('AB');
    expect(clean('A\u2028B')).toBe('AB');
    expect(clean(null)).toBe('');
    expect(clean(undefined)).toBe('');
    expect(clean(42)).toBe('42');
  });

  it('keeps the joiners of emoji out of the line-bound text, as before (#618)', () => {
    expect(clean('a\u200db')).toBe('ab');
  });

  it('offers the unseen characters for a text that treats the controls itself', () => {
    expect('x\u200by\n'.replace(UNSEEN, '')).toBe('xy\n');
  });
});
