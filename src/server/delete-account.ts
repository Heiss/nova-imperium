import { turnHomeAt } from '../core/holding.ts';
import { ACCOUNT_DELETIONS } from './account-deletion.gen.ts';
import { forgetNameInAnnouncements } from './announcements.ts';
import { passwordMatches } from './auth.ts';
import { runDeletion } from './db/account-deletion.ts';
import type { User } from './db/repos/players.ts';
import { type Ctx, fail, str } from './game/context.ts';
import { turnBack } from './game/missions.ts';

/**
 * Fleets of other players on their way to the account's planets, or holding
 * there (#55), turn home by the rule of the core (#578, `turnHomeAt`): one
 * that holds or has arrived flies home as at the end of its holding time,
 * one on its way like a recall. The target is gone, so they fly to where
 * they came from.
 */
function detachIncomingFleets(ctx: Ctx, user: User): void {
  const now = ctx.now();
  const owned = new Set(
    ctx.planets
      .all()
      .filter((p) => p.owner === user.id)
      .map((p) => p.id),
  );
  for (const f of ctx.fleets.all()) {
    // The account's own fleets go with it (cascade), whatever is done here.
    if (!owned.has(f.to)) continue;
    // One already on its way home keeps its return; it only points home.
    if (f.state !== 'back') turnBack(ctx, f, turnHomeAt(f, now));
    ctx.fleets.pointHome(f.id);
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
function removeAccount(ctx: Ctx, user: User): void {
  ctx.tx(() => {
    detachIncomingFleets(ctx, user);
    runDeletion(ctx.db, ACCOUNT_DELETIONS, {
      id: user.id,
      name: user.name,
      email: user.email,
    });
    // The admin's free text names a player by the name only (#590).
    forgetNameInAnnouncements(ctx.db, user.name);
    ctx.players.delete(user.id);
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
  ctx: Ctx,
  admin: User,
  body: Record<string, unknown>,
): { user: User; reason: string } {
  const user =
    ctx.players.get(str(body.player, 40)) ?? fail('Spieler nicht gefunden.');
  if (user.id === admin.id || user.admin)
    fail('Dieses Konto kann nur auf dem Server verwaltet werden.');
  const reason = str(body.reason, 200);
  if (!reason) fail('Bitte einen Grund angeben.');
  // The wording of this refusal is a proposal [V] (okf/features/admin.md).
  if (str(body.name, 40) !== user.name)
    fail('Der eingegebene Name stimmt nicht mit dem Spieler überein.');
  removeAccount(ctx, user);
  return { user, reason };
}

/**
 * The end of a round takes the names of the accounts the admin deleted out
 * of the audit log (owner, 2026-12-01): the entry keeps who, whom (the id),
 * when and why.
 */
export function forgetDeletedNames(ctx: Ctx): void {
  ctx.db
    .prepare(
      `UPDATE audit_events SET detail = json_remove(detail, '$.name')
       WHERE action = 'deleteAccount' AND json_extract(detail, '$.name') IS NOT NULL`,
    )
    .run();
}
