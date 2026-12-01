// The name of a player (#581; owner, 2026-12-01: every limit is one
// constant in src/core, and server and client ask the same check). The
// server cleans the name it gets and cuts it to MAX_PLAYER_NAME, at the
// registration and wherever it looks a player up by name; a shorter name
// than MIN_PLAYER_NAME is refused at the registration. The forms cut with
// `maxlength` and the registration asks `playerNameError` before it sends.

/** Shortest and longest name of a player; a longer one is cut, not refused. */
export const MIN_PLAYER_NAME = 2;
export const MAX_PLAYER_NAME = 20;

/** Why a name cannot be taken. */
export type PlayerNameError = 'short';

/** Why the name cannot be taken, or null; the name is cleaned and cut already. */
export const playerNameError = (name: string): PlayerNameError | null =>
  name.length < MIN_PLAYER_NAME ? 'short' : null;

/** The refusals of a name, the same on the server and in the browser. */
export const PLAYER_NAME_ERROR: Record<PlayerNameError, string> = {
  short: `Der Name braucht mindestens ${MIN_PLAYER_NAME} Zeichen.`,
};
