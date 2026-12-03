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
import { addMoon } from '../game/moons.ts';
import { start } from '../../test/http.ts';
import { MAX_OUTCOME, STORED_MS } from './action-keys.ts';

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

describe('a paid action that answers data over a restart (#551, review of #557)', () => {
  const MOON = 'm1_5_4';

  /** Anna's moon with a phalanx and Bert in range, on the database `db`. */
  async function scanServer(db: string, t: number, first = false) {
    const conn = openDatabase(db);
    opened.push(conn);
    const ctx = testCtx(t, 42, conn);
    if (first) {
      addUser(ctx, 'Anna');
      const home = addPlanet(ctx, 'u_Anna', { g: 1, s: 5, p: 4 });
      const moon = addMoon(ctx, home, 10, ctx.now());
      ctx.planets.save({
        ...moon,
        b: { moonbase: 1, phalanx: 2 },
        res: { m: 100, c: 200, d: 12_000 },
      });
      addUser(ctx, 'Bert');
      addPlanet(ctx, 'u_Bert', { g: 1, s: 7, p: 7 });
    }
    const s = await start({ ctx });
    await s.call('POST', '/api/login', { name: 'anna', password: 'secret1' });
    return s;
  }

  const scan = (s: Awaited<ReturnType<typeof scanServer>>, key: string) =>
    s.call(
      'POST',
      '/api/action',
      { type: 'scan', planet: MOON, target: 'p1_7_7' },
      { [KEY]: key },
    );

  const promethium = (s: Awaited<ReturnType<typeof scanServer>>): number =>
    s.ctx.planets.get(MOON)!.res.d;

  it('charges the scan once and answers the repeat with the same scan, also on a new server', async () => {
    const db = file();
    const before = await scanServer(db, T0, true);
    const first = await scan(before, 'k-scan');
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ data: { scan: { target: 'p1_7_7' } } });
    const left = promethium(before);
    expect(left).toBeLessThan(12_000);

    const after = await scanServer(db, T0 + 5_000);
    const again = await scan(after, 'k-scan');
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ data: first.json!.data });
    expect(promethium(after)).toBe(left);
  });

  it('answers without the data, and still charges once, when the scan is too long to keep', async () => {
    const db = file();
    const before = await scanServer(db, T0, true);
    // Many flights to the target make the answer longer than the table keeps.
    for (let i = 0; i < 40; i++)
      before.ctx.fleets.save({
        id: `fx${i}`,
        owner: 'u_Bert',
        from: 'p1_7_7',
        fromC: { g: 1, s: 7, p: 7 },
        to: 'p1_7_7',
        toC: { g: 1, s: 7, p: 7 },
        mission: 'attack',
        ships: { lc: 10 },
        cargo: { m: 0, c: 0, d: 0 },
        dep: T0,
        arr: T0 + 1_000_000 + i,
        ret: T0 + 2_000_000,
        state: 'out',
        recalled: false,
        fuel: 0,
      });
    const first = await scan(before, 'k-long');
    expect(JSON.stringify(first.json).length).toBeGreaterThan(MAX_OUTCOME);
    const left = promethium(before);
    const after = await scanServer(db, T0 + 5_000);
    const again = await scan(after, 'k-long');
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ ok: true });
    expect(again.json).not.toHaveProperty('data');
    expect(promethium(after)).toBe(left);
  });
});

describe('the admin switch „Automatisierung prüfen“ over a restart (#551 Q3, review of #557)', () => {
  it('switches once and answers the repeat with the first answer on a new server', async () => {
    const db = file();
    const conn = openDatabase(db);
    opened.push(conn);
    const ctx = testCtx(T0, 42, conn);
    addUser(ctx, 'Boss', { admin: true });
    addUser(ctx, 'Anna');
    const before = await start({ ctx });
    await before.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    const send = (s: typeof before, key: string) =>
      s.call(
        'POST',
        '/api/admin/bot-check',
        { player: 'u_Anna', stage: 1 },
        { [KEY]: key },
      );
    const first = await send(before, 'k-bot');
    expect(first.status).toBe(200);
    const entries = (c: typeof ctx): number =>
      c.db
        .prepare("SELECT COUNT(*) FROM audit_events WHERE action = 'botCheck'")
        .pluck()
        .get() as number;
    expect(entries(ctx)).toBe(1);

    const conn2 = openDatabase(db);
    opened.push(conn2);
    const ctx2 = testCtx(T0 + 5_000, 42, conn2);
    const after = await start({ ctx: ctx2 });
    await after.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    const again = await send(after, 'k-bot');
    expect(again.json).toEqual(first.json);
    expect(entries(ctx2)).toBe(1);
  });
});

describe('an invitation over a restart (#551 Q32 [V])', () => {
  /** A server on the database in `database` at `moment`, with the admin Boss signed in; its mails go to `mails`. */
  async function adminServer(
    database: string,
    moment: number,
    mails: string[],
    first = false,
  ) {
    const conn = openDatabase(database);
    opened.push(conn);
    const context = testCtx(moment, 42, conn);
    if (first) addUser(context, 'Boss', { admin: true });
    // The ids of the test context start again at 1 after a restart; the real
    // server draws them at random.
    for (let skipped = 0; skipped < moment % 1000; skipped++) context.id();
    const server = await start({
      ['ctx']: context,
      mailer: async (mail) => {
        mails.push(mail.to);
      },
    });
    const login = await server.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    expect(login.status).toBe(200);
    return server;
  }

  const invite = (
    server: Awaited<ReturnType<typeof adminServer>>,
    idempotency: string,
  ) =>
    server.call(
      'POST',
      '/api/admin/invite',
      { email: 'neu@example.org' },
      { [KEY]: idempotency },
    );

  const invitations = (server: Awaited<ReturnType<typeof adminServer>>) =>
    server.ctx.db.prepare('SELECT COUNT(*) FROM invitations').pluck().get();

  it('makes no second invitation and sends no second mail on a new server, and the stored outcome has no link', async () => {
    const database = file();
    const mails: string[] = [];
    const before = await adminServer(database, T0, mails, true);
    const first = await invite(before, 'k-invite');
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ ok: true, mailed: true });
    const link = (first.json as { link: string }).link;
    expect(mails).toEqual(['neu@example.org']);

    // The server starts again on the same database: its memory is empty.
    const after = await adminServer(database, T0 + 5_000, mails);
    const again = await invite(after, 'k-invite');
    expect(again.status).toBe(200);
    // The words of the first answer, and no link: the table does not keep one.
    expect(again.json).toMatchObject({
      ok: true,
      msg: (first.json as { msg: string }).msg,
      mailed: true,
    });
    expect(again.json).not.toHaveProperty('link');
    expect(mails).toEqual(['neu@example.org']);
    expect(invitations(after)).toBe(1);
    // The first invitation is still the open one: its link works.
    const token = new URL(link).hash.replace('#invite=', '');
    const rows = after.ctx.db
      .prepare('SELECT outcome FROM action_keys')
      .all() as { outcome: string }[];
    expect(rows).toHaveLength(1);
    const stored = JSON.parse(rows[0]!.outcome) as { reply: { json: object } };
    expect(stored.reply.json).toEqual({
      ok: true,
      msg: (first.json as { msg: string }).msg,
      mailed: true,
      state: null,
    });
    expect(rows[0]!.outcome).not.toContain(token);
    expect(
      after.ctx.db
        .prepare('SELECT COUNT(*) FROM invitations WHERE revoked_at IS NULL')
        .pluck()
        .get(),
    ).toBe(1);
  });

  it('keeps an invitation that was not mailed in memory only: its link is the only place of it', async () => {
    const database = file();
    const conn = openDatabase(database);
    opened.push(conn);
    const context = testCtx(T0, 42, conn);
    addUser(context, 'Boss', { admin: true });
    // No mailer: the link is what the admin has to pass on.
    const server = await start({ ['ctx']: context });
    await server.call('POST', '/api/login', {
      name: 'boss',
      password: 'secret1',
    });
    const first = await invite(server, 'k-nomail');
    expect(first.json).toMatchObject({ ok: true, mailed: false });
    expect(first.json).toHaveProperty('link');
    expect(
      context.db.prepare('SELECT COUNT(*) FROM action_keys').pluck().get(),
    ).toBe(0);
  });
});
