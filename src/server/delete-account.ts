import {
  ACCOUNT_ONLY_ON_SERVER,
  MAX_CONFIRMED_NAME,
  MAX_DELETION_REASON,
  NAME_NOT_THE_PLAYER,
  PLAYER_NOT_FOUND,
} from '../core/account-deletion-texts.ts';
import { turnHomeAt } from '../core/holding.ts';
import { MAX_USER_ID } from '../core/ids.ts';
import { ACCOUNT_DELETIONS } from './account-deletion.gen.ts';
import { forgetNameInAnnouncements } from './announcements.ts';
import { passwordMatches } from './auth.ts';
import type { User } from './db/repos/players.ts';
import { forgetAccount } from './game/account-watch.ts';
import { type Ctx, fail, str } from './game/context.ts';
import { turnBack } from './game/missions.ts';

/**
 * Fleets of other players on their way to the account's planets, or holding
 * there (#55), turn home by the rule of the core (#578, `turnHomeAt`): one
 * that holds or has arrived flies home as at the end of its holding time,
 * one on its way like a recall. The target is gone, so they fly to where
 * they came from.
 */
function detachIncomingFleets(context: Ctx, user: User): void {
  const current = context.now();
  const owned = new Set(
    context.planets
      .all()
      .filter((position) => position.owner === user.id)
      .map((position) => position.id),
  );
  for (const file of context.fleets.all()) {
    // The account's own fleets go with it (cascade), whatever is done here.
    if (!owned.has(file.to)) continue;
    // One already on its way home keeps its return; it only points home.
    if (file.state !== 'back')
      turnBack(context, file, turnHomeAt(file, current));
    context.fleets.pointHome(file.id);
  }
}

/**
 * The account and everything that hangs on it (#191): the player's own
 * deletion and the admin's (#541) run this same code, so both leave the same
 * database. What happens to each table is what its module declares
 * (`accountDeletion`, db/account-deletion.ts, #578); this function names no
 * table. The name in the admin's server messages becomes „Gelöschter
 * Spieler“ (announcements.ts, #590).
 */
function removeAccount(context: Ctx, user: User): void {
  context.tx(() => {
    detachIncomingFleets(context, user);
    // The account watch rewrites its cases and audit lines first: the
    // deletion below removes the audit lines of the account (#540).
    forgetAccount(context, user.id);
    context.accountDeletions.execute(ACCOUNT_DELETIONS, {
      id: user.id,
      name: user.name,
      email: user.email,
    });
    // The admin's free text names a player by the name only (#590).
    forgetNameInAnnouncements(context.announcements, user.name);
    context.players.delete(user.id);
  });
}

/** The player deletes the own account with the password (#191). */
export function deleteAccount(ctx: Ctx, user: User, password: unknown): void {
  if (typeof password !== 'string' || !passwordMatches(user, password))
    fail('Das bisherige Passwort ist falsch.');
  removeAccount(ctx, user);
}

/**
 * „Konto löschen“ by the admin (#541; owner, 2026-11-30): with the same
 * consequences as the own deletion, a required reason and the player's name
 * typed as the confirmation. Neither the admin's own account nor another
 * admin's [V]. Answers the deleted account and the reason, for the mail.
 */
export function adminDeleteAccount(
  context: Ctx,
  admin: User,
  body: Record<string, unknown>,
): { user: User; reason: string } {
  const user =
    context.players.get(str(body.player, MAX_USER_ID)) ??
    fail(PLAYER_NOT_FOUND);
  if (user.id === admin.id || user.admin) fail(ACCOUNT_ONLY_ON_SERVER);
  const reason = str(body.reason, MAX_DELETION_REASON);
  if (!reason) fail('Bitte einen Grund angeben.');
  if (str(body.name, MAX_CONFIRMED_NAME) !== user.name)
    fail(NAME_NOT_THE_PLAYER);
  removeAccount(context, user);
  return { user, reason };
}

/**
 * The end of a round takes the names of the accounts the admin deleted out
 * of the audit log (owner, 2026-12-01): the entry keeps who, whom (the id),
 * when and why.
 */
export function forgetDeletedNames(context: Ctx): void {
  context.admin.forgetDeletedNames();
}
