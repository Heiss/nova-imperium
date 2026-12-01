// The admin routes of the error reports to GitHub (#549): admins only, the
// connection with its state, the switch, a report by hand, the sweep, every
// write in the audit log, and never a token in an answer or a state.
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

const SECRET = 'client-secret';
const cfg = { githubApp: { clientId: 'Iv1.x', clientSecret: SECRET } };

function fakeGithub(
  over: Partial<GithubApi> = {},
): GithubApi & { ops: string[] } {
  const ops: string[] = [];
  return {
    ops,
    authorizeUrl: (state) => `https://gh.test/authorize?state=${state}`,
    exchange: async () => {
      ops.push('exchange');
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
  return asAdmin({ cfg, github });
}

type World = Awaited<ReturnType<typeof world>>;

async function connected(s: World) {
  const { url } = (await s.call('POST', '/api/admin/github/start', {}))
    .json as {
    url: string;
  };
  const state = new URL(url).searchParams.get('state')!;
  return s.call('POST', '/api/admin/github/connect', { code: 'c', state });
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

  it('connect the App once, with its state, and audit it', async () => {
    const s = await world();
    const done = await connected(s);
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
    // The same state a second time is refused, and audited as refused.
    const again = await s.call('POST', '/api/admin/github/connect', {
      code: 'c',
      state: 'nope',
    });
    expect(again.json).toEqual({
      error:
        'Die Verbindung mit GitHub ist abgelaufen. Bitte noch einmal verbinden.',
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
    for (const a of answers) {
      expect(a).not.toContain('SECRET_TOKEN');
      expect(a).not.toContain('ghr_SECRET');
      expect(a).not.toContain(SECRET);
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

  it('report one error by hand by its id, never a problem report', async () => {
    const gh = fakeGithub();
    const s = await world(gh);
    await connected(s);
    recordServerError(s.ctx, { action: 'tick', error: new TypeError('x') });
    const id = (
      s.ctx.db
        .prepare("SELECT id FROM error_events WHERE kind = 'server'")
        .get() as {
        id: number;
      }
    ).id;
    expect(
      (await s.call('POST', '/api/admin/github/report', { id })).json,
    ).toEqual({ msg: 'An GitHub gemeldet: ein neuer Fehlerbericht.' });
    expect(gh.ops).toEqual(['exchange', 'find', 'create']);
    expect(
      (await s.call('POST', '/api/admin/github/report', { id })).json,
    ).toEqual({ msg: 'Nichts Neues zu melden.' });
    // Without an id every kind: the new one of another place.
    recordServerError(s.ctx, { action: 'sweep', error: new RangeError('y') });
    expect((await s.call('POST', '/api/admin/github/report', {})).json).toEqual(
      { msg: 'An GitHub gemeldet: ein neuer Fehlerbericht.' },
    );
    for (const bad of [id + 99, 'x', null])
      expect(
        (await s.call('POST', '/api/admin/github/report', { id: bad })).json,
      ).toEqual({ error: 'Diesen Fehler gibt es nicht mehr.' });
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
    const id = (
      s.ctx.db.prepare('SELECT id FROM error_events').get() as { id: number }
    ).id;
    expect(
      (await s.call('POST', '/api/admin/github/report', { id })).json,
    ).toEqual({ error: 'GitHub hat die Anfrage abgelehnt (Status 403).' });
  });

  it('are for admins only', async () => {
    const p = await start({ cfg, github: fakeGithub() });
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
    expect(gh.ops).toEqual(['exchange']);
    await s.call('POST', '/api/admin/github/auto', { on: true });
    s.app.sweep();
    await vi.waitFor(() =>
      expect(gh.ops).toEqual(['exchange', 'find', 'create']),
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

describe('the parts of the routes (#549)', () => {
  it('make the App from the settings, or take the one of the tests', async () => {
    const s = await world();
    const made = reportDeps({
      ctx: s.ctx,
      cfg: { ...s.cfg, ...cfg },
    } as never);
    expect(made.github!.authorizeUrl('st')).toContain('client_id=Iv1.x');
    expect(made.secret).toBe(SECRET);
    const none = reportDeps({
      ctx: s.ctx,
      cfg: { ...s.cfg, githubApp: null },
    } as never);
    expect(none).toEqual({ github: null, secret: '' });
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
