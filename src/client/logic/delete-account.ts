// The sentences of „Account löschen“ (#191): the box of „Optionen“, the box of
// the lock screen of the vacation mode and the confirmation share them.
import type { RoundRules } from '../../core/round.ts';

/**
 * Whether the sentences name a guild: in a round with guilds, and also with
 * guilds off for the founder of one (#597): the guilds survive a live
 * switch-off, and the server dissolves the guild its founder leaves with the
 * account, whatever the switch says (`me.leadsGuild`).
 */
const namesGuild = (round: Pick<RoundRules, 'guilds'>, leadsGuild: boolean) =>
  Boolean(round.guilds) || leadsGuild;

/** The sentence of the box „Account löschen“ and what it says of a guild (#191). */
export const deleteAccountText = (
  round: Pick<RoundRules, 'guilds'>,
  leadsGuild = false,
): string =>
  `Dein Konto und deine Spielstände werden dauerhaft gelöscht.${namesGuild(round, leadsGuild) ? ' Leitest du eine Gilde, wird sie aufgelöst.' : ''}`;

/** The sentence of the confirmation of „Account löschen“ (#191). */
export const deleteAccountDialogText = (
  round: Pick<RoundRules, 'guilds'>,
  leadsGuild = false,
): string =>
  `Dein Konto und deine Spielstände werden unwiderruflich gelöscht.${namesGuild(round, leadsGuild) ? ' Eine von dir geleitete Gilde wird aufgelöst.' : ''}`;
