// „Konto löschen“ by the admin (#541): the route, its audit entry and the mail
// to the player; what the deletion removes is tested in delete-account.test.ts.
import { describe, expect, it, vi } from 'vitest';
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
  it('deletes, writes the entry with the reason and the name, without the address, and mails the player', async () => {
    const mails: Mail[] = [];
    const s = await admin(async (m) => void mails.push(m));
    const res = await s.call('POST', ROUTE, ask);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      ok: true,
      mail: 'sent',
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
        detail: '{"reason":"Zweitkonto","name":"Gone"}',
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

  it('queues the mail without SMTP or when it fails, and says so; none without an address', async () => {
    const queued = () =>
      quiet.ctx.db
        .prepare('SELECT recipient, subject, purpose FROM mail_queue')
        .all();
    const quiet = await admin();
    expect((await quiet.call('POST', ROUTE, ask)).json).toMatchObject({
      ok: true,
      mail: 'queued',
      msg: 'Konto von Gone gelöscht; die Mail an den Spieler wird später noch einmal versucht.',
    });
    expect(quiet.ctx.players.get('u_Gone')).toBeNull();
    expect(queued()).toEqual([
      {
        recipient: 'gone@example.org',
        subject: 'Dein Konto bei Nova Imperium wurde gelöscht',
        purpose: 'deleteAccount',
      },
    ]);

    const down = await admin(() => Promise.reject(new Error('smtp down')));
    expect((await down.call('POST', ROUTE, ask)).json).toMatchObject({
      ok: true,
      mail: 'queued',
    });
    expect(down.ctx.players.get('u_Gone')).toBeNull();
    expect(down.logs).toContain('Account deletion mail failed');
    expect(
      down.ctx.db.prepare('SELECT COUNT(*) FROM mail_queue').pluck().get(),
    ).toBe(1);

    const mails: Mail[] = [];
    const none = await admin(async (m) => void mails.push(m));
    none.ctx.db
      .prepare("UPDATE users SET email = NULL WHERE id = 'u_Gone'")
      .run();
    expect((await none.call('POST', ROUTE, ask)).json).toMatchObject({
      mail: 'none',
      msg: 'Konto von Gone gelöscht; das Konto hatte keine Mail-Adresse.',
    });
    expect(mails).toEqual([]);
    expect(
      none.ctx.db.prepare('SELECT COUNT(*) FROM mail_queue').pluck().get(),
    ).toBe(0);
  });

  it('sends a queued mail with the sweep once the mail works again', async () => {
    let up = false;
    const mails: Mail[] = [];
    const s = await admin(async (m) => {
      if (!up) throw new Error('down');
      mails.push(m);
    });
    await s.call('POST', ROUTE, ask);
    up = true;
    s.app.sweep();
    await vi.waitFor(() => expect(mails).toHaveLength(1));
    expect(mails[0]!.to).toBe('gone@example.org');
    await vi.waitFor(() =>
      expect(
        s.ctx.db
          .prepare(
            "SELECT category, outcome FROM audit_events WHERE action = 'deleteAccountMail'",
          )
          .all(),
      ).toEqual([{ category: 'system', outcome: 'ok' }]),
    );
  });

  it('writes a failure of the mail queue into the error log', async () => {
    const s = await admin(async () => undefined);
    s.ctx.db.exec('DROP TABLE mail_queue');
    s.app.sweep();
    await vi.waitFor(() =>
      expect(
        s.ctx.db
          .prepare(
            "SELECT kind, action FROM error_events WHERE action = 'mailQueue'",
          )
          .all(),
      ).toEqual([{ kind: 'server', action: 'mailQueue' }]),
    );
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
