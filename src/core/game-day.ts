// The day of the game (#517; owner, 2026-11-30): every day that the game
// counts changes at 00:05 UTC, like the highscore (#507) and the daily reward
// (#479). One function for it, used by the marketplace limit, the play-time
// statistics, the error log, the diagnostics and the reward. A time between
// 00:00 and 00:05 UTC belongs to the day before; stored day numbers stay
// valid, nothing is migrated.

const DAY_LENGTH = 86_400_000;

/** The day of the game changes at 00:05 UTC. */
export const GAME_DAY_SHIFT = 5 * 60_000;

/** The number of the day of the game of a time: whole days since the epoch, each from 00:05 UTC. */
export const gameDayOf = (time: number): number =>
  Math.floor((time - GAME_DAY_SHIFT) / DAY_LENGTH);

/** The start of the day of the game with the number `number`: 00:05 UTC. */
export const gameDayStart = (number: number): number =>
  number * DAY_LENGTH + GAME_DAY_SHIFT;

/** The start of the day of the game that holds `time`. */
export const gameDayStartOf = (time: number): number =>
  gameDayStart(gameDayOf(time));
