// The admin routes of the error reports to GitHub (#549): admins only, the
// connection with its state, the switch, a report by hand, the sweep, every
// write in the audit log, and never a token in an answer or a state.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { asAdmin, start } from '../../test/http.ts';
import { recordServerError } from '../error-log.ts';
import { stateFor } from '../game/state.ts';
import { addPlanet, addUser } from '../test-helpers.ts';
import { GithubError, type GithubApi } from '../error-report/github.ts';
import { reportDeps, reportNote } from './error-report.ts';

vi.mock('node:crypto', async (original) =>
  (await import('../../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

const app = {
  clientId: 'Iv1.x',
  apiUrl: 'https://api.test',
  webUrl: 'https://web.test',
};

/** The settings of a test: the App, and a data folder of its own for the key of the token. */
const cfg = () => ({
  githubApp: app,
  dataDir: mkdtempSync(path.join(tmpdir(), 'nova-gh-')),
});

function fakeGithub(
  over: Partial<GithubApi> = {},
): GithubApi & { ops: string[] } {
  const ops: string[] = [];
  return {
    ops,
    start: async () => {
      ops.push('start');
      return {
        device: 'dev_SECRET',
        user: 'WDJB-MJHT',
        url: 'https://gh.test/login/device',
        expiresIn: 900,
        interval: 5,
      };
    },
    poll: async () => {
      ops.push('poll');
      return {
        access: 'ghu_SECRET_TOKEN',
        expires: null,
        refresh: 'ghr_SECRET',
      };
    },
    refresh: async () => {
      throw new Error('not expected');
    },
    find: async () => {
      ops.push('find');
      return null;
    },
    create: async () => {
      ops.push('create');
      return 11;
    },
    comment: async () => {
      ops.push('comment');
    },
    ...over,
  };
}

async function world(github: GithubApi | null = fakeGithub()) {
  return asAdmin({ cfg: cfg(), github });
}

type World = Awaited<ReturnType<typeof world>>;

/** „Mit GitHub verbinden“, the code typed, the page polls after the interval. */
async function connected(s: World) {
  await s.call('POST', '/api/admin/github/start', {});
  s.ctx.clock.t += 5_000;
  return s.call('POST', '/api/admin/github/connect', {});
}

const audit = (s: World, action: string) =>
  s.ctx.db
    .prepare(
      'SELECT actor, category, outcome, detail FROM audit_events WHERE action = ? ORDER BY id',
    )
    .all(action);

describe('the admin routes of the error reports (#549)', () => {
  it('say the App is not set up, and offer no connection then', async () => {
    const s = await world(null);
    expect((await s.call('POST', '/api/admin/github', {})).json).toEqual({
      github: { configured: false, connected: null, auto: false },
    });
    expect((await s.call('POST', '/api/admin/github/start', {})).json).toEqual({
      error: 'Die GitHub-App ist nicht eingerichtet.',
    });
  });

  it('connect the App with the code the admin types, and audit it once', async () => {
    const s = await world();
    expect((await s.call('POST', '/api/admin/github/start', {})).json).toEqual({
      code: 'WDJB-MJHT',
      url: 'https://gh.test/login/device',
      until: s.ctx.clock.t + 900_000,
    });
    // Too soon: the page waits, nothing is audited.
    expect(
      (await s.call('POST', '/api/admin/github/connect', {})).json,
    ).toEqual({ wait: 5_000 });
    expect(audit(s, 'githubConnect')).toEqual([]);
    s.ctx.clock.t += 5_000;
    const done = await s.call('POST', '/api/admin/github/connect', {});
    expect(done.json).toEqual({
      github: {
        configured: true,
        connected: { since: s.ctx.clock.t, by: 'Boss' },
        auto: false,
      },
    });
    expect(audit(s, 'githubConnect')).toEqual([
      { actor: 'u_Boss', category: 'admin.write', outcome: 'ok', detail: '{}' },
    ]);
    // The code is used: a poll without a new one is refused, audited.
    const again = await s.call('POST', '/api/admin/github/connect', {});
    expect(again.json).toEqual({
      error: 'Der Code ist abgelaufen. Bitte noch einmal verbinden.',
    });
    expect(audit(s, 'githubConnect').at(-1)).toMatchObject({
      outcome: 'rejected',
    });
  });

  it('show the token in no answer, no state and no audit entry', async () => {
    const s = await world();
    const answers = [
      JSON.stringify((await connected(s)).json),
      JSON.stringify((await s.call('POST', '/api/admin/github', {})).json),
      JSON.stringify(stateFor(s.ctx, s.ctx.players.get('u_Boss')!)),
      JSON.stringify(s.ctx.db.prepare('SELECT * FROM audit_events').all()),
      JSON.stringify(s.ctx.db.prepare('SELECT * FROM github_connection').all()),
    ];
    const key = readFileSync(
      path.join(s.cfg.dataDir, 'github-token.key'),
      'utf8',
    );
    for (const a of answers) {
      expect(a).not.toContain('SECRET_TOKEN');
      expect(a).not.toContain('ghr_SECRET');
      expect(a).not.toContain('dev_SECRET');
      expect(a).not.toContain(key);
    }
  });

  it('switch the automatic reports and disconnect, audited', async () => {
    const s = await world();
    await connected(s);
    expect(
      (await s.call('POST', '/api/admin/github/auto', { on: true })).json,
    ).toMatchObject({ github: { auto: true } });
    expect(
      (await s.call('POST', '/api/admin/github/auto', { on: 'yes' })).json,
    ).toEqual({ error: 'Bitte an oder aus wählen.' });
    expect(
      audit(s, 'githubAuto').map((r) => (r as { detail: string }).detail),
    ).toEqual([JSON.stringify({ on: true }), '{}']);
    expect(
      (await s.call('POST', '/api/admin/github/disconnect', {})).json,
    ).toMatchObject({ github: { connected: null, auto: true } });
    expect(audit(s, 'githubDisconnect')).toHaveLength(1);
  });

  it('report every new kind by hand with one button, never a problem report', async () => {
    const gh = fakeGithub();
    const s = await world(gh);
    await connected(s);
    recordServerError(s.ctx, { action: 'tick', error: new TypeError('x') });
    expect((await s.call('POST', '/api/admin/github/report', {})).json).toEqual(
      { msg: 'An GitHub gemeldet: ein neuer Fehlerbericht.' },
    );
    expect(gh.ops).toEqual(['start', 'poll', 'find', 'create']);
    expect((await s.call('POST', '/api/admin/github/report', {})).json).toEqual(
      { msg: 'Nichts Neues zu melden.' },
    );
    recordServerError(s.ctx, { action: 'sweep', error: new RangeError('y') });
    expect(
      (await s.call('POST', '/api/admin/github/report', { id: 1 })).json,
    ).toEqual({ msg: 'An GitHub gemeldet: ein neuer Fehlerbericht.' });
  });

  it('show a refusal of GitHub with its status only', async () => {
    const s = await world(
      fakeGithub({
        create: async () => {
          throw new GithubError(403, 'the new issue');
        },
      }),
    );
    await connected(s);
    recordServerError(s.ctx, { action: 'tick', error: new TypeError('x') });
    expect((await s.call('POST', '/api/admin/github/report', {})).json).toEqual(
      { error: 'GitHub hat die Anfrage abgelehnt (Status 403).' },
    );
    // A code GitHub refuses: the message with the status, audited.
    const denied = await world(
      fakeGithub({
        poll: async () => {
          throw new GithubError(400, 'the connection');
        },
      }),
    );
    expect((await connected(denied)).json).toEqual({
      error: 'GitHub hat die Anfrage abgelehnt (Status 400).',
    });
    expect(audit(denied, 'githubConnect')).toMatchObject([
      { outcome: 'rejected' },
    ]);
    const down = await world(
      fakeGithub({
        poll: async () => {
          throw new Error('network');
        },
      }),
    );
    expect((await connected(down)).status).toBe(500);
    expect(audit(down, 'githubConnect')).toMatchObject([{ outcome: 'error' }]);
  });

  it('are for admins only', async () => {
    const p = await start({ cfg: cfg(), github: fakeGithub() });
    addUser(p.ctx, 'Lea');
    addPlanet(p.ctx, 'u_Lea');
    await p.call('POST', '/api/login', { name: 'lea', password: 'secret1' });
    for (const route of [
      '/api/admin/github',
      '/api/admin/github/start',
      '/api/admin/github/connect',
      '/api/admin/github/disconnect',
      '/api/admin/github/auto',
      '/api/admin/github/report',
    ]) {
      const r = await p.call('POST', route, { on: true, id: 1 });
      expect(r.status, route).toBe(400);
      expect(r.json, route).toEqual({ error: 'Nur der Admin darf das.' });
    }
  });

  it('are refused to an admin in vacation mode', async () => {
    const s = await world();
    const boss = s.ctx.players.get('u_Boss')!;
    boss.vacation = s.ctx.clock.t;
    s.ctx.players.save(boss);
    const r = await s.call('POST', '/api/admin/github', {});
    expect(r.status).toBe(400);
  });
});

describe('the automatic reports of the sweep (#549)', () => {
  it('report only while connected and switched on, and log a failure', async () => {
    const gh = fakeGithub();
    const s = await world(gh);
    recordServerError(s.ctx, { action: 'tick', error: new TypeError('x') });
    s.app.sweep();
    await connected(s);
    s.app.sweep();
    await new Promise((r) => setTimeout(r, 20));
    expect(gh.ops).toEqual(['start', 'poll']);
    await s.call('POST', '/api/admin/github/auto', { on: true });
    s.app.sweep();
    await vi.waitFor(() =>
      expect(gh.ops).toEqual(['start', 'poll', 'find', 'create']),
    );
    gh.find = async () => {
      throw new GithubError(500, 'the search');
    };
    recordServerError(s.ctx, { action: 'other', error: new RangeError('y') });
    s.app.sweep();
    await vi.waitFor(() =>
      expect(
        s.ctx.db
          .prepare(
            "SELECT action FROM error_events WHERE action = 'errorReport'",
          )
          .all(),
      ).toHaveLength(1),
    );
  });
});

describe('the sweep after the connection is gone (#561)', () => {
  it('drops the connection once, logs no error and stops asking GitHub', async () => {
    const gh = fakeGithub({
      refresh: async () => {
        throw new GithubError(400, 'the renewal');
      },
    });
    gh.poll = async () => {
      gh.ops.push('poll');
      return { access: 'ghu_SECRET_TOKEN', expires: 0, refresh: 'ghr_SECRET' };
    };
    const s = await world(gh);
    await connected(s);
    await s.call('POST', '/api/admin/github/auto', { on: true });
    recordServerError(s.ctx, { action: 'tick', error: new TypeError('x') });
    s.app.sweep();
    await vi.waitFor(() => expect(audit(s, 'githubLost')).toHaveLength(1));
    expect(audit(s, 'githubLost')).toEqual([
      {
        actor: null,
        category: 'admin.write',
        outcome: 'ok',
        detail: '{"reason":"refused"}',
      },
    ]);
    s.app.sweep();
    await new Promise((r) => setTimeout(r, 20));
    expect(gh.ops).toEqual(['start', 'poll']);
    expect(
      s.ctx.db
        .prepare("SELECT action FROM error_events WHERE action = 'errorReport'")
        .all(),
    ).toEqual([]);
    const state = (await s.call('POST', '/api/admin/github', {})).json as {
      github: { connected: unknown };
    };
    expect(state.github.connected).toBeNull();
  });
});

describe('the parts of the routes (#549)', () => {
  it('make the App from the settings, or take the one of the tests; the key file only when needed', async () => {
    const s = await world();
    const settings = cfg();
    const urls: string[] = [];
    const made = reportDeps(
      { ctx: s.ctx, cfg: { ...s.cfg, ...settings } } as never,
      async (url) => {
        urls.push(url);
        return new Response(
          JSON.stringify({ device_code: 'd', user_code: 'U' }),
        );
      },
    );
    await made.github!.start();
    expect(urls).toEqual(['https://web.test/login/device/code']);
    const file = path.join(settings.dataDir, 'github-token.key');
    expect(() => readFileSync(file)).toThrow(/ENOENT/);
    const key = made.key();
    expect(key).toMatch(/^[\w-]{43}$/);
    expect(made.key()).toBe(key);
    expect(readFileSync(file, 'utf8')).toBe(key);
    const none = reportDeps({
      ctx: s.ctx,
      cfg: { ...s.cfg, githubApp: null },
    } as never);
    expect(none.github).toBeNull();
    const given = fakeGithub();
    expect(
      reportDeps({
        ctx: s.ctx,
        cfg: { ...s.cfg, githubApp: null },
        github: given,
      } as never).github,
    ).toBe(given);
  });

  it('word what a report by hand did [V]', () => {
    expect(reportNote({ created: 1, commented: 0, waiting: 0 })).toBe(
      'An GitHub gemeldet: ein neuer Fehlerbericht.',
    );
    expect(reportNote({ created: 0, commented: 1, waiting: 0 })).toBe(
      'An GitHub gemeldet: ein Kommentar am Fehlerbericht.',
    );
    expect(reportNote({ created: 0, commented: 0, waiting: 1 })).toBe(
      'Noch nicht gemeldet: höchstens ein Kommentar je Stunde und 20 neue Fehlerarten am Tag.',
    );
    expect(reportNote({ created: 0, commented: 0, waiting: 0 })).toBe(
      'Nichts Neues zu melden.',
    );
  });
});
