// The name of a player (#581; owner, 2026-12-01: every limit is one
// constant in src/core, server and client ask the same check, and a name
// longer than the limit is refused with a message, not cut). The server
// cleans the name it gets and refuses a shorter or longer one at the
// registration; a lookup by name takes it uncut, so a longer name is no
// player. The forms cut with `maxlength` and the registration asks
// `playerNameError` before it sends.

/** Shortest and longest name of a player. */
export const MIN_PLAYER_NAME = 2;
export const MAX_PLAYER_NAME = 20;

/** Why a name cannot be taken. */
export type PlayerNameError = 'short' | 'long';

/** Why the name cannot be taken, or null; the name is cleaned already. */
export function playerNameError(name: string): PlayerNameError | null {
  if (name.length < MIN_PLAYER_NAME) return 'short';
  return name.length > MAX_PLAYER_NAME ? 'long' : null;
}

/** The refusals of a name, the same on the server and in the browser. */
export const PLAYER_NAME_ERROR: Record<PlayerNameError, string> = {
  short: `Der Name braucht mindestens ${MIN_PLAYER_NAME} Zeichen.`,
  long: `Der Name darf höchstens ${MAX_PLAYER_NAME} Zeichen haben.`,
};
