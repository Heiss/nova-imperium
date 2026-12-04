// The texts of the admin actions of the round archive (#669), word for word.
import { describe, expect, it } from 'vitest';
import { DELETE_CURRENT_ROUND } from './round-admin-texts.ts';

describe('the texts of the admin actions of the round archive (#669)', () => {
  it('give the refusal to delete the round the game is still in', () => {
    expect(DELETE_CURRENT_ROUND).toBe(
      'Die laufende Runde lässt sich erst nach „Neue Runde“ löschen.',
    );
  });
});
