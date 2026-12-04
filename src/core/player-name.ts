// The name of a player (#581; owner, 2026-12-01: every limit is one
// constant in src/core, server and client ask the same check, and a name
// longer than the limit is refused with a message, not cut). The server
// cleans the name it gets and refuses a shorter or longer one at the
// registration; a lookup by name takes it uncut, so a longer name is no
// player. The registration asks `playerNameError` before it sends; the
// field has no `maxlength` (it counts UTF-16 units), the check counts graphemes.

import { graphemeCount, overGraphemes } from './graphemes.ts';

/** Shortest and longest name of a player, counted in grapheme clusters (#581). */
export const MIN_PLAYER_NAME = 2;
export const MAX_PLAYER_NAME = 20;

/** Why a name cannot be taken. */
export type PlayerNameError = 'short' | 'long';

/** Why the name cannot be taken, or null; the name is cleaned already. */
export function playerNameError(name: string): PlayerNameError | null {
  if (overGraphemes(name, MAX_PLAYER_NAME)) return 'long';
  return graphemeCount(name) < MIN_PLAYER_NAME ? 'short' : null;
}
