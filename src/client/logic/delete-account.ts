// The sentences of „Account löschen“ (#191): the box of „Optionen“, the box of
// the lock screen of the vacation mode and the confirmation share them.
import type { RoundRules } from '../../core/round.ts';

/**
 * Whether the sentences name a guild: in a round with guilds, and also with
 * guilds off while the player is in one (#597): the guilds survive a live
 * switch-off, and the server dissolves the guild its founder leaves with the
 * account, whatever the switch says.
 */
const namesGuild = (round: Pick<RoundRules, 'guilds'>, inGuild: boolean) =>
  Boolean(round.guilds) || inGuild;

/** Whether the player is a member of a guild, in the state of the game (#597). */
export const inGuild = (s: {
  guilds?: { own: { status: string } | null } | null;
}): boolean => s.guilds?.own?.status === 'member';

/** The sentence of the box „Account löschen“ and what it says of a guild (#191). */
export const deleteAccountText = (
  round: Pick<RoundRules, 'guilds'>,
  member = false,
): string =>
  `Dein Konto und deine Spielstände werden dauerhaft gelöscht.${namesGuild(round, member) ? ' Leitest du eine Gilde, wird sie aufgelöst.' : ''}`;

/** The sentence of the confirmation of „Account löschen“ (#191). */
export const deleteAccountDialogText = (
  round: Pick<RoundRules, 'guilds'>,
  member = false,
): string =>
  `Dein Konto und deine Spielstände werden unwiderruflich gelöscht.${namesGuild(round, member) ? ' Eine von dir geleitete Gilde wird aufgelöst.' : ''}`;
