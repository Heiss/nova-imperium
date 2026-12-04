// The security findings of #621 (audit of 2026-12-01): the reads of a
// signed-in account have a limit of their own, and a body over the limit is
// answered once with 413 and the connection is closed.
import { describe, expect, it } from 'vitest';
import { addPlanet, addUser } from '../test-helpers.ts';
import { ACTIONS_PER_MINUTE, READS_PER_MINUTE } from './action-limit.ts';
import { start } from '../../test/http.ts';

const LIMITED = 'Zu viele Aktionen in kurzer Zeit. Bitte warte einen Moment.';

async function signedIn() {
  const s = await start();
  for (const name of ['Anna', 'Bert']) {
    addUser(s.ctx, name);
    addPlanet(s.ctx, `u_${name}`);
  }
  await s.call('POST', '/api/login', { name: 'Anna', password: 'secret1' });
  return s;
}

describe('#621 1: the reads of an account are limited', () => {
  it('refuses the read above the limit, whatever read it is, and counts no action for it', async () => {
    const s = await signedIn();
    expect(READS_PER_MINUTE).toBe(120);
    for (let i = 0; i < READS_PER_MINUTE; i++)
      expect((await s.call('GET', '/api/state')).status, `${i}`).toBe(200);
    const refused = { status: 400, json: { error: LIMITED } };
    expect(await s.call('GET', '/api/state')).toMatchObject(refused);
    // The same counter holds the other reads of the account.
    for (const [method, url] of [
      ['GET', '/api/news'],
      ['POST', '/api/activity'],
      ['POST', '/api/passkeys/list'],
    ] as const)
      expect(
        await s.call(method, url, method === 'POST' ? {} : undefined),
        url,
      ).toMatchObject(refused);
    // Actions have their own counter: the reads did not use it up.
    const action = await s.call('POST', '/api/action', {
      type: 'rename',
      name: 'Neu',
    });
    expect(action.json).not.toEqual({ error: LIMITED });
    expect(ACTIONS_PER_MINUTE).toBe(120);
    // A minute later the account reads again.
    s.ctx.clock.t += 60_000;
    expect((await s.call('GET', '/api/state')).status).toBe(200);
  });

  it('counts per account', async () => {
    const s = await signedIn();
    for (let i = 0; i <= READS_PER_MINUTE; i++)
      await s.call('GET', '/api/state');
    expect((await s.call('GET', '/api/state')).status).toBe(400);
    await s.call('POST', '/api/logout', {});
    await s.call('POST', '/api/login', { name: 'Bert', password: 'secret1' });
    expect((await s.call('GET', '/api/state')).status).toBe(200);
  });
});

describe('#621 2: an oversized body is cut off', () => {
  it('answers 413 once and closes the connection', async () => {
    const s = await start();
    const res = await s.call('POST', '/api/login', 'x'.repeat(1_000_000));
    expect(res.status).toBe(413);
    expect(res.json).toEqual({ error: 'Anfrage zu groß.' });
    expect(res.headers.get('connection')).toBe('close');
    expect(res.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps 400 for a body that is broken but small', async () => {
    const s = await start();
    expect((await s.call('POST', '/api/login', '{broken')).status).toBe(400);
  });
});
