// What an older server stored plain is sealed at the start (#620, owner,
// 2026-12-01): the TOTP secrets, the VAPID private key and the auth secrets of
// the push devices. A value already sealed stays as it is, so the step is
// the same on every start; it needs no migration, as the columns are text.
import type { Ctx } from './game/context.ts';
import { devicePlace, VAPID_PLACE } from './web-push.ts';

/** Seals every plain secret of the database; the number of values sealed. */
export function sealStoredSecrets(ctx: Ctx): number {
  const { db, vault } = ctx;
  const plain = (stored: string): boolean => !vault.isSealed(stored);
  return ctx.tx(() => {
    let sealed = 0;
    const seal = (
      select: string,
      update: string,
      place: (row: Record<string, string>) => string,
      column: string,
      key: string,
    ): void => {
      const rows = db.prepare(select).all() as Record<string, string>[];
      for (const row of rows)
        if (plain(row[column]!)) {
          db.prepare(update).run(
            vault.seal(row[column]!, place(row)),
            ...(key ? [row[key]] : []),
          );
          sealed++;
        }
    };
    seal(
      'SELECT user_id, secret FROM totp',
      'UPDATE totp SET secret = ? WHERE user_id = ?',
      (row) => `totp:${row.user_id}`,
      'secret',
      'user_id',
    );
    seal(
      'SELECT private_key FROM push_keys',
      'UPDATE push_keys SET private_key = ? WHERE id = 1',
      () => VAPID_PLACE,
      'private_key',
      '',
    );
    seal(
      'SELECT endpoint, auth FROM push_subscriptions',
      'UPDATE push_subscriptions SET auth = ? WHERE endpoint = ?',
      (row) => devicePlace(row.endpoint!),
      'auth',
      'endpoint',
    );
    return sealed;
  });
}
