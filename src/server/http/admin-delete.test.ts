// „Konto löschen“ by the admin (#541): the route, its audit entry and the mail
// to the player; what the deletion removes is tested in delete-account.test.ts.
import { describe, expect, it, vi } from 'vitest';
import type { Mail } from '../mail.ts';
import { addPlanet, addUser } from '../test-helpers.ts';
import { asAdmin, start } from '../../test/http.ts';

const ROUTE = '/api/admin/delete-account';
const asked = { player: 'u_Gone', reason: 'Zweitkonto', name: 'Gone' };

async function admin(mailer?: (m: Mail) => Promise<void>) {
  const logs: string[] = [];
  const system = await asAdmin({ mailer: mailer ?? null, logs });
  addUser(system.ctx, 'Gone');
  addPlanet(system.ctx, 'u_Gone', { ['p']: 7 });
  const audit = () =>
    system.ctx.db
      .prepare(
        "SELECT category, action, actor, target, outcome, detail FROM audit_events WHERE action = 'deleteAccount' ORDER BY id",
      )
      .all();
  return { ...system, logs, audit };
}

describe('the deletion of an account by the admin (#541)', () => {
  it('deletes, writes the entry with the reason and the name, without the address, and mails the player', async () => {
    const mails: Mail[] = [];
    const system = await admin(async (member) => void mails.push(member));
    const response = await system.call('POST', ROUTE, asked);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({
      ['ok']: true,
      mail: 'sent',
      ['msg']: 'Konto von Gone gelöscht; die Mail an den Spieler ist gesendet.',
    });
    expect((response.json as { state: object }).state).toBeTypeOf('object');
    expect(system.ctx.players.get('u_Gone')).toBeNull();
    expect(mails).toEqual([
      {
        ['to']: 'gone@example.org',
        subject: 'Dein Konto bei Nova Imperium wurde gelöscht',
        text: 'Dein Konto bei Nova Imperium wurde von der Spielleitung gelöscht. Grund: Zweitkonto.',
      },
    ]);
    expect(system.audit()).toEqual([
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
    const system = await admin();
    const response = await system.call('POST', ROUTE, {
      ...asked,
      name: 'Falsch',
    });
    expect(response.json).toEqual({
      error: 'Der eingegebene Name stimmt nicht mit dem Spieler überein.',
    });
    expect(system.ctx.players.get('u_Gone')).not.toBeNull();
    expect(system.audit()).toEqual([
      expect.objectContaining({ target: 'u_Gone', outcome: 'rejected' }),
    ]);
  });

  it('queues the mail without SMTP or when it fails, and says so; none without an address', async () => {
    const queued = () =>
      quiet.ctx.db
        .prepare('SELECT recipient, subject, purpose FROM mail_queue')
        .all();
    const quiet = await admin();
    expect((await quiet.call('POST', ROUTE, asked)).json).toMatchObject({
      ['ok']: true,
      mail: 'queued',
      ['msg']:
        'Konto von Gone gelöscht; die Mail an den Spieler wird später noch einmal versucht.',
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
    expect((await down.call('POST', ROUTE, asked)).json).toMatchObject({
      ['ok']: true,
      mail: 'queued',
    });
    expect(down.ctx.players.get('u_Gone')).toBeNull();
    expect(down.logs).toContain('Account deletion mail failed');
    expect(
      down.ctx.db.prepare('SELECT COUNT(*) FROM mail_queue').pluck().get(),
    ).toBe(1);

    const mails: Mail[] = [];
    const none = await admin(async (member) => void mails.push(member));
    none.ctx.db
      .prepare("UPDATE users SET email = NULL WHERE id = 'u_Gone'")
      .run();
    expect((await none.call('POST', ROUTE, asked)).json).toMatchObject({
      mail: 'none',
      ['msg']: 'Konto von Gone gelöscht; das Konto hatte keine Mail-Adresse.',
    });
    expect(mails).toEqual([]);
    expect(
      none.ctx.db.prepare('SELECT COUNT(*) FROM mail_queue').pluck().get(),
    ).toBe(0);
  });

  it('sends a queued mail with the sweep once the mail works again', async () => {
    let upgrade = false;
    const mails: Mail[] = [];
    const system = await admin(async (member) => {
      if (!upgrade) throw new Error('down');
      mails.push(member);
    });
    await system.call('POST', ROUTE, asked);
    upgrade = true;
    system.app.sweep();
    await vi.waitFor(() => expect(mails).toHaveLength(1));
    expect(mails[0]!.to).toBe('gone@example.org');
    await vi.waitFor(() =>
      expect(
        system.ctx.db
          .prepare(
            "SELECT category, outcome FROM audit_events WHERE action = 'deleteAccountMail'",
          )
          .all(),
      ).toEqual([{ category: 'system', outcome: 'ok' }]),
    );
  });

  it('writes a failure of the mail queue into the error log', async () => {
    const system = await admin(async () => undefined);
    system.ctx.db.exec('DROP TABLE mail_queue');
    system.app.sweep();
    await vi.waitFor(() =>
      expect(
        system.ctx.db
          .prepare(
            "SELECT kind, action FROM error_events WHERE action = 'mailQueue'",
          )
          .all(),
      ).toEqual([{ kind: 'server', action: 'mailQueue' }]),
    );
  });

  it('is for admins only', async () => {
    const system = await start();
    addUser(system.ctx, 'Anna');
    addPlanet(system.ctx, 'u_Anna');
    addUser(system.ctx, 'Gone');
    await system.call('POST', '/api/login', {
      name: 'Anna',
      password: 'secret1',
    });
    const response = await system.call('POST', ROUTE, asked);
    expect(response.status).toBe(400);
    expect(response.json).toEqual({ error: 'Nur der Admin darf das.' });
    expect(system.ctx.players.get('u_Gone')).not.toBeNull();
  });
});
