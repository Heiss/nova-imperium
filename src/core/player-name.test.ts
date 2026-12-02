// The name of a player (#581): one rule and one text for server and browser.
import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYER_NAME,
  MIN_PLAYER_NAME,
  playerNameError,
} from './player-name.ts';
import { PLAYER_NAME_ERROR } from './player-name-texts.ts';

describe('the name of a player (#581)', () => {
  it('takes names between the limits and refuses shorter and longer ones', () => {
    expect([MIN_PLAYER_NAME, MAX_PLAYER_NAME]).toEqual([2, 20]);
    expect(playerNameError('')).toBe('short');
    expect(playerNameError('A')).toBe('short');
    expect(playerNameError('Ab')).toBeNull();
    expect(playerNameError('x'.repeat(MAX_PLAYER_NAME))).toBeNull();
    expect(playerNameError('x'.repeat(MAX_PLAYER_NAME + 1))).toBe('long');
  });

  it('counts grapheme clusters, not UTF-16 units (#581, owner option 2)', () => {
    const smile = '\u{1F600}';
    expect(playerNameError(smile.repeat(MAX_PLAYER_NAME))).toBeNull();
    expect(playerNameError(smile.repeat(MAX_PLAYER_NAME + 1))).toBe('long');
    expect(playerNameError(smile.repeat(11))).toBeNull();
    expect(playerNameError(smile)).toBe('short');
    expect(playerNameError('e\u0301e\u0301')).toBeNull();
  });

  it('words the refusal with the limit', () => {
    expect(PLAYER_NAME_ERROR).toEqual({
      short: 'Der Name braucht mindestens 2 Zeichen.',
      long: 'Der Name darf höchstens 20 Zeichen haben.',
    });
  });
});
