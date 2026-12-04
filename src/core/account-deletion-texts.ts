// The German texts of the deletion of an account (#541, #578, #590), apart
// from the rules (pattern 2, okf/architecture/patterns/): the admin's refusals
// and note and the mail to the player (the name that takes the place of a
// deleted player is `DELETED_PLAYER` of round-report.ts). The wordings are
// proposals [V] unless okf/features/admin.md says otherwise.

/** No such player. */
export const PLAYER_NOT_FOUND = 'Spieler nicht gefunden.';

/** The admin's own account and another admin's cannot be deleted by the admin. */
export const ACCOUNT_ONLY_ON_SERVER =
  'Dieses Konto kann nur auf dem Server verwaltet werden.';

/** The name typed as the confirmation is not the name of the player [V]. */
export const NAME_NOT_THE_PLAYER =
  'Der eingegebene Name stimmt nicht mit dem Spieler überein.';

/** The fourth choice of „Eingriff“ in the player record, and the field that asks for the name [V]. */
export const DELETE_ACCOUNT_OPTION = 'Konto löschen';
export const NAME_TO_CONFIRM = 'Name zur Bestätigung';

/** What became of the mail of a deletion. */
export type MailState = 'sent' | 'queued' | 'none';

/** The second half of the admin's note after a deletion [V]. */
const MAIL_NOTE: Readonly<Record<MailState, string>> = {
  sent: 'die Mail an den Spieler ist gesendet.',
  queued: 'die Mail an den Spieler wird später noch einmal versucht.',
  none: 'das Konto hatte keine Mail-Adresse.',
};

/** The admin's note after the deletion of the account of `name`. */
export const deletedNote = (name: string, mail: MailState): string =>
  `Konto von ${name} gelöscht; ${MAIL_NOTE[mail]}`;

/** The subject of the mail to a player whose account the admin deleted [V]. */
export const ACCOUNT_DELETED_SUBJECT =
  'Dein Konto bei Nova Imperium wurde gelöscht';

/** The text of that mail: the reason ends with a full stop [V]. */
export const accountDeletedText = (reason: string): string =>
  `Dein Konto bei Nova Imperium wurde von der Spielleitung gelöscht. Grund: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}`;

/** The longest reason an admin gives for deleting an account (#541, #581). */
export const MAX_DELETION_REASON = 200;

/** The longest name an admin types to confirm a deletion: the name of the player, with room for older, longer names (#541, #581). */
export const MAX_CONFIRMED_NAME = 40;
