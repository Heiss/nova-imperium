// The error reports to GitHub (#549): the connection of the App, the switch,
// the grouping by kind, a new issue or a comment, at most one comment an
// hour, at most 20 new kinds a day, the renewal of the token, and nothing of
// a person in a report.
import { beforeEach, describe, expect, it } from 'vitest';
import { recordServerError } from '../error-log.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import {
  type GithubApi,
  GithubError,
  type Poll,
  type Tokens,
} from './github.ts';
import {
  disconnect,
  errorKinds,
  instanceMark,
  NEW_KINDS_PER_DAY,
  pollConnection,
  type ReportDeps,
  reportErrors,
  reportStatus,
  setAuto,
  startConnection,
} from './report.ts';
import { unseal } from './token.ts';

const HOUR = 3_600_000;
const SECRET = 'key-of-the-data-folder';

interface Call {
  op: string;
  token?: string;
  args: unknown[];
}

/** A fake GitHub that remembers every call and hands out issue numbers. */
function fakeGithub(over: Partial<GithubApi> = {}) {
  const calls: Call[] = [];
  let next = 100;
  const issues = new Map<string, number>();
  const tokens = (access: string, expires: number | null): Tokens => ({
    access,
    expires,
    refresh: 'ghr_refresh',
  });
  const github: GithubApi = {
    start: async () => {
      calls.push({ op: 'start', args: [] });
      return {
        device: 'dev1',
        user: 'WDJB-MJHT',
        url: 'https://gh.test/login/device',
        expiresIn: 900,
        interval: 5,
      };
    },
    poll: async (device) => {
      calls.push({ op: 'poll', args: [device] });
      return tokens('ghu_first', null);
    },
    refresh: async (refresh) => {
      calls.push({ op: 'refresh', args: [refresh] });
      return tokens('ghu_renewed', null);
    },
    find: async (token, fp) => {
      calls.push({ op: 'find', token, args: [fp] });
      return issues.get(fp) ?? null;
    },
    create: async (token, title, body) => {
      calls.push({ op: 'create', token, args: [title, body] });
      return next++;
    },
    comment: async (token, issue, body) => {
      calls.push({ op: 'comment', token, args: [issue, body] });
    },
    ...over,
  };
  return { github, calls, issues };
}

let ctx: TestCtx;
let gh: ReturnType<typeof fakeGithub>;
let deps: ReportDeps;

beforeEach(() => {
  ctx = testCtx(Date.UTC(2026, 11, 1, 8));
  gh = fakeGithub();
  deps = { github: gh.github, key: () => SECRET };
  addUser(ctx, 'Boss', { admin: true });
});

/** The admin connects: gets the code, types it on GitHub, the page polls. */
async function connected(): Promise<void> {
  await startConnection(ctx, deps, 'u_Boss');
  ctx.clock.t += 5_000;
  expect(await pollConnection(ctx, deps, 'u_Boss')).toEqual({
    connected: true,
    wait: 0,
  });
}

const fault = (message: string, frame = 'at go (/srv/nova/src/a.ts:1:2)') =>
  recordServerError(ctx, {
    action: 'POST /api/action',
    error: Object.assign(new TypeError(message), {
      stack: `TypeError: ${message}\n    ${frame}`,
    }),
    version: '26.12.1',
  });

describe('the connection of the GitHub App (#549)', () => {
  it('is not set up without the App, and refuses then', async () => {
    const none = { github: null, key: () => SECRET };
    expect(reportStatus(ctx, none)).toEqual({
      configured: false,
      connected: null,
      auto: false,
    });
    await expect(startConnection(ctx, none, 'u_Boss')).rejects.toThrow(
      'Die GitHub-App ist nicht eingerichtet.',
    );
    await expect(pollConnection(ctx, none, 'u_Boss')).rejects.toThrow(
      'Die GitHub-App ist nicht eingerichtet.',
    );
    await expect(reportErrors(ctx, none, null)).rejects.toThrow(
      'Die GitHub-App ist nicht eingerichtet.',
    );
  });

  it('is made by the admin who typed the code, and names him and the time', async () => {
    expect(reportStatus(ctx, deps).connected).toBeNull();
    expect(await startConnection(ctx, deps, 'u_Boss')).toEqual({
      code: 'WDJB-MJHT',
      url: 'https://gh.test/login/device',
      until: ctx.clock.t + 900_000,
    });
    ctx.clock.t += 5_000;
    await pollConnection(ctx, deps, 'u_Boss');
    expect(gh.calls).toEqual([
      { op: 'start', args: [] },
      { op: 'poll', args: ['dev1'] },
    ]);
    expect(reportStatus(ctx, deps)).toEqual({
      configured: true,
      connected: { since: ctx.clock.t, by: 'Boss' },
      auto: false,
    });
  });

  it('keeps the token sealed and shows it nowhere', async () => {
    await connected();
    const row = ctx.db.prepare('SELECT * FROM github_connection').get() as {
      tokens: string;
    };
    expect(JSON.stringify(row)).not.toContain('ghu_first');
    expect(JSON.stringify(row)).not.toContain('ghr_refresh');
    expect(JSON.parse(unseal(row.tokens, SECRET)!)).toEqual({
      access: 'ghu_first',
      refresh: 'ghr_refresh',
    });
    expect(JSON.stringify(reportStatus(ctx, deps))).not.toContain('ghu_');
  });

  it('polls no sooner than GitHub allows, waits while the code is not typed, and slows down', async () => {
    const answers: Poll[] = ['pending', 'slower', 'pending'];
    const slow = fakeGithub({
      poll: async (device) => {
        slow.calls.push({ op: 'poll', args: [device] });
        return (
          answers.shift() ?? { access: 'ghu_a', expires: null, refresh: null }
        );
      },
    });
    deps = { github: slow.github, key: () => SECRET };
    await startConnection(ctx, deps, 'u_Boss');
    // Too soon: no question to GitHub, the time left.
    ctx.clock.t += 2_000;
    expect(await pollConnection(ctx, deps, 'u_Boss')).toEqual({
      connected: false,
      wait: 3_000,
    });
    ctx.clock.t += 3_000;
    expect(await pollConnection(ctx, deps, 'u_Boss')).toEqual({
      connected: false,
      wait: 5_000,
    });
    ctx.clock.t += 5_000;
    expect(await pollConnection(ctx, deps, 'u_Boss')).toEqual({
      connected: false,
      wait: 10_000,
    });
    ctx.clock.t += 9_999;
    expect(await pollConnection(ctx, deps, 'u_Boss')).toEqual({
      connected: false,
      wait: 1,
    });
    ctx.clock.t += 1;
    expect((await pollConnection(ctx, deps, 'u_Boss')).connected).toBe(false);
    ctx.clock.t += 10_000;
    expect((await pollConnection(ctx, deps, 'u_Boss')).connected).toBe(true);
    expect(slow.calls.filter((c) => c.op === 'poll')).toHaveLength(4);
    expect(reportStatus(ctx, deps).connected!.by).toBe('Boss');
  });

  it('refuses a poll without a code, of another admin, after the code expired or after GitHub refused', async () => {
    const expired = 'Der Code ist abgelaufen. Bitte noch einmal verbinden.';
    await expect(pollConnection(ctx, deps, 'u_Boss')).rejects.toThrow(expired);
    await startConnection(ctx, deps, 'u_Boss');
    await expect(pollConnection(ctx, deps, 'u_Other')).rejects.toThrow(expired);
    ctx.clock.t += 900_000;
    await expect(pollConnection(ctx, deps, 'u_Boss')).rejects.toThrow(expired);
    // Gone with the refusal: the next poll needs a new code.
    await expect(pollConnection(ctx, deps, 'u_Boss')).rejects.toThrow(expired);
    const denied = fakeGithub({
      poll: async () => {
        throw new GithubError(400, 'the connection');
      },
    });
    deps = { github: denied.github, key: () => SECRET };
    await startConnection(ctx, deps, 'u_Boss');
    ctx.clock.t += 5_000;
    await expect(pollConnection(ctx, deps, 'u_Boss')).rejects.toThrow(
      'GitHub: the connection failed with status 400',
    );
    await expect(pollConnection(ctx, deps, 'u_Boss')).rejects.toThrow(expired);
    expect(reportStatus(ctx, deps).connected).toBeNull();
  });

  it('outlives the account that made it, and goes with „Trennen“', async () => {
    await connected();
    ctx.db.prepare('UPDATE github_connection SET by = NULL').run();
    expect(reportStatus(ctx, deps).connected).toEqual({
      since: ctx.clock.t,
      by: null,
    });
    disconnect(ctx);
    expect(reportStatus(ctx, deps).connected).toBeNull();
    expect(ctx.db.prepare('SELECT * FROM github_connection').all()).toEqual([]);
    await expect(reportErrors(ctx, deps, null)).rejects.toThrow(
      'GitHub ist nicht verbunden. Bitte noch einmal verbinden.',
    );
  });

  it('switches the automatic reports on and off', () => {
    setAuto(ctx, true);
    expect(reportStatus(ctx, deps).auto).toBe(true);
    setAuto(ctx, false);
    expect(reportStatus(ctx, deps).auto).toBe(false);
  });

  it('opens nothing with another key', async () => {
    await connected();
    fault('x');
    await expect(
      reportErrors(ctx, { ...deps, key: () => 'other' }, null),
    ).rejects.toThrow('GitHub ist nicht verbunden.');
  });
});

describe('the token of the connection (#549)', () => {
  it('is renewed shortly before it expires and kept sealed', async () => {
    const expiring = fakeGithub({
      poll: async () => ({
        access: 'ghu_old',
        expires: ctx.clock.t + 2 * 60_000,
        refresh: 'ghr_one',
      }),
    });
    deps = { github: expiring.github, key: () => SECRET };
    await connected();
    fault('x');
    await reportErrors(ctx, deps, null);
    expect(expiring.calls.map((c) => c.op)).toEqual([
      'start',
      'find',
      'create',
    ]);
    expect(expiring.calls[1]!.token).toBe('ghu_old');
    ctx.clock.t += 61_000;
    fault('y');
    await reportErrors(ctx, deps, null);
    expect(expiring.calls.map((c) => c.op).slice(3)).toEqual([
      'refresh',
      'find',
      'create',
    ]);
    expect(expiring.calls[3]!.args).toEqual(['ghr_one']);
    expect(expiring.calls[4]!.token).toBe('ghu_renewed');
    expect(reportStatus(ctx, deps).connected!.by).toBe('Boss');
  });

  it('counts as gone when it expires without a refresh token', async () => {
    deps = {
      github: fakeGithub({
        poll: async () => ({
          access: 'ghu_old',
          expires: ctx.clock.t,
          refresh: null,
        }),
      }).github,
      key: () => SECRET,
    };
    await connected();
    await expect(reportErrors(ctx, deps, null)).rejects.toThrow(
      'GitHub ist nicht verbunden.',
    );
    // Gone for good (#561): unconnected, with one entry that holds no token.
    expect(reportStatus(ctx, deps).connected).toBeNull();
    expect(lost()).toEqual([
      { actor: null, outcome: 'ok', detail: '{"reason":"expired"}' },
    ]);
  });

  /** A connection whose token expires in a minute, and the answer of GitHub to its renewal. */
  async function expiring(refresh: GithubApi['refresh']) {
    const fake = fakeGithub({
      poll: async () => ({
        access: 'ghu_old',
        expires: ctx.clock.t + 60_000,
        refresh: 'ghr_one',
      }),
      refresh,
    });
    deps = { github: fake.github, key: () => SECRET };
    await connected();
    fault('x');
    return fake;
  }

  const lost = () =>
    ctx.db
      .prepare(
        "SELECT actor, outcome, detail FROM audit_events WHERE action = 'githubLost'",
      )
      .all();

  it.each([400, 401])(
    'is gone when GitHub refuses its renewal with %i (#561)',
    async (status) => {
      const fake = await expiring(async () => {
        throw new GithubError(status, 'the renewal');
      });
      await expect(reportErrors(ctx, deps, null)).rejects.toThrow(
        'GitHub ist nicht verbunden. Bitte noch einmal verbinden.',
      );
      expect(reportStatus(ctx, deps).connected).toBeNull();
      expect(
        ctx.db.prepare('SELECT COUNT(*) FROM github_connection').pluck().get(),
      ).toBe(0);
      expect(lost()).toEqual([
        { actor: null, outcome: 'ok', detail: '{"reason":"refused"}' },
      ]);
      // Nothing was reported with the old token.
      expect(fake.calls.map((c) => c.op)).toEqual(['start']);
      // Connecting again works as the first time.
      deps = { github: gh.github, key: () => SECRET };
      await connected();
      expect(reportStatus(ctx, deps).connected).not.toBeNull();
    },
  );

  it('stays when GitHub fails otherwise, and the failure is thrown on', async () => {
    await expiring(async () => {
      throw new GithubError(502, 'the renewal');
    });
    await expect(reportErrors(ctx, deps, null)).rejects.toThrow(
      'GitHub: the renewal failed with status 502',
    );
    expect(reportStatus(ctx, deps).connected).not.toBeNull();
    expect(lost()).toEqual([]);
  });
});

describe('the reports of the errors (#549)', () => {
  beforeEach(connected);

  // After the start and the poll of the connection.
  const ops = () => gh.calls.slice(2).map((c) => c.op);

  it('opens one issue per kind, with the label of the client and nothing of a person', async () => {
    addUser(ctx, 'Lea');
    addPlanet(ctx, 'u_Lea', { name: 'Leas Welt' });
    fault('fleet 12 of Lea at [1:2:3] from 10.0.0.1');
    fault('fleet 345 of Lea at [1:2:3] from 10.0.0.1');
    fault('another', 'at stop (/srv/nova/src/b.ts:4:5)');
    expect(await reportErrors(ctx, deps, 'u_Boss')).toEqual({
      created: 2,
      commented: 0,
      waiting: 0,
    });
    expect(ops()).toEqual(['find', 'create', 'find', 'create']);
    const created = gh.calls.filter((c) => c.op === 'create');
    const [title, body] = created[0]!.args as [string, string];
    expect(title).toBe('Fehler: TypeError in POST /api/action');
    expect(body).toContain('| 26.12.1 | 2 |');
    expect(body).toContain(`Instanz: \`${instanceMark(ctx)}\``);
    for (const personal of ['Lea', '[1:2:3]', '10.0.0.1', '/srv/nova', 'u_Lea'])
      expect(body).not.toContain(personal);
    expect(body).toContain('at go (src/a.ts:1:2)');
    expect(created.every((c) => c.token === 'ghu_first')).toBe(true);
  });

  it('comments on the issue another instance opened', async () => {
    fault('x');
    const [fp] = [...errorKinds(ctx).keys()];
    gh.issues.set(fp!, 42);
    expect(await reportErrors(ctx, deps, null)).toEqual({
      created: 0,
      commented: 1,
      waiting: 0,
    });
    expect(gh.calls.at(-1)!.op).toBe('comment');
    expect(gh.calls.at(-1)!.args[0]).toBe(42);
    expect(
      (gh.calls.at(-1)!.args[1] as string).startsWith(
        'Erneut aufgetreten: 1-mal',
      ),
    ).toBe(true);
  });

  it('comments on a repetition at most once an hour, and only on what is new', async () => {
    fault('x');
    await reportErrors(ctx, deps, null);
    // Nothing new: nothing written.
    ctx.clock.t += 2 * HOUR;
    expect(await reportErrors(ctx, deps, null)).toEqual({
      created: 0,
      commented: 0,
      waiting: 0,
    });
    fault('x');
    fault('x');
    ctx.clock.t += 1;
    expect((await reportErrors(ctx, deps, null)).commented).toBe(1);
    const comment = gh.calls.at(-1)!;
    expect(comment.op).toBe('comment');
    expect(comment.args[0]).toBe(100);
    expect(comment.args[1]).toContain('Erneut aufgetreten: 2-mal');
    // Within the hour of that comment it waits.
    ctx.clock.t += 10;
    fault('x');
    ctx.clock.t += HOUR - 20;
    expect(await reportErrors(ctx, deps, null)).toEqual({
      created: 0,
      commented: 0,
      waiting: 1,
    });
    ctx.clock.t += 10;
    expect((await reportErrors(ctx, deps, null)).commented).toBe(1);
  });

  it(`reports at most ${NEW_KINDS_PER_DAY} new kinds a day, the next ones the next day`, async () => {
    for (let i = 0; i < NEW_KINDS_PER_DAY + 2; i++)
      fault('x', `at f${String.fromCharCode(97 + i)} (src/a.ts:1:1)`);
    expect(await reportErrors(ctx, deps, null)).toEqual({
      created: NEW_KINDS_PER_DAY,
      commented: 0,
      waiting: 2,
    });
    // The day is the UTC day: until its last millisecond the limit holds.
    ctx.clock.t = Date.UTC(2026, 11, 2) - 1;
    expect((await reportErrors(ctx, deps, null)).waiting).toBe(2);
    ctx.clock.t += 1;
    expect((await reportErrors(ctx, deps, null)).created).toBe(2);
  });

  it('reports every kind by hand, and no problem report', async () => {
    fault('x');
    fault('y', 'at other (src/c.ts:1:1)');
    ctx.db
      .prepare(
        `INSERT INTO error_events (kind, time, first, action, page, version,
          browser, message, detail, report)
         VALUES ('report', ?, ?, '', 'Übersicht', '', '', 'Lea meldet', '', 'Text')`,
      )
      .run(ctx.clock.t, ctx.clock.t);
    expect([...errorKinds(ctx).keys()]).toHaveLength(2);
    expect((await reportErrors(ctx, deps, 'u_Boss')).created).toBe(2);
    expect(gh.calls.filter((c) => c.op === 'create')).toHaveLength(2);
  });

  it('groups a browser error by its page with the family of its browser', async () => {
    for (const browser of [
      'Mozilla/5.0 Gecko/20100101 Firefox/121.0',
      'Mozilla/5.0 Chrome/120.0 Safari/537.36',
    ])
      ctx.db
        .prepare(
          `INSERT INTO error_events (kind, time, first, action, page, version,
            browser, message, detail, report)
           VALUES ('client', ?, ?, '', 'Flotte', '26.12.1', ?, 'TypeError: a', 'fn@https://nova.test/assets/x.js:1:2', '')`,
        )
        .run(ctx.clock.t, ctx.clock.t, browser);
    await reportErrors(ctx, deps, null);
    const [title, body] = gh.calls.at(-1)!.args as [string, string];
    expect(title).toBe('Fehler: TypeError in Flotte');
    expect(body).toContain('(Browserfehler)');
    expect(body).toContain('Browser: Firefox, Chrome');
    expect(body).not.toContain('nova.test');
  });

  it('writes each report into the audit log with the admin or none', async () => {
    fault('x');
    await reportErrors(ctx, deps, 'u_Boss');
    fault('y', 'at y (src/y.ts:1:1)');
    await reportErrors(ctx, deps, null);
    const rows = ctx.db
      .prepare(
        "SELECT actor, category, detail FROM audit_events WHERE action = 'errorReport' ORDER BY id",
      )
      .all() as { actor: string | null; category: string; detail: string }[];
    expect(rows.map((r) => [r.actor, r.category])).toEqual([
      ['u_Boss', 'admin.write'],
      [null, 'admin.write'],
    ]);
    expect(JSON.parse(rows[0]!.detail)).toMatchObject({
      issue: 100,
      made: true,
    });
    expect(rows.map((r) => r.detail).join()).not.toContain('ghu_');
  });

  it('stops at a refusal of GitHub, and the next report goes on', async () => {
    let fail = true;
    const flaky = fakeGithub({
      create: async () => {
        if (fail)
          throw new Error('GitHub: the new issue failed with status 500');
        return 9;
      },
    });
    deps = { ...deps, github: flaky.github };
    fault('x');
    await expect(reportErrors(ctx, deps, null)).rejects.toThrow('status 500');
    fail = false;
    expect((await reportErrors(ctx, deps, null)).created).toBe(1);
  });
});
