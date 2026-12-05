import { describe, expect, it } from 'vitest';
import {
  GAME_DAY_SHIFT,
  gameDayOf,
  gameDayStart,
  gameDayStartOf,
} from './game-day.ts';

const DAY_LENGTH = 86_400_000;

describe('the day of the game (#517)', () => {
  it('changes at 00:05 UTC: 00:04:59 is still the day before', () => {
    expect(GAME_DAY_SHIFT).toBe(300_000);
    expect(gameDayOf(5 * DAY_LENGTH + GAME_DAY_SHIFT - 1)).toBe(4);
    expect(gameDayOf(5 * DAY_LENGTH + GAME_DAY_SHIFT)).toBe(5);
    expect(gameDayOf(6 * DAY_LENGTH + GAME_DAY_SHIFT - 1)).toBe(5);
  });

  it('starts every day at 00:05 UTC and finds the start of the day of a time', () => {
    expect(gameDayStart(5)).toBe(5 * DAY_LENGTH + GAME_DAY_SHIFT);
    expect(gameDayStartOf(5 * DAY_LENGTH + GAME_DAY_SHIFT - 1)).toBe(
      4 * DAY_LENGTH + GAME_DAY_SHIFT,
    );
    expect(gameDayStartOf(5 * DAY_LENGTH + GAME_DAY_SHIFT)).toBe(
      5 * DAY_LENGTH + GAME_DAY_SHIFT,
    );
    expect(gameDayStartOf(5 * DAY_LENGTH + 12 * 3_600_000)).toBe(
      5 * DAY_LENGTH + GAME_DAY_SHIFT,
    );
  });
});
