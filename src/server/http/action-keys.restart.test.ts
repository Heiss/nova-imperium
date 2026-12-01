// A repeated action runs once also over a restart of the server (#551,
// owner, 2026-12-01): the outcome of an action key is stored in the table
// `action_keys`, so a new server on the same database answers a repeat of
// the key with the first outcome and runs nothing twice.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Db } from '../db/database.ts';
import { addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { start } from '../../test/http.ts';
import { STORED_MS } from './action-keys.ts';

const KEY = 'idempotency-key';
const T0 = 1_000_000;

let dirs: string[] = [];
const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

/** A database in a file, so that a second connection is a restart. */
function file(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nova-keys-'));
  dirs.push(dir);
  return path.join(dir, 'game.db');
}

/** A server on the database in `db` at `t`, with Anna signed in. */
async function server(db: string, t: number, first = false) {
  const conn = openDatabase(db);
  opened.push(conn);
  const ctx = testCtx(t, 42, conn);
  if (first) {
    addUser(ctx, 'Anna');
    addPlanet(ctx, 'u_Anna', { res: { m: 10_000, c: 10_000, d: 10_000 } });
  }
  const s = await start({ ctx });
  const login = await s.call('POST', '/api/login', {
    name: 'anna',
    password: 'secret1',
  });
  expect(login.status).toBe(200);
  return s;
}

/** The audit entries of an action. */
const audits = (s: Awaited<ReturnType<typeof server>>, action: string) =>
  (
    s.ctx.db
      .prepare('SELECT outcome FROM audit_events WHERE action = ?')
      .all(action) as { outcome: string }[]
  ).map((r) => r.outcome);

const build = (s: Awaited<ReturnType<typeof server>>, key: string) =>
  s.call(
    'POST',
    '/api/action',
    { type: 'build', key: 'metal' },
    { [KEY]: key },
  );

describe('an action key over a restart (#551)', () => {
  it('answers the repeat with the first outcome on a new server, and runs nothing twice', async () => {
    const db = file();
    const before = await server(db, T0, true);
    const first = await build(before, 'k-build');
    expect(first.status).toBe(200);
    const paid = before.ctx.planets.home('u_Anna')!.res;

    // The server starts again on the same database: its memory is empty.
    const after = await server(db, T0 + 5_000);
    const again = await build(after, 'k-build');
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ ok: true });
    // The answer carries the state of now, as a repeat in memory does.
    expect(
      (again.json as { state: { planet: { bq: unknown } } }).state.planet.bq,
    ).toMatchObject({ key: 'metal', lvl: 1 });
    expect(after.ctx.planets.home('u_Anna')!.res).toEqual(paid);
    expect(audits(after, 'build')).toEqual(['ok']);
  });

  it('answers a refusal again as the refusal, without running it again', async () => {
    const db = file();
    const before = await server(db, T0, true);
    const refused = await before.call(
      'POST',
      '/api/action',
      { type: 'build', key: 'nothing' },
      { [KEY]: 'k-no' },
    );
    expect(refused.status).toBe(400);
    const after = await server(db, T0 + 5_000);
    const again = await after.call(
      'POST',
      '/api/action',
      { type: 'build', key: 'nothing' },
      { [KEY]: 'k-no' },
    );
    expect(again.status).toBe(400);
    expect(again.json).toEqual(refused.json);
    expect(audits(after, 'build')).toEqual([audits(before, 'build')[0]]);
  });

  it('runs the key again once its 10 minutes are over, and the hourly sweep drops it', async () => {
    const db = file();
    const before = await server(db, T0, true);
    await build(before, 'k-late');
    const after = await server(db, T0 + STORED_MS + 1);
    await build(after, 'k-late');
    expect(audits(after, 'build')).toHaveLength(2);
    const rows = () =>
      (
        after.ctx.db.prepare('SELECT COUNT(*) AS n FROM action_keys').get() as {
          n: number;
        }
      ).n;
    expect(rows()).toBe(1);
    after.ctx.clock.t += STORED_MS + 1;
    after.app.sweep();
    expect(rows()).toBe(0);
  });
});

describe('an admin write over a restart (#551 Q3, owner, 2026-12-01)', () => {
  /** A server on the database in `db` at `t`, with the admin Boss signed in. */
  async function adminServer(db: string, t: number, first = false) {
    const conn = openDatabase(db);
    opened.push(conn);
    const ctx = testCtx(t, 42, conn);
    if (first) {
      addUser(ctx, 'Boss', { admin: true });
      addUser(ctx, 'Anna');
    }
    const s = await start({ ctx });
    const login = await s.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    expect(login.status).toBe(200);
    return s;
  }

  const announce = (s: Awaited<ReturnType<typeof adminServer>>, key: string) =>
    s.call(
      'POST',
      '/api/admin/announce',
      { message: 'Wartung heute Abend.' },
      { [KEY]: key },
    );

  const messages = (s: Awaited<ReturnType<typeof adminServer>>) =>
    s.ctx.db
      .prepare("SELECT COUNT(*) FROM reports WHERE title LIKE '%Server%'")
      .pluck()
      .get() as number;

  it('sends a server message once, also when the repeat comes to a new server', async () => {
    const db = file();
    const before = await adminServer(db, T0, true);
    const first = await announce(before, 'k-announce');
    expect(first.status).toBe(200);
    const sent = messages(before);
    expect(sent).toBeGreaterThan(0);
    const after = await adminServer(db, T0 + 5_000);
    const again = await announce(after, 'k-announce');
    expect(again.json).toEqual(first.json);
    expect(messages(after)).toBe(sent);
    expect(audits(after, 'announce')).toEqual(['ok']);
  });

  it('keeps the refusal note of an admin write and stores its refusal', async () => {
    const db = file();
    const before = await adminServer(db, T0, true);
    const refused = await before.call(
      'POST',
      '/api/admin/totp-reset',
      { player: 'u_Nobody' },
      { [KEY]: 'k-reset' },
    );
    expect(refused.json).toEqual({ error: 'Spieler nicht gefunden.' });
    expect(audits(before, 'totpReset')).toEqual(['rejected']);
    const after = await adminServer(db, T0 + 5_000);
    const again = await after.call(
      'POST',
      '/api/admin/totp-reset',
      { player: 'u_Nobody' },
      { [KEY]: 'k-reset' },
    );
    expect(again.json).toEqual({ error: 'Spieler nicht gefunden.' });
    // The repeat ran nothing: no second note.
    expect(audits(after, 'totpReset')).toEqual(['rejected']);
  });

  it('rolls the write back with its audit entry when its key cannot be written', async () => {
    const db = file();
    const s = await adminServer(db, T0, true);
    const put = vi.spyOn(s.ctx.actionKeys, 'put').mockImplementation(() => {
      throw new Error('disk full');
    });
    const sent = messages(s);
    const failed = await announce(s, 'k-full');
    expect(failed.status).toBe(500);
    expect(put).toHaveBeenCalledTimes(1);
    // Nothing was sent, and the audit entry says the write failed.
    expect(messages(s)).toBe(sent);
    expect(audits(s, 'announce')).toEqual(['error']);
  });
});
