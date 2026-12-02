// The name of a planet or moon (#214, patterns section 7; #581): the action
// `rename` and the registration clean the name they get and ask
// `planetNameError`; a name longer than MAX_PLANET_NAME is refused, not cut
// (owner, 2026-12-01, the rule of the player name). Server and browser show
// the same words (`PLANET_NAME_ERROR`); the dialog „umbenennen“ and the
// registration ask the check before they send.

/** Longest name of a planet or moon. */
export const MAX_PLANET_NAME = 20;

/** Why a name cannot be taken. */
export type PlanetNameError = 'empty' | 'long';

/** Why the name cannot be taken, or null; the name is cleaned already. */
export function planetNameError(name: string): PlanetNameError | null {
  if (!name) return 'empty';
  return name.length > MAX_PLANET_NAME ? 'long' : null;
}

/** The refusals of a name, the same on the server and in the browser. */
export const PLANET_NAME_ERROR: Record<PlanetNameError, string> = {
  empty: 'Bitte einen Namen eingeben.',
  long: `Der Name darf höchstens ${MAX_PLANET_NAME} Zeichen haben.`,
};
