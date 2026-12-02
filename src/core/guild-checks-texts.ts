// The refusals of a guild profile, the same words on the server and in the
// form of the guild (#68, #581).
import {
  MAX_GUILD_NAME,
  MAX_GUILD_TAG,
  MAX_GUILD_TEXT,
  MIN_GUILD_NAME,
  MIN_GUILD_TAG,
  type ProfileError,
} from './guild-checks.ts';

/**
 * The refusals of a profile (#68), by its codes; the server and the form of
 * the guild show the same words (#581).
 */
export const PROFILE_ERROR: Record<ProfileError, string> = {
  ['tag' satisfies ProfileError]: `Das Kürzel braucht ${MIN_GUILD_TAG} bis ${MAX_GUILD_TAG} Buchstaben oder Ziffern.`,
  name: `Der Gildenname braucht ${MIN_GUILD_NAME} bis ${MAX_GUILD_NAME} Zeichen.`,
  text: `Der Gildentext darf höchstens ${MAX_GUILD_TEXT.toLocaleString('de-DE')} Zeichen haben.`,
  taken: 'Das Kürzel oder der Name ist schon vergeben.',
};
