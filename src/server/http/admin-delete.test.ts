// „Konto löschen“ by the admin (#541): the route, its audit entry and the mail
// to the player; what the deletion removes is tested in delete-account.test.ts.
import { describe, expect, it } from 'vitest';
import type { Mail } from '../mail.ts';
import { addPlanet, addUser } from '../test-helpers.ts';
import { asAdmin, start } from '../../test/http.ts';

const ROUTE = '/api/admin/delete-account';
const ask = { player: 'u_Gone', reason: 'Zweitkonto', name: 'Gone' };

async function admin(mailer?: (m: Mail) => Promise<void>) {
  const logs: string[] = [];
  const s = await asAdmin({ mailer: mailer ?? null, logs });
  addUser(s.ctx, 'Gone');
  addPlanet(s.ctx, 'u_Gone', { p: 7 });
  const audit = () =>
    s.ctx.db
      .prepare(
        "SELECT category, action, actor, target, outcome, detail FROM audit_events WHERE action = 'deleteAccount' ORDER BY id",
      )
      .all();
  return { ...s, logs, audit };
}

describe('the deletion of an account by the admin (#541)', () => {
  it('deletes, writes the entry with the reason, without name or address, and mails the player', async () => {
    const mails: Mail[] = [];
    const s = await admin(async (m) => void mails.push(m));
    const res = await s.call('POST', ROUTE, ask);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      ok: true,
      mailed: true,
      msg: 'Konto von Gone gelöscht; die Mail an den Spieler ist gesendet.',
    });
    expect((res.json as { state: object }).state).toBeTypeOf('object');
    expect(s.ctx.players.get('u_Gone')).toBeNull();
    expect(mails).toEqual([
      {
        to: 'gone@example.org',
        subject: 'Dein Konto bei Nova Imperium wurde gelöscht',
        text: 'Dein Konto bei Nova Imperium wurde von der Spielleitung gelöscht. Grund: Zweitkonto.',
      },
    ]);
    expect(s.audit()).toEqual([
      {
        category: 'admin.write',
        action: 'deleteAccount',
        actor: 'u_Boss',
        target: 'u_Gone',
        outcome: 'ok',
        detail: '{"reason":"Zweitkonto"}',
      },
    ]);
  });

  it('records a refusal and keeps the account', async () => {
    const s = await admin();
    const res = await s.call('POST', ROUTE, { ...ask, name: 'Falsch' });
    expect(res.json).toEqual({
      error: 'Der eingegebene Name stimmt nicht mit dem Spieler überein.',
    });
    expect(s.ctx.players.get('u_Gone')).not.toBeNull();
    expect(s.audit()).toEqual([
      expect.objectContaining({ target: 'u_Gone', outcome: 'rejected' }),
    ]);
  });

  it('tells the admin when no mail went out: no SMTP, a failed mail, no address', async () => {
    const quiet = await admin();
    expect((await quiet.call('POST', ROUTE, ask)).json).toMatchObject({
      ok: true,
      mailed: false,
      msg: 'Konto von Gone gelöscht; die Mail an den Spieler konnte nicht gesendet werden.',
    });
    expect(quiet.ctx.players.get('u_Gone')).toBeNull();

    const down = await admin(() => Promise.reject(new Error('smtp down')));
    expect((await down.call('POST', ROUTE, ask)).json).toMatchObject({
      ok: true,
      mailed: false,
    });
    expect(down.ctx.players.get('u_Gone')).toBeNull();
    expect(down.logs).toContain('Account deletion mail failed');

    const mails: Mail[] = [];
    const none = await admin(async (m) => void mails.push(m));
    none.ctx.db
      .prepare("UPDATE users SET email = NULL WHERE id = 'u_Gone'")
      .run();
    expect((await none.call('POST', ROUTE, ask)).json).toMatchObject({
      mailed: false,
    });
    expect(mails).toEqual([]);
  });

  it('is for admins only', async () => {
    const s = await start();
    addUser(s.ctx, 'Anna');
    addPlanet(s.ctx, 'u_Anna');
    addUser(s.ctx, 'Gone');
    await s.call('POST', '/api/login', { name: 'Anna', password: 'secret1' });
    const res = await s.call('POST', ROUTE, ask);
    expect(res.status).toBe(400);
    expect(res.json).toEqual({ error: 'Nur der Admin darf das.' });
    expect(s.ctx.players.get('u_Gone')).not.toBeNull();
  });
});
