import { DAY, type AuditEntry } from '../audit.ts';
import type { User } from '../db/repos/players.ts';
import { type Ctx, fail, str } from './context.ts';

export function suspension(ctx: Ctx, uid: string) {
  return ctx.admin.suspension(uid, ctx.wall());
}

export function ensureActive(ctx: Ctx, uid: string): void {
  if (suspension(ctx, uid)) fail('Dieses Konto ist gesperrt.');
}

/**
 * The reason of a suspension as it is stored and shown: control, bidirectional
 * and invisible characters gone, trimmed, at most 200 characters. The admin
 * panel and the operator command `nova user suspend` take it from here (#636).
 */
export const cleanReason = (reason: unknown): string => str(reason, 200);

export function moderate(
  ctx: Ctx,
  admin: User,
  body: Record<string, unknown>,
  entry: AuditEntry,
): void {
  const target =
    ctx.players.get(str(body.player, 40)) ?? fail('Spieler nicht gefunden.');
  if (target.id === admin.id || target.admin)
    fail('Dieses Konto kann nur auf dem Server verwaltet werden.');
  const reason = cleanReason(body.reason);
  if (!reason) fail('Bitte einen Grund angeben.');
  const before = suspension(ctx, target.id) ?? null;
  const sessions = updateAccess(
    ctx,
    target.id,
    entry.action,
    reason,
    body.hours,
  );
  entry.detail = {
    reason,
    before,
    after: suspension(ctx, target.id) ?? null,
    sessions,
  };
}

function updateAccess(
  ctx: Ctx,
  player: string,
  action: string,
  reason: string,
  duration: unknown,
): number {
  if (action === 'unban') {
    ctx.admin.unsuspend(player);
    return 0;
  }
  if (action === 'ban') {
    const hours = Number(duration ?? 0);
    if (!Number.isInteger(hours) || hours < 0 || hours > 720)
      fail('Sperrdauer: 0 bis 720 Stunden.');
    const until = hours ? ctx.wall() + (hours * DAY) / 24 : null;
    ctx.admin.suspend(player, reason, until);
  }
  ctx.players.deleteLoginTokens(player);
  return ctx.players.deleteSessions(player);
}
