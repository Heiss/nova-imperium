// The name of a player (#581): one rule and one text for server and browser.
import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYER_NAME,
  MIN_PLAYER_NAME,
  PLAYER_NAME_ERROR,
  playerNameError,
} from './player-name.ts';

describe('the name of a player (#581)', () => {
  it('takes names from the shortest length on and refuses shorter ones', () => {
    expect([MIN_PLAYER_NAME, MAX_PLAYER_NAME]).toEqual([2, 20]);
    expect(playerNameError('')).toBe('short');
    expect(playerNameError('A')).toBe('short');
    expect(playerNameError('Ab')).toBeNull();
    expect(playerNameError('x'.repeat(MAX_PLAYER_NAME))).toBeNull();
  });

  it('words the refusal with the limit', () => {
    expect(PLAYER_NAME_ERROR.short).toBe(
      'Der Name braucht mindestens 2 Zeichen.',
    );
  });
});
