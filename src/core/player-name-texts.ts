// The refusals of the name of a player, the same words on the server and in
// the browser (#581).
import {
  MAX_PLAYER_NAME,
  MIN_PLAYER_NAME,
  type PlayerNameError,
} from './player-name.ts';

/** The refusals of a name, the same on the server and in the browser. */
export const PLAYER_NAME_ERROR: Record<PlayerNameError, string> = {
  short: `Der Name braucht mindestens ${MIN_PLAYER_NAME} Zeichen.`,
  long: `Der Name darf höchstens ${MAX_PLAYER_NAME} Zeichen haben.`,
};
