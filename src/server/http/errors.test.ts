import { describe, expect, it, vi } from 'vitest';
import { RateLimiter } from './rate-limit.ts';
import { asAdmin, start } from '../../test/http.ts';
import { unzipLines } from '../../test/zip.ts';
import { DAY } from '../audit.ts';
import { addPlanet, addUser } from '../test-helpers.ts';

// The password check is the cost of every login here; the result of the same
// password and salt is computed once (src/test/scrypt-memo.ts).
vi.mock('node:crypto', async (original) =>
  (await import('../../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

const NEWS = { version: '26.11.21', versions: [] };
const BODY = { kind: 'error', message: 'TypeError: x', page: 'fleet' };

async function player(over: Parameters<typeof start>[0] = {}) {
  const s = await start({ news: NEWS, ...over });
  addUser(s.ctx, 'Anna');
  addPlanet(s.ctx, 'u_Anna');
  const login = await s.call('POST', '/api/login', {
    name: 'Anna',
    password: 'secret1',
  });
  expect(login.status).toBe(200);
  return s;
}

const errorRows = (ctx: { db: import('better-sqlite3').Database }) =>
  ctx.db.prepare('SELECT * FROM error_events ORDER BY id').all() as Record<
    string,
    unknown
  >[];

const auditOf = (
  ctx: { db: import('better-sqlite3').Database },
  action: string,
) =>
  ctx.db
    .prepare(
      'SELECT actor, category, outcome, detail FROM audit_events WHERE action = ?',
    )
    .all(action) as Record<string, unknown>[];

describe('browser errors', () => {
  it('records nothing without a session (the login page)', async () => {
    const { ctx, call } = await start();
    const r = await call('POST', '/api/errors', BODY);
    expect(r).toMatchObject({
      status: 401,
      json: { error: 'Bitte einloggen.' },
    });
    expect((await call('POST', '/api/report', { text: 'x' })).status).toBe(401);
    expect(errorRows(ctx)).toEqual([]);
  });

  it('stores no version when neither the browser nor the server has one', async () => {
    const { ctx, call } = await player({ news: undefined });
    await call('POST', '/api/errors', BODY);
    expect(errorRows(ctx)).toMatchObject([{ version: '' }]);
  });

  it('records an error of a signed-in player with the server version', async () => {
    const { ctx, call } = await player();
    expect((await call('POST', '/api/errors', BODY)).json).toEqual({
      ok: true,
    });
    expect(errorRows(ctx)).toMatchObject([
      {
        kind: 'client',
        player: 'u_Anna',
        action: 'error',
        page: 'fleet',
        version: '26.11.21',
        count: 1,
      },
    ]);
    expect((await call('POST', '/api/errors', { kind: 'x' })).json).toEqual({
      error: 'Unbekannte Fehlerart.',
    });
    const foreign = await call('POST', '/api/errors', BODY, {
      origin: 'https://evil.example',
    });
    expect(foreign.status).toBe(403);
    expect(errorRows(ctx)).toMatchObject([{ count: 1 }]);
    await call('POST', '/api/errors', BODY);
    expect(errorRows(ctx)).toMatchObject([{ count: 2 }]);
  });

  it('takes 20 a minute and 200 a day per player; refused ones do not count', async () => {
    const { ctx, call } = await player();
    // The day of the game changes at 00:05 UTC (#517), so the test starts there.
    ctx.clock.t = 10 * DAY + 5 * 60_000;
    const send = async () => (await call('POST', '/api/errors', BODY)).status;
    for (let i = 0; i < 20; i++) expect(await send()).toBe(200);
    const refused = await call('POST', '/api/errors', BODY);
    expect(refused).toMatchObject({
      status: 429,
      json: { error: 'Zu viele Fehlermeldungen.' },
    });
    expect(await send()).toBe(429);
    for (let minute = 1; minute < 10; minute++) {
      ctx.clock.t += 60000;
      for (let i = 0; i < 20; i++) expect(await send()).toBe(200);
    }
    ctx.clock.t += 60000;
    expect(await send()).toBe(429);
    expect(errorRows(ctx)).toMatchObject([{ count: 200 }]);
    ctx.clock.t = 11 * DAY + 5 * 60_000;
    expect(await send()).toBe(200);
  });

  it('counts the limits per player', async () => {
    const { ctx, call, setCookie } = await player();
    for (let i = 0; i < 20; i++) await call('POST', '/api/errors', BODY);
    expect((await call('POST', '/api/errors', BODY)).status).toBe(429);
    setCookie('');
    addUser(ctx, 'Bert');
    await call('POST', '/api/login', { name: 'Bert', password: 'secret1' });
    expect((await call('POST', '/api/errors', BODY)).status).toBe(200);
  });
});

describe('problem reports', () => {
  it('thanks the player and takes 5 an hour; an empty text does not count', async () => {
    const { ctx, call } = await player();
    const report = (text = 'Die Flotte ist weg.') =>
      call('POST', '/api/report', { text, page: 'fleet', source: 'toast' });
    expect((await report('  ')).json).toEqual({
      error: 'Bitte beschreibe kurz, was passiert ist.',
    });
    for (let i = 0; i < 5; i++)
      expect((await report()).json).toEqual({
        ok: true,
        msg: 'Danke, die Meldung ist angekommen.',
      });
    expect((await report()).json).toEqual({
      error: 'Zu viele Meldungen – bitte in einer Stunde nochmal.',
    });
    expect(errorRows(ctx)).toHaveLength(5);
    expect(errorRows(ctx)[0]).toMatchObject({
      kind: 'report',
      player: 'u_Anna',
      action: 'toast',
      page: 'fleet',
      version: '26.11.21',
      report: 'Die Flotte ist weg.',
    });
    ctx.clock.t += 3600000;
    expect((await report()).status).toBe(200);
  });

  it('sweeps all its limit windows with the app', async () => {
    const sweep = vi.spyOn(RateLimiter.prototype, 'sweep');
    const { app } = await player();
    app.sweep();
    // The login limit, the limits of actions (#328) and of reads (#621) per
    // account, the three windows of the error log and the two of the reports
    // of the content security policy (#623).
    expect(sweep).toHaveBeenCalledTimes(8);
    sweep.mockRestore();
  });

  it('forgets old limit windows in the sweep', async () => {
    const { ctx, call, app } = await player();
    for (let i = 0; i < 5; i++)
      await call('POST', '/api/report', { text: 'x' });
    for (let i = 0; i < 20; i++) await call('POST', '/api/errors', BODY);
    ctx.clock.t += DAY;
    app.sweep();
    expect((await call('POST', '/api/report', { text: 'x' })).status).toBe(200);
    expect((await call('POST', '/api/errors', BODY)).status).toBe(200);
  });
});

describe('server errors', () => {
  it('records a 500 with route, request ID, player and version, never the body', async () => {
    const logs: string[] = [];
    const { ctx, call } = await player({ logs });
    vi.spyOn(ctx.admin, 'universe').mockImplementation(() => {
      throw new Error('failed for anna@example.org with password=hunter2');
    });
    const r = await call('POST', '/api/action?x=1', {
      type: 'rename',
      name: 'geheim-body-text',
      password: 'body-password',
    });
    expect(r).toMatchObject({ status: 500, json: { error: 'Serverfehler.' } });
    const requestId = r.headers.get('x-request-id');
    expect(logs).toEqual([`Request failed [${requestId}]`]);
    const [row] = errorRows(ctx);
    expect(row).toMatchObject({
      kind: 'server',
      action: 'POST /api/action',
      request_id: requestId,
      player: 'u_Anna',
      version: '26.11.21',
      message: 'Error: failed for [email] with password=[redacted]',
    });
    const stored = JSON.stringify(errorRows(ctx));
    for (const secret of ['anna@', 'hunter2', 'geheim-body-text', 'body-pass'])
      expect(stored).not.toContain(secret);
  });

  it('records a 500 without a valid session as without a player', async () => {
    const { ctx, call, setCookie } = await start();
    const prepare = ctx.db.prepare.bind(ctx.db);
    vi.spyOn(ctx.db, 'prepare').mockImplementation((sql: string) => {
      if (sql === 'SELECT 1') throw new Error('boom');
      return prepare(sql);
    });
    setCookie('nova_session=unknown');
    expect((await call('GET', '/healthz')).status).toBe(500);
    expect(errorRows(ctx)).toMatchObject([
      { action: 'GET /healthz', player: null, version: '' },
    ]);
  });

  it('records a failed reset mail as a background job', async () => {
    const logs: string[] = [];
    const s = await start({
      news: NEWS,
      logs,
      mailer: () => Promise.reject(new Error('SMTP refused anna@example.org')),
    });
    addUser(s.ctx, 'Anna');
    await s.call('POST', '/api/password/forgot', { email: 'anna@example.org' });
    await vi.waitFor(() => expect(errorRows(s.ctx)).toHaveLength(1));
    expect(logs).toEqual(['Password reset mail failed']);
    expect(errorRows(s.ctx)[0]).toMatchObject({
      kind: 'server',
      action: 'mail',
      version: '26.11.21',
      message: 'Error: SMTP refused [email]',
    });
  });
});

describe('admin tab „Fehler“', () => {
  it('lists errors for the admin only and audits the read', async () => {
    const s = await asAdmin({ news: NEWS });
    const { ctx, call } = s;
    addUser(ctx, 'Anna');
    ctx.db
      .prepare(
        `INSERT INTO error_events (kind, time, first, player, action, page,
          version, browser, message, detail, report)
         VALUES ('report', 1, 1, 'u_Anna', 'form', 'help', '', '', '', '', 'Hilfe')`,
      )
      .run();
    const list = await call('POST', '/api/admin/errors', { kind: 'report' });
    expect(list.json).toMatchObject({
      page: 1,
      pages: 1,
      count: 1,
      limit: 10,
      errors: [{ kind: 'report', playerName: 'Anna', report: 'Hilfe' }],
    });
    expect(auditOf(ctx, 'errors')).toEqual([
      {
        actor: 'u_Boss',
        category: 'admin.read',
        outcome: 'ok',
        detail: JSON.stringify({ kind: 'report', page: 1 }),
      },
    ]);
    ctx.players.save({ ...ctx.players.byName('Boss')!, admin: false });
    expect((await call('POST', '/api/admin/errors', {})).json).toEqual({
      error: 'Nur der Admin darf das.',
    });
    s.setCookie('');
    expect((await call('POST', '/api/admin/errors', {})).status).toBe(401);
  });

  it('downloads the ZIP for the admin only and audits it as an admin read', async () => {
    const s = await asAdmin({ news: NEWS });
    const { ctx, call } = s;
    ctx.clock.t = 20 * DAY;
    addUser(ctx, 'Anna');
    await call('POST', '/api/admin/stats', {});
    ctx.db
      .prepare(
        `INSERT INTO error_events (kind, time, first, player, action, page,
          version, browser, message, detail, report)
         VALUES ('client', ?, ?, 'u_Anna', 'error', 'fleet', '', '', 'm', '', '')`,
      )
      .run(ctx.now(), ctx.now());
    const r = await call('POST', '/api/admin/errors/download', {});
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/zip');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-disposition')).toBe(
      'attachment; filename="nova-imperium-fehler-1970-01-14-1970-01-21.zip"',
    );
    expect(r.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    const files = unzipLines(r.bytes);
    expect(files['errors.jsonl']).toMatchObject([
      { kind: 'client', player: 'Anna', message: 'm' },
    ]);
    expect(files['reports.jsonl']).toEqual([]);
    expect(files['audit.jsonl']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'stats', actor: 'Boss' }),
      ]),
    );
    const [first] = auditOf(ctx, 'errorDownload');
    expect(first).toMatchObject({ actor: 'u_Boss', category: 'admin.read' });
    expect(JSON.parse(String(first!.detail))).toEqual({
      since: 13 * DAY,
      until: 20 * DAY,
      errors: 1,
      reports: 0,
      audit: 1,
    });

    const narrow = await call('POST', '/api/admin/errors/download', {
      since: 1,
      until: 2,
    });
    expect(unzipLines(narrow.bytes)['errors.jsonl']).toEqual([]);

    ctx.players.save({ ...ctx.players.byName('Boss')!, admin: false });
    const refused = await call('POST', '/api/admin/errors/download', {});
    expect(refused).toMatchObject({
      status: 400,
      json: { error: 'Nur der Admin darf das.' },
    });
    expect(refused.headers.get('content-type')).not.toBe('application/zip');
    s.setCookie('');
    expect((await call('POST', '/api/admin/errors/download', {})).status).toBe(
      401,
    );
    expect(auditOf(ctx, 'errorDownload')).toHaveLength(2);
  });
});

describe('reports of the content security policy (#623)', () => {
  const REPORT = {
    'csp-report': {
      'document-uri': 'https://nova.example/?x=1',
      'violated-directive': 'script-src-elem',
      'effective-directive': 'script-src-elem',
      'blocked-uri': 'inline',
      'source-file': 'https://nova.example/assets/main.js',
      'line-number': 12,
      'column-number': 7,
      'script-sample': 'alert(1)',
      disposition: 'enforce',
    },
  };
  const UA = { 'user-agent': 'TestBrowser/1' };

  it('records a violation without a session, as an anonymous entry of the log', async () => {
    const { ctx, call } = await start({ news: NEWS });
    const r = await call('POST', '/api/csp-report', REPORT, UA);
    expect(r).toMatchObject({ status: 200, json: { ok: true } });
    expect(errorRows(ctx)).toMatchObject([
      {
        kind: 'client',
        player: null,
        action: 'csp',
        page: '/',
        version: NEWS.version,
        browser: 'TestBrowser/1',
        message: 'script-src-elem: inline',
        count: 1,
      },
    ]);
    expect(String(errorRows(ctx)[0]!.detail)).toBe(
      'source: /assets/main.js:12:7\nsample: alert(1)',
    );
  });

  it('takes the request of a browser: type application/csp-report, no Origin', async () => {
    const { ctx, call } = await start({ news: NEWS });
    const browser = { 'content-type': 'application/csp-report', origin: null };
    expect(
      await call('POST', '/api/csp-report', REPORT, { ...UA, ...browser }),
    ).toMatchObject({ status: 200, json: { ok: true } });
    expect(errorRows(ctx)).toMatchObject([{ action: 'csp', count: 1 }]);
    // No other route takes it: they keep the check of the origin.
    expect(await call('POST', '/api/errors', BODY, browser)).toMatchObject({
      status: 403,
      json: { error: 'Anfrage abgelehnt.' },
    });
  });

  it('takes the effective directive before the violated one, and either alone', async () => {
    const { ctx, call } = await start({ news: NEWS });
    const send = (over: Record<string, unknown>) =>
      call('POST', '/api/csp-report', {
        'csp-report': { 'blocked-uri': 'eval', ...over },
      });
    await send({
      'effective-directive': 'script-src-elem',
      'violated-directive': 'script-src',
    });
    await send({ 'violated-directive': 'img-src' });
    await send({ 'effective-directive': 'font-src' });
    await send({ 'effective-directive': 5, 'violated-directive': 'style-src' });
    expect(errorRows(ctx).map((r) => r.message)).toEqual([
      'script-src-elem: eval',
      'img-src: eval',
      'font-src: eval',
      'style-src: eval',
    ]);
  });

  it('keeps what is no address as it is and writes an address as origin and path', async () => {
    const { ctx, call } = await start({ news: NEWS });
    const send = (blocked: unknown, over: Record<string, unknown> = {}) =>
      call('POST', '/api/csp-report', {
        'csp-report': {
          'violated-directive': 'img-src',
          'blocked-uri': blocked,
          ...over,
        },
      });
    await send('data:image/png;base64,AAAA');
    await send('https://cdn.example:8443/a/b.png?x=1#y');
    await send('not an address');
    await send(42);
    await send('inline', { 'document-uri': 'no address' });
    expect(errorRows(ctx).map((r) => [r.message, r.page])).toEqual([
      ['img-src: data:image/png;base64,AAAA', ''],
      ['img-src: https://cdn.example:8443/a/b.png', ''],
      ['img-src: not an address', ''],
      ['img-src:', ''],
      ['img-src: inline', ''],
    ]);
  });

  it('writes the place of the source from the numbers it has', async () => {
    const { ctx, call } = await start({ news: NEWS });
    let n = 0;
    // A different blocked address each time: the same message would merge.
    const send = (over: Record<string, unknown>) =>
      call('POST', '/api/csp-report', {
        'csp-report': {
          'violated-directive': 'script-src',
          'blocked-uri': `https://e.example/${n++}`,
          'source-file': 'https://nova.example/main.js',
          ...over,
        },
      });
    await send({ 'line-number': 3 });
    await send({ 'line-number': '4', 'column-number': 9 });
    await send({});
    await send({ 'source-file': 'no address', 'script-sample': 'x' });
    expect(errorRows(ctx).map((r) => r.detail)).toEqual([
      'source: /main.js:3',
      'source: /main.js:9',
      'source: /main.js',
      'sample: x',
    ]);
  });

  it('stores no player, no request and no problem report with it', async () => {
    const { ctx, call } = await start({ news: NEWS });
    await call('POST', '/api/csp-report', REPORT);
    expect(errorRows(ctx)).toMatchObject([
      { player: null, request_id: null, report: '' },
    ]);
  });

  it('merges the same violation of a day into one entry with a count', async () => {
    const { ctx, call } = await start({ news: NEWS });
    await call('POST', '/api/csp-report', REPORT, UA);
    await call('POST', '/api/csp-report', REPORT, UA);
    expect(errorRows(ctx)).toMatchObject([{ count: 2 }]);
  });

  it('keeps no query, fragment or secret of an address or a sample', async () => {
    const { ctx, call } = await start({ news: NEWS });
    await call('POST', '/api/csp-report', {
      'csp-report': {
        ...REPORT['csp-report'],
        'document-uri':
          'https://nova.example/game?invite=abc#invite=abcdefghijklmnopqrstuvwxyz0123456789',
        'blocked-uri':
          'https://evil.example/a.js?token=abcdefghijklmnopqrstuvwxyz0123456789',
        'script-sample': 'fetch("/x", {password: "hunter2"})',
      },
    });
    const row = errorRows(ctx)[0]!;
    expect(row.page).toBe('/game');
    expect(row.message).toBe('script-src-elem: https://evil.example/a.js');
    expect(JSON.stringify(row)).not.toMatch(/invite|token|hunter2|abcdefghij/);
  });

  it('cuts the texts at the limits of the log', async () => {
    const { ctx, call } = await start({ news: NEWS });
    await call(
      'POST',
      '/api/csp-report',
      {
        'csp-report': {
          ...REPORT['csp-report'],
          'blocked-uri': 'x'.repeat(5000),
          'script-sample': 'y'.repeat(5000),
          'source-file': 'https://nova.example/' + 'z'.repeat(5000),
        },
      },
      { 'user-agent': 'u'.repeat(1000) },
    );
    const row = errorRows(ctx)[0]!;
    expect(String(row.message).length).toBeLessThanOrEqual(500);
    expect(String(row.detail).length).toBeLessThanOrEqual(4000);
    expect(String(row.browser).length).toBeLessThanOrEqual(200);
  });

  it.each([
    ['no report', {}],
    ['a report that is no object', { 'csp-report': 'x' }],
    ['a report that is null', { 'csp-report': null }],
    ['a report that is a list', { 'csp-report': [REPORT['csp-report']] }],
    [
      'a report without a directive',
      { 'csp-report': { 'blocked-uri': 'inline' } },
    ],
  ])('refuses %s and stores nothing', async (_what, body) => {
    const { ctx, call } = await start({ news: NEWS });
    expect(await call('POST', '/api/csp-report', body)).toMatchObject({
      status: 400,
      json: { error: 'Ungültige Anfrage.' },
    });
    expect(errorRows(ctx)).toEqual([]);
  });

  it('takes 10 a minute and 200 a day per address; refused ones are not stored', async () => {
    const { ctx, call } = await start({ news: NEWS });
    ctx.clock.t = 10 * DAY;
    let n = 0;
    const send = async () =>
      (
        await call('POST', '/api/csp-report', {
          'csp-report': {
            ...REPORT['csp-report'],
            'blocked-uri': `https://e.example/${n++}`,
          },
        })
      ).status;
    for (let i = 0; i < 10; i++) expect(await send()).toBe(200);
    expect(await send()).toBe(429);
    expect(await call('POST', '/api/csp-report', REPORT)).toMatchObject({
      json: { error: 'Zu viele Fehlermeldungen.' },
    });
    expect(errorRows(ctx)).toHaveLength(10);
    for (let minute = 1; minute < 20; minute++) {
      ctx.clock.t += 60000;
      for (let i = 0; i < 10; i++) expect(await send()).toBe(200);
    }
    ctx.clock.t += 60000;
    expect(await send()).toBe(429);
    expect(errorRows(ctx)).toHaveLength(200);
    ctx.clock.t = 11 * DAY;
    expect(await send()).toBe(200);
  });
});
