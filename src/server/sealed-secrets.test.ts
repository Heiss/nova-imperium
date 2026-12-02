// The secrets of the database are sealed (#620, owner, 2026-12-01): the TOTP
// secret, the VAPID private key and the auth secret of a push device are
// stored as `enc:v1:` text, read back plain by the code that needs them, and
// what an older server stored plain is sealed at the start.
import { describe, expect, it } from 'vitest';
import {
  beginSetup,
  confirmSetup,
  hasAuthenticator,
  takeAppCode,
} from './authenticator.ts';
import { checkStoredSecrets, sealStoredSecrets } from './seal-stored.ts';
import { createVault } from './data-key.ts';
import { addUser, testCtx } from './test-helpers.ts';
import { hotp, stepOf, unbase32 } from './totp.ts';
import { deliverPush, savePushSubscription, vapidKeys } from './web-push.ts';
import { queuePush } from './push-store.ts';

const SEALED = /^enc:v1:/;
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const p256dh = Buffer.alloc(65, 7).toString('base64url');
const auth = Buffer.alloc(16, 9).toString('base64url');

const stored = (ctx: ReturnType<typeof testCtx>, sql: string): string =>
  ctx.db.prepare(sql).pluck().get() as string;

describe('the TOTP secret', () => {
  it('is not the base32 secret in the database once the setup is confirmed, and still signs in', () => {
    const ctx = testCtx();
    const user = addUser(ctx, 'Pilot');
    const { secret } = beginSetup(ctx, user);
    const code = hotp(unbase32(secret)!, stepOf(ctx.now()));
    confirmSetup(ctx, user, code);
    const column = stored(ctx, 'SELECT secret FROM totp');
    expect(column).toMatch(SEALED);
    expect(column).not.toContain(secret);
    expect(hasAuthenticator(ctx, user.id)).toBe(true);
    ctx.clock.t += 30_000;
    expect(
      takeAppCode(ctx, user.id, hotp(unbase32(secret)!, stepOf(ctx.now()))),
    ).toBe(true);
  });

  it('is sealed from the first moment of the setup, not only when confirmed', () => {
    const ctx = testCtx();
    const user = addUser(ctx, 'Pilot');
    const { secret } = beginSetup(ctx, user);
    expect(stored(ctx, 'SELECT secret FROM totp')).toMatch(SEALED);
    expect(stored(ctx, 'SELECT secret FROM totp')).not.toContain(secret);
  });
});

describe('the VAPID private key', () => {
  it('is sealed in the database and read back plain, the same each time', () => {
    const ctx = testCtx();
    const first = vapidKeys(ctx);
    const column = stored(ctx, 'SELECT private_key FROM push_keys');
    expect(column).toMatch(SEALED);
    expect(column).not.toContain(first.privateKey);
    expect(vapidKeys(ctx)).toEqual(first);
  });
});

describe('the auth secret of a push device', () => {
  it('is sealed in the database and handed to the push service plain', async () => {
    const ctx = testCtx();
    const user = addUser(ctx, 'Pilot');
    savePushSubscription(ctx, user.id, {
      endpoint: ENDPOINT,
      keys: { p256dh, auth },
    });
    expect(stored(ctx, 'SELECT auth FROM push_subscriptions')).toMatch(SEALED);
    expect(stored(ctx, 'SELECT p256dh FROM push_subscriptions')).toBe(p256dh);
    queuePush(ctx, user.id, {
      kind: 'fleet',
      topic: 'fleet',
      key: 'k',
      due: ctx.now(),
    });
    const sent: { auth: string }[] = [];
    await deliverPush(ctx, async (job) => void sent.push(job));
    expect(sent.map((s) => s.auth)).toEqual([auth]);
  });
});

describe('what an older server stored plain', () => {
  it('is sealed at the start, once, and works as before', () => {
    const ctx = testCtx();
    const user = addUser(ctx, 'Pilot');
    const secret = 'JBSWY3DPEHPK3PXP';
    ctx.db
      .prepare(
        'INSERT INTO totp (user_id, secret, confirmed, created) VALUES (?, ?, 1, 0)',
      )
      .run(user.id, secret);
    ctx.db
      .prepare('INSERT INTO push_keys VALUES (1, ?, ?)')
      .run('pub', 'private');
    ctx.db
      .prepare(
        'INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)',
      )
      .run(ENDPOINT, user.id, p256dh, auth);
    // Plain values are read as they are until they are sealed.
    expect(vapidKeys(ctx)).toEqual({ publicKey: 'pub', privateKey: 'private' });
    expect(sealStoredSecrets(ctx)).toBe(3);
    for (const sql of [
      'SELECT secret FROM totp',
      'SELECT private_key FROM push_keys',
      'SELECT auth FROM push_subscriptions',
    ])
      expect(stored(ctx, sql), sql).toMatch(SEALED);
    const sealed = stored(ctx, 'SELECT secret FROM totp');
    expect(sealStoredSecrets(ctx)).toBe(0);
    expect(stored(ctx, 'SELECT secret FROM totp')).toBe(sealed);
    expect(vapidKeys(ctx)).toEqual({ publicKey: 'pub', privateKey: 'private' });
    ctx.clock.t = 60_000_000;
    expect(
      takeAppCode(ctx, user.id, hotp(unbase32(secret)!, stepOf(ctx.now()))),
    ).toBe(true);
  });
});

describe('the data key against what is stored (#620, review of #632)', () => {
  const other = createVault(Buffer.alloc(32, 9));
  /** A context that reads with the key of the tests, whatever sealed the rows. */
  const withRows = () => {
    const ctx = testCtx();
    const a = addUser(ctx, 'Anna');
    const b = addUser(ctx, 'Bert');
    return { ctx, a, b };
  };
  const totp = (ctx: ReturnType<typeof testCtx>, uid: string, sealed: string) =>
    ctx.db
      .prepare(
        'INSERT INTO totp (user_id, secret, confirmed, created) VALUES (?, ?, 1, 0)',
      )
      .run(uid, sealed);

  it('finds nothing wrong where every sealed value opens, and where nothing is sealed yet', () => {
    const { ctx, a } = withRows();
    expect(checkStoredSecrets(ctx)).toBeNull();
    totp(ctx, a.id, ctx.vault.seal('JBSWY3DPEHPK3PXP', `totp:${a.id}`));
    ctx.db
      .prepare('INSERT INTO push_keys VALUES (1, ?, ?)')
      .run('pub', ctx.vault.seal('k', 'push_keys:1'));
    expect(checkStoredSecrets(ctx)).toBeNull();
    // A plain value is not sealed yet and is no failure.
    totp(ctx, 'u_Bert', 'JBSWY3DPEHPK3PXP');
    expect(checkStoredSecrets(ctx)).toBeNull();
  });

  /** One more row, sealed under another key, comes last in its table. */
  const SPOILERS = {
    totp: (ctx: ReturnType<typeof testCtx>, uid: string) => {
      totp(ctx, uid, other.seal('x', `totp:${uid}`));
      return `totp:${uid}`;
    },
    push_keys: (ctx: ReturnType<typeof testCtx>) => {
      ctx.db
        .prepare('UPDATE push_keys SET private_key = ?')
        .run(other.seal('k', 'push_keys:1'));
      return 'push_keys:1';
    },
    push_subscriptions: (ctx: ReturnType<typeof testCtx>, uid: string) => {
      const endpoint = 'https://fcm.googleapis.com/fcm/send/zzz';
      ctx.db
        .prepare(
          'INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)',
        )
        .run(
          endpoint,
          uid,
          p256dh,
          other.seal(auth, `push_subscriptions:${endpoint}`),
        );
      return `push_subscriptions:${endpoint}`;
    },
  };

  it.each(Object.keys(SPOILERS) as (keyof typeof SPOILERS)[])(
    'checks every sealed value of the three places, not only the first row (%s)',
    (bad) => {
      const { ctx, a, b } = withRows();
      totp(ctx, a.id, ctx.vault.seal('x', `totp:${a.id}`));
      ctx.db
        .prepare('INSERT INTO push_keys VALUES (1, ?, ?)')
        .run('pub', ctx.vault.seal('k', 'push_keys:1'));
      ctx.db
        .prepare(
          'INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)',
        )
        .run(
          ENDPOINT,
          a.id,
          p256dh,
          ctx.vault.seal(auth, `push_subscriptions:${ENDPOINT}`),
        );
      expect(checkStoredSecrets(ctx)).toBeNull();
      const place = SPOILERS[bad](ctx, b.id);
      expect(checkStoredSecrets(ctx)).toBe(place);
    },
  );

  it('does not seal the plain values of a database whose key does not fit', () => {
    const { ctx, a, b } = withRows();
    totp(ctx, a.id, 'JBSWY3DPEHPK3PXP');
    totp(ctx, b.id, other.seal('x', `totp:${b.id}`));
    expect(checkStoredSecrets(ctx)).not.toBeNull();
    expect(
      stored(ctx, `SELECT secret FROM totp WHERE user_id = '${a.id}'`),
    ).toBe('JBSWY3DPEHPK3PXP');
  });
});
