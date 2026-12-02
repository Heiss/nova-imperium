import { passwordMatches } from './auth.ts';
import type { User } from './db/repos/players.ts';
import { coords, type Ctx, fail, str } from './game/context.ts';

// Spy activity reports stored before the grimdark naming (#94) keep their
// classic title, so both titles are matched. Battle reports are matched by
// the names in their body, whatever their title says.
function removeLinkedReports(ctx: Ctx, user: User): void {
  const db = ctx.db;
  const reports = db
    .prepare(
      `
    DELETE FROM reports
    WHERE EXISTS (SELECT 1 FROM json_each(body, '$.participants') WHERE value = @id)
      OR json_extract(body, '$.attName') = @name
      OR json_extract(body, '$.defName') = @name
      OR (type = 'info' AND (
        title = 'Lieferung von ' || @name
        OR (title IN ('Auspex-Aktivität', 'Spionageaktivität') AND instr(json_extract(body, '$.text'),
          'Eine fremde Flotte von ' || @name || ' [') = 1)
      ))
    RETURNING id
  `,
    )
    .all({ id: user.id, name: user.name }) as { id: string }[];

  const deleteTransport = db.prepare(`
    DELETE FROM reports WHERE type = 'info'
      AND title = 'Transport erreicht ' || ?
      AND instr(json_extract(body, '$.text'), ' ' || ? || ' und liefert ') > 0
    RETURNING id
  `);
  for (const planet of ctx.planets.all().filter((p) => p.owner === user.id)) {
    const position = coords(planet);
    reports.push(
      ...(deleteTransport.all(position, position) as { id: string }[]),
    );
  }
  const removePush = db.prepare(
    "DELETE FROM push_jobs WHERE kind = 'messages' AND event_key = ?",
  );
  for (const report of reports) removePush.run(report.id);
}

/**
 * Fleets of other players on their way to the account's planets turn back;
 * one that holds there (#55) flies home as if called back now.
 */
function detachIncomingFleets(ctx: Ctx, user: User): void {
  const now = ctx.now();
  ctx.db
    .prepare(
      `
    UPDATE fleets SET state = 'back',
      ret = CASE state WHEN 'out' THEN ? + max(0, min(?, arr) - dep)
        WHEN 'hold' THEN ? + arr - dep ELSE ret END,
      recalled = CASE WHEN state = 'back' THEN recalled ELSE 1 END,
      to_planet = from_planet, to_g = from_g, to_s = from_s, to_p = from_p
    WHERE owner != ? AND to_planet IN (SELECT id FROM planets WHERE owner = ?)
  `,
    )
    .run(now, now, now, user.id, user.id);
}

/**
 * The account and everything that hangs on it (#191): the player's own
 * deletion and the admin's (#541) run this same code, so both leave the same
 * database.
 */
function removeAccount(ctx: Ctx, user: User): void {
  ctx.tx(() => {
    const db = ctx.db;
    detachIncomingFleets(ctx, user);
    removeLinkedReports(ctx, user);
    db.prepare('DELETE FROM guilds WHERE founder = ?').run(user.id);
    db.prepare('DELETE FROM invitations WHERE email = ?').run(user.email);
    db.prepare('DELETE FROM audit_events WHERE actor = ? OR target = ?').run(
      user.id,
      user.id,
    );
    db.prepare(
      `
      DELETE FROM passkey_challenges WHERE session_hash IN (
        SELECT token_hash FROM sessions WHERE user_id = ?
      )
    `,
    ).run(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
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
