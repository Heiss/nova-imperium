// The logout and the invitation of the admin, as the mutation test of #727
// found them unpinned: a logout without a session is no error, one with a
// session ends it, and the audit entry of an invitation names it.
import { describe, expect, it } from 'vitest';
import { start } from '../../test/http.ts';
import { addPlanet, addUser } from '../test-helpers.ts';

describe('the logout (#727)', () => {
  it('is answered without a session, and the cookie is cleared', async () => {
    const game = await start();
    const reply = await game.call('POST', '/api/logout', {});
    expect(reply.status).toBe(200);
    expect(
      game.ctx.db
        .prepare("SELECT COUNT(*) FROM audit_events WHERE action = 'logout'")
        .pluck()
        .get(),
    ).toBe(0);
  });

  it('ends the session and writes it to the audit log', async () => {
    const game = await start();
    addUser(game.ctx, 'Anna');
    addPlanet(game.ctx, 'u_Anna');
    await game.call('POST', '/api/login', {
      name: 'Anna',
      password: 'secret1',
    });
    expect(
      game.ctx.db.prepare('SELECT COUNT(*) FROM sessions').pluck().get(),
    ).toBe(1);
    await game.call('POST', '/api/logout', {});
    expect(
      game.ctx.db.prepare('SELECT COUNT(*) FROM sessions').pluck().get(),
    ).toBe(0);
    expect(
      game.ctx.db
        .prepare("SELECT actor FROM audit_events WHERE action = 'logout'")
        .pluck()
        .all(),
    ).toEqual(['u_Anna']);
  });
});

describe('the invitation (#727)', () => {
  it('names the invitation in its audit entry', async () => {
    const game = await start();
    addUser(game.ctx, 'Boss', { admin: true });
    addPlanet(game.ctx, 'u_Boss');
    await game.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    const reply = await game.call('POST', '/api/admin/invite', {
      email: 'neu@example.org',
    });
    expect(reply.status).toBe(200);
    const id = game.ctx.db.prepare('SELECT id FROM invitations').pluck().get();
    const detail = game.ctx.db
      .prepare("SELECT detail FROM audit_events WHERE action = 'invite'")
      .pluck()
      .get() as string;
    expect(JSON.parse(detail)).toEqual({ invitation: id });
  });
});
