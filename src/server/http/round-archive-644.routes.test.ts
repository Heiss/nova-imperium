// #644 (guard, not a fix): the E2E "the admin refreshes the preview of the
// running round" (round-archive.spec.ts) waits for the first /api/state of
// the admin that names a player who registered after the new round started
// and while a report preview is open. This pins the server half of that wait:
// the very next state names the new account, the open preview does not.
import { describe, expect, it } from 'vitest';
import { createInvitation } from '../auth.ts';
import { asAdmin } from '../../test/http.ts';

describe('#644 the state of the admin names a player who joins a running round', () => {
  it('names the new account in the next /api/state, with a report preview open', async () => {
    const s = await asAdmin();
    const { call, ctx, cfg } = s;
    expect(
      (await call('POST', '/api/action', { type: 'reset' })).json,
    ).toMatchObject({ ok: true });

    // The preview of the running round is open (view H).
    const rounds = (await call('POST', '/api/action', { type: 'roundArchive' }))
      .json as { data: { rounds: { number: number }[] } };
    const running = Math.max(...rounds.data.rounds.map((r) => r.number));
    const opened = (
      await call('POST', '/api/action', {
        type: 'roundReport',
        round: running,
      })
    ).json as { ok?: boolean; data?: { report: unknown } };
    expect(opened.data?.report).toBeDefined();

    const players = async (): Promise<string[]> => {
      const state = (await call('GET', '/api/state')).json as {
        players: Record<string, { name: string }>;
      };
      return Object.values(state.players).map((p) => p.name);
    };
    expect(await players()).not.toContain('Nachzuegler');

    // The new account registers (the session of the call is its own now).
    const { link } = createInvitation(ctx, cfg, null, 'neu@example.org');
    const reg = await call('POST', '/api/register', {
      token: link.split('#invite=')[1],
      name: 'Nachzuegler',
      password: 'registration-passphrase',
      planet: 'Welt',
      gal: 1,
    });
    expect(reg.status).toBe(200);
    await call('POST', '/api/login', { name: 'boss', password: 'secret1' });

    // The very next state of the admin names the player.
    expect(await players()).toContain('Nachzuegler');
  });
});
