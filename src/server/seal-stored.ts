// What an older server stored plain is sealed at the start (#620, owner,
// 2026-12-01): the TOTP secrets, the VAPID private key and the auth secrets of
// the push devices. A value already sealed stays as it is, so the step is
// the same on every start; it needs no migration, as the columns are text.
import { WrongDataKey } from './data-key.ts';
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

/**
 * Opens every sealed value of the three places and names the first that does
 * not open (`totp:<account>`, `push_keys:1`, `push_subscriptions:<endpoint>`),
 * or null: a key that opens nothing is a wrong or a new key file, and the
 * server must not start with it (#620, review of #632). A plain value is not
 * sealed yet and is no failure.
 */
export function checkStoredSecrets(ctx: Ctx): string | null {
  const { db, vault } = ctx;
  const places: [string, (row: Record<string, string>) => string, string][] = [
    [
      'SELECT user_id, secret AS value FROM totp',
      (r) => `totp:${r.user_id}`,
      '',
    ],
    ['SELECT private_key AS value FROM push_keys', () => VAPID_PLACE, ''],
    [
      'SELECT endpoint, auth AS value FROM push_subscriptions',
      (r) => devicePlace(r.endpoint!),
      '',
    ],
  ];
  for (const [select, place] of places)
    for (const row of db.prepare(select).iterate() as Iterable<
      Record<string, string>
    >)
      try {
        vault.open(row.value!, place(row));
      } catch {
        return place(row);
      }
  return null;
}

/**
 * The secrets at the start: the key must open what is stored, else the server
 * does not start and seals nothing; then what an older server stored plain is
 * sealed (#620).
 */
export function secretsForStart(
  ctx: Ctx,
  log: (message: string) => void,
): void {
  const bad = checkStoredSecrets(ctx);
  if (bad)
    throw new WrongDataKey(
      `The data key does not open what is stored in the database (${bad}). ` +
        'This is a wrong or a new key file: restore the old secrets/data_key (NOVA_DATA_KEY_FILE) and start again. The database was not changed.',
    );
  const sealed = sealStoredSecrets(ctx);
  if (sealed) log(`Sealed ${sealed} stored secrets with the data key.`);
}
