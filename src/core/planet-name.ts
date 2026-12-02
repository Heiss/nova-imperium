// The name of a planet or moon (#214, patterns section 7; #581): the action
// `rename` and the registration clean the name they get and ask
// `planetNameError`; a name longer than MAX_PLANET_NAME is refused, not cut
// (owner, 2026-12-01, the rule of the player name). Server and browser show
// the same words (`PLANET_NAME_ERROR`); the dialog „umbenennen“ and the
// registration ask the check before they send.

import { graphemeCount } from './graphemes.ts';

/** Longest name of a planet or moon, counted in grapheme clusters (#581). */
export const MAX_PLANET_NAME = 20;

/** Why a name cannot be taken. */
export type PlanetNameError = 'empty' | 'long';

/** Why the name cannot be taken, or null; the name is cleaned already. */
export function planetNameError(name: string): PlanetNameError | null {
  if (!name) return 'empty';
  return graphemeCount(name) > MAX_PLANET_NAME ? 'long' : null;
}
