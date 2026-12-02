// The security findings of #619 over HTTP: the mail of a lock, the app of an
// admin, the lifetime of a session without „angemeldet bleiben“ and a passkey
// that is removed only with the password.
import { describe, expect, it } from 'vitest';
import type { Mail } from '../mail.ts';
import { addPlanet, addUser } from '../test-helpers.ts';
import { asAdmin, start } from '../../test/http.ts';

const tick = () => new Promise((r) => setImmediate(r));
const DAY = 86_400_000;
const HOUR = 3_600_000;

describe('#619 1: the account owner learns of a lock by mail', () => {
  it('mails once, when the tenth wrong code locks the account, and signs in no more', async () => {
    const mails: Mail[] = [];
    const s = await start({
      cfg: { emailLoginCodes: true },
      mailer: async (m) => void mails.push(m),
    });
    addUser(s.ctx, 'Anna');
    addPlanet(s.ctx, 'u_Anna');
    const login = () =>
      s.call('POST', '/api/login', { name: 'Anna', password: 'secret1' });
    for (let round = 0; round < 2; round++) {
      expect((await login()).json).toEqual({ code: true });
      for (let i = 0; i < 5; i++)
        await s.call('POST', '/api/login/code', { code: '123456' });
      await tick();
    }
    // Two sign-in codes, and the notice of the tenth wrong code.
    expect(mails).toHaveLength(3);
    expect(mails[2]).toMatchObject({
      to: 'anna@example.org',
      subject: 'Anmeldung mit Code gesperrt – Nova Imperium',
    });
    expect(mails[2]!.text).toContain('15 Minuten');
    // The next login is refused with the lock, and mails nothing more.
    const locked =
      'Zu viele falsche Codes – die Anmeldung mit Code ist für 15 Minuten gesperrt.';
    expect((await login()).json).toEqual({ error: locked });
    await tick();
    expect(mails).toHaveLength(3);
  });
});

describe('#619 2: an admin does not reset the app of an admin', () => {
  it('refuses an admin and the admin itself as target, and keeps the app', async () => {
    const s = await asAdmin();
    addUser(s.ctx, 'Other', { admin: true });
    for (const uid of ['u_Other', 'u_Boss'])
      s.ctx.db
        .prepare(
          'INSERT INTO totp (user_id, secret, confirmed, created) VALUES (?, ?, 1, 0)',
        )
        .run(uid, 'JBSWY3DPEHPK3PXP');
    for (const player of ['u_Other', 'u_Boss'])
      expect(
        (await s.call('POST', '/api/admin/totp-reset', { player })).json,
      ).toEqual({
        error: 'Dieses Konto kann nur auf dem Server verwaltet werden.',
      });
    expect(s.ctx.db.prepare('SELECT COUNT(*) AS n FROM totp').get()).toEqual({
      n: 2,
    });
  });
});

describe('#619 3: a session without „angemeldet bleiben“ is short', () => {
  it('lives twelve hours on the server, a remembered one the days of the setting', async () => {
    const s = await start();
    addUser(s.ctx, 'Anna');
    addPlanet(s.ctx, 'u_Anna');
    const expires = (): number =>
      (
        s.ctx.db
          .prepare('SELECT expires FROM sessions ORDER BY expires LIMIT 1')
          .get() as { expires: number }
      ).expires;
    const t = s.ctx.clock.t;
    await s.call('POST', '/api/login', {
      name: 'Anna',
      password: 'secret1',
      remember: false,
    });
    expect(expires()).toBe(t + 12 * HOUR);
    s.ctx.db.prepare('DELETE FROM sessions').run();
    await s.call('POST', '/api/login', { name: 'Anna', password: 'secret1' });
    expect(expires()).toBe(t + s.cfg.sessionDays * DAY);
  });
});

describe('#619 5: a passkey is removed only with the password', () => {
  it('refuses without or with a wrong password and removes with the right one', async () => {
    const s = await start();
    addUser(s.ctx, 'Anna');
    addPlanet(s.ctx, 'u_Anna');
    await s.call('POST', '/api/login', { name: 'Anna', password: 'secret1' });
    s.ctx.db
      .prepare(
        "INSERT INTO passkeys (id, user_id, public_key, counter, created) VALUES ('k', 'u_Anna', x'00', 0, 1)",
      )
      .run();
    const count = () =>
      (
        s.ctx.db.prepare('SELECT COUNT(*) AS n FROM passkeys').get() as {
          n: number;
        }
      ).n;
    for (const body of [{ id: 'k' }, { id: 'k', password: 'wrong' }])
      expect((await s.call('POST', '/api/passkeys/remove', body)).json).toEqual(
        { error: 'Das bisherige Passwort ist falsch.' },
      );
    expect(count()).toBe(1);
    expect(
      (
        await s.call('POST', '/api/passkeys/remove', {
          id: 'k',
          password: 'secret1',
        })
      ).json,
    ).toEqual({ ok: true });
    expect(count()).toBe(0);
  });
});
