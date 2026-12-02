// The refusals of the name of a planet or moon, the same words on the server
// and in the browser (#581).
import { MAX_PLANET_NAME, type PlanetNameError } from './planet-name.ts';

/** The refusals of a name, the same on the server and in the browser. */
export const PLANET_NAME_ERROR: Record<PlanetNameError, string> = {
  empty: 'Bitte einen Namen eingeben.',
  long: `Der Name darf höchstens ${MAX_PLANET_NAME} Zeichen haben.`,
};
