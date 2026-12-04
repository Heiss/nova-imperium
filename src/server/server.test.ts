import Database from 'better-sqlite3';
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY } from './audit.ts';
import { tick } from './game/arrival.ts';
import {
  clockBeat,
  databaseFile,
  DB_FILE,
  hourlySweep,
  jobFailure,
  pushFailure,
  startServer,
} from './server.ts';
import { storedScores } from './game/scores.ts';
import { addPlanet, addUser, testConfig, testCtx } from './test-helpers.ts';
import { rewardDayOf } from '../core/daily-reward.ts';

const PUBLIC = path.resolve(import.meta.dirname, '../test/public');

// `launch` holds the option names of the start (cfg, log) once (#727).
const launch = (
  config: ReturnType<typeof testConfig>,
  more: {
    logger?: (message: string) => void;
    dbFile?: string;
    migrate?: (file: string) => Promise<void>;
  } = {},
) =>
  startServer({
    cfg: config,
    publicDir: PUBLIC,
    log: more.logger,
    dbFile: more.dbFile,
    migrate: more.migrate,
  });

describe('server', () => {
  it('creates the data folder, starts, keeps data over a restart and stops', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nova-'));
    try {
      const cfg = testConfig({ dataDir: path.join(dir, 'data') });
      expect(databaseFile(cfg)).toBe(path.join(dir, 'data', DB_FILE));
      const first = await launch(cfg);
      expect(first.port).toBeGreaterThan(0);
      const res = await fetch(`http://127.0.0.1:${first.port}/healthz`);
      expect(await res.json()).toEqual({ ok: true });
      first.ctx!.admin.saveUniverse({
        ...first.ctx!.admin.universe(),
        speed: 7,
      });
      // A setting written by another connection (the CLI) shows from the next request (#480, D5).
      const admin = first.ctx!.admin;
      expect(admin.setting('cache-probe')).toBeUndefined();
      const other = new Database(databaseFile(cfg));
      other.exec("INSERT INTO settings (key, value) VALUES ('cache-probe', 5)");
      other.close();
      expect(admin.setting('cache-probe')).toBeUndefined();
      await fetch(`http://127.0.0.1:${first.port}/healthz`);
      expect(admin.setting('cache-probe')).toBe(5);
      await first.stop();
      const second = await launch(cfg);
      expect(second.ctx!.admin.universe().speed).toBe(7);
      await second.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tells the players about a new version at the start and serves the news', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nova-'));
    try {
      const cfg = testConfig({ dataDir: path.join(dir, 'data') });
      const logs: string[] = [];
      const versions = [
        {
          version: '26.11.1',
          date: '12.11.2026',
          entries: [{ kind: 'neu' as const, text: 'Neuigkeiten.' }],
        },
      ];
      const first = await startServer({
        cfg,
        publicDir: PUBLIC,
        log: (m) => logs.push(m),
        news: { version: '26.11.0', versions },
      });
      first
        .ctx!.db.prepare(
          "INSERT INTO users (id, name, salt, pw_hash, created) VALUES ('u1', 'Anna', 's', 'h', 0)",
        )
        .run();
      await first.stop();
      const second = await startServer({
        cfg,
        publicDir: PUBLIC,
        log: (m) => logs.push(m),
        news: { version: '26.11.1', versions },
      });
      expect(second.ctx!.reports.ofPlayer('u1')).toMatchObject([
        { title: 'Neu in Version 26.11.1' },
      ]);
      expect(logs).toEqual(['Told 1 players about version 26.11.1.']);
      await second.stop();
      const third = await launch(cfg);
      expect(third.ctx!.reports.ofPlayer('u1')).toHaveLength(1);
      await third.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates a mailer when SMTP is set', async () => {
    const cfg = testConfig({
      smtp: {
        host: '127.0.0.1',
        port: 1,
        tls: 'false',
        username: '',
        password: '',
        from: 'a@b.c',
      },
    });
    const s = await startServer({ cfg, publicDir: PUBLIC, dbFile: ':memory:' });
    await s.stop();
  });

  it('logs a failed background job as before and records it (#126)', () => {
    const ctx = testCtx();
    const logs: unknown[][] = [];
    const log = (...args: unknown[]) => logs.push(args);
    const error = new Error('broken');
    jobFailure(ctx, log, 'arrival', '26.11.21')('Fleet f1 failed', error);
    jobFailure(ctx, log, 'tick')('Tick failed', 'x');
    expect(logs).toEqual([
      ['Fleet f1 failed', error],
      ['Tick failed', 'x'],
    ]);
    expect(
      ctx.db
        .prepare('SELECT kind, action, version, message FROM error_events')
        .all(),
    ).toEqual([
      {
        kind: 'server',
        action: 'arrival',
        version: '26.11.21',
        message: 'Fleet f1 failed: Error: broken',
      },
      {
        kind: 'server',
        action: 'tick',
        version: '',
        message: 'Tick failed: x',
      },
    ]);
  });

  it('records a fleet that fails on arrival (#126)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.db
      .prepare(
        `INSERT INTO fleets VALUES ('f1', 'u_Anna', 'p1', 1, 1, 1, 'p2', 1, 1, 2,
          'transport', 0, 0, 0, 0, 1, 2, 'out', 0, 0, 0, 0, NULL, NULL, 0, 1)`,
      )
      .run();
    const broken = {
      ...ctx,
      planets: Object.create(ctx.planets, {
        get: {
          value: () => {
            throw new Error('lost planet');
          },
        },
      }) as typeof ctx.planets,
    };
    expect(
      tick(
        broken,
        jobFailure(ctx, () => {}, 'arrival'),
      ),
    ).toBe(1);
    expect(
      ctx.db.prepare('SELECT action, message FROM error_events').all(),
    ).toEqual([
      {
        action: 'arrival',
        message: 'Fleet f1 failed and was removed: Error: lost planet',
      },
    ]);
  });
});

// The background jobs of the running server (issue #126): each failure is
// logged as before and lands in the error log.
describe('background jobs', () => {
  const errors = (ctx: ReturnType<typeof testCtx>) =>
    ctx.db.prepare('SELECT action, version, message FROM error_events').all();
  const addFleet = (ctx: ReturnType<typeof testCtx>, state: string) =>
    ctx.db
      .prepare(
        `INSERT INTO fleets VALUES ('f1', 'u_Anna', 'p1', 1, 1, 1, 'p2', 1, 1, 2,
          'transport', 0, 0, 0, 0, 1, 2, ?, 0, 0, 0, 0, NULL, NULL, 0, 1)`,
      )
      .run(state);

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a clock beat lands due fleets quietly', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addFleet(ctx, 'back');
    const log = vi.fn();
    clockBeat(ctx, log, '26.11.21');
    expect(ctx.fleets.get('f1')).toBeNull();
    expect(log).not.toHaveBeenCalled();
    expect(errors(ctx)).toEqual([]);
  });

  it('a clock beat records a failed arrival and a failed tick', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addFleet(ctx, 'out');
    const log = vi.fn();
    vi.spyOn(ctx.planets, 'get').mockImplementation(() => {
      throw new Error('lost planet');
    });
    clockBeat(ctx, log, '26.11.21');
    const broken = new Error('no fleets');
    vi.spyOn(ctx.fleets, 'nextDue').mockImplementation(() => {
      throw broken;
    });
    clockBeat(ctx, log, null);
    expect(log.mock.calls).toEqual([
      ['Fleet f1 failed and was removed', expect.any(Error)],
      ['Tick failed', broken],
    ]);
    expect(errors(ctx)).toEqual([
      {
        action: 'arrival',
        version: '26.11.21',
        message: 'Fleet f1 failed and was removed: Error: lost planet',
      },
      { action: 'tick', version: '', message: 'Tick failed: Error: no fleets' },
    ]);
  });

  it('a clock beat makes the pass of the highscore at its slot and records a failed one (#405)', () => {
    const at = (h: number, m: number) => Date.UTC(2026, 10, 25, h, m);
    const ctx = testCtx(at(0, 0));
    addUser(ctx, 'Anna');
    const log = vi.fn();
    clockBeat(ctx, log, null);
    expect(storedScores(ctx).at).toBe(at(0, 0));
    ctx.clock.t = at(0, 5);
    clockBeat(ctx, log, null);
    // Made by the beat at 00:05 UTC, not by the reader after it.
    ctx.clock.t = at(0, 30);
    expect(storedScores(ctx).at).toBe(at(0, 5));
    const broken = new Error('no players');
    vi.spyOn(ctx.players, 'all').mockImplementation(() => {
      throw broken;
    });
    ctx.clock.t = at(8, 5);
    clockBeat(ctx, log, '26.11.25');
    expect(log.mock.calls).toEqual([['Highscore pass failed', broken]]);
    expect(errors(ctx)).toEqual([
      {
        action: 'scores',
        version: '26.11.25',
        message: 'Highscore pass failed: Error: no players',
      },
    ]);
  });

  it('a clock beat fixes the median of the daily reward and records a failed one (#479)', () => {
    const at = Date.UTC(2026, 10, 25, 0, 5);
    const ctx = testCtx(at);
    const anna = addUser(ctx, 'Anna');
    addPlanet(ctx, anna.id);
    const log = vi.fn();
    clockBeat(ctx, log, null);
    expect(ctx.rewardDays.get(rewardDayOf(at))?.at).toBe(at);
    const broken = new Error('no median');
    vi.spyOn(ctx.rewardDays, 'get').mockImplementation(() => {
      throw broken;
    });
    clockBeat(ctx, log, '26.11.25');
    expect(log.mock.calls).toEqual([['Daily reward median failed', broken]]);
    expect(errors(ctx)).toEqual([
      {
        action: 'daily',
        version: '26.11.25',
        message: 'Daily reward median failed: Error: no median',
      },
    ]);
  });

  it('the hourly sweep purges sessions, audit and error log, surveys and the app', () => {
    const ctx = testCtx(40 * DAY);
    addUser(ctx, 'Anna');
    // Surveys of #190: the one of day 9 expires after 30 days, day 10 not yet.
    ctx.surveys.add({
      id: 'v1',
      g: 1,
      s: 1,
      p: 1,
      temp: 0,
      diameter: 9000,
      created: 9 * DAY,
    });
    ctx.surveys.add({
      id: 'v2',
      g: 1,
      s: 1,
      p: 2,
      temp: 0,
      diameter: 9000,
      created: 10 * DAY,
    });
    ctx.db.exec(`
      INSERT INTO sessions VALUES ('old', 'u_Anna', ${40 * DAY}),
        ('new', 'u_Anna', ${40 * DAY + 1});
      INSERT INTO audit_events (time, category, action, outcome, detail)
      VALUES (1, 'system', 'old', 'ok', '{}');
      INSERT INTO error_events (kind, time, first, action, page, version,
        browser, message, detail, report)
      VALUES ('server', 1, 1, 'old', '', '', '', '', '', '');
    `);
    // An attack union past its arrival with no fleet out ends (#466).
    ctx.unions.save({
      id: 'un1',
      leader: 'u_Anna',
      lead: 'un1',
      target: 'p1_1_1',
      toC: { g: 1, s: 1, p: 1 },
      arr: 40 * DAY,
    });
    const sweepApp = vi.fn();
    const log = vi.fn();
    hourlySweep(ctx, sweepApp, log, null);
    expect(ctx.unions.get('un1')).toBeNull();
    expect(
      ctx.db.prepare('SELECT token_hash FROM sessions').pluck().all(),
    ).toEqual(['new']);
    expect(
      ctx.db.prepare('SELECT COUNT(*) FROM audit_events').pluck().get(),
    ).toBe(0);
    expect(errors(ctx)).toEqual([]);
    expect(ctx.surveys.get({ g: 1, s: 1, p: 1 })).toBeNull();
    expect(ctx.surveys.get({ g: 1, s: 1, p: 2 })).not.toBeNull();
    expect(sweepApp).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });

  it('a failed sweep is logged and recorded instead of thrown', () => {
    const ctx = testCtx();
    const log = vi.fn();
    const broken = new Error('sweep broke');
    hourlySweep(
      ctx,
      () => {
        throw broken;
      },
      log,
      '26.11.21',
    );
    expect(log.mock.calls).toEqual([['Sweep failed', broken]]);
    expect(errors(ctx)).toEqual([
      {
        action: 'sweep',
        version: '26.11.21',
        message: 'Sweep failed: Error: sweep broke',
      },
    ]);
  });

  it('a failed push delivery keeps its short console line', () => {
    const ctx = testCtx();
    const log = vi.fn();
    pushFailure(ctx, log, '26.11.21')(new Error('gone'));
    expect(log.mock.calls).toEqual([['Web Push delivery failed']]);
    expect(errors(ctx)).toEqual([
      { action: 'push', version: '26.11.21', message: 'Error: gone' },
    ]);
  });

  it('the running server beats every second, sweeps every hour and stops both', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const logs: unknown[][] = [];
    const s = await startServer({
      cfg: testConfig(),
      publicDir: PUBLIC,
      dbFile: ':memory:',
      mailer: null,
      log: (...args) => logs.push(args),
    });
    const ctx = s.ctx!;
    // The tick reads the next due fleet (#556, 2).
    const due = vi.spyOn(ctx.fleets, 'nextDue');
    const purge = vi.spyOn(ctx.players, 'purgeSessions');
    vi.advanceTimersByTime(999);
    expect(due).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(due).toHaveBeenCalledTimes(1);
    expect(purge).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3600000 - 1000);
    expect(purge).toHaveBeenCalledTimes(1);
    expect(due).toHaveBeenCalledTimes(3600);
    await s.stop();
    vi.advanceTimersByTime(2 * 3600000);
    expect(due).toHaveBeenCalledTimes(3600);
    expect(purge).toHaveBeenCalledTimes(1);
    expect(logs).toEqual([]);
  });
});

describe('the start and the stop', () => {
  afterEach(() => vi.restoreAllMocks());

  it('makes a database file of an older version private before it opens it (#622)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'nova-'));
    try {
      const dbPath = path.join(folder, DB_FILE);
      writeFileSync(dbPath, '');
      chmodSync(dbPath, 0o644);
      databaseFile(testConfig({ dataDir: folder }));
      expect(statSync(dbPath).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('notices the writes of other connections at every beat', () => {
    const context = testCtx();
    const notice = vi.spyOn(context.admin, 'noticeOtherWriters');
    const before = notice.mock.calls.length;
    clockBeat(context, () => {}, null);
    // The beat asks once itself; what it runs asks as well (3 calls in all).
    expect(notice.mock.calls.length - before).toBe(3);
  });

  it('sets the timeouts of a request and of its headers, and closes the database at the stop', async () => {
    const running = await launch(testConfig(), { dbFile: ':memory:' });
    expect(running.server.requestTimeout).toBe(30000);
    expect(running.server.headersTimeout).toBe(20000);
    expect(running.ctx!.db.open).toBe(true);
    await running.stop();
    expect(running.ctx!.db.open).toBe(false);
    expect(running.server.listening).toBe(false);
  });

  it('closes a connection that is kept alive when it stops', async () => {
    const running = await launch(testConfig(), { dbFile: ':memory:' });
    const { Agent, request } = await import('node:http');
    const agent = new Agent({ keepAlive: true });
    await new Promise<void>((resolve) => {
      request(
        {
          port: running.port,
          host: '127.0.0.1',
          path: '/healthz',
          agent,
        },
        (answer) => {
          answer.resume();
          answer.on('end', resolve);
        },
      ).end();
    });
    await running.stop();
    expect(running.server.listening).toBe(false);
    agent.destroy();
  });

  it('answers „Wartung“ after a refused migration and logs it to the console', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const running = await launch(testConfig(), {
      dbFile: ':memory:',
      migrate: () => Promise.reject(new Error('boom')),
    });
    expect(errors).toHaveBeenCalledWith(
      'Nova Imperium stays in maintenance: boom',
      '',
    );
    expect(running.ctx).toBeNull();
    const answer = await fetch(`http://127.0.0.1:${running.port}/`);
    expect(answer.status).toBe(503);
    expect(answer.headers.get('nova-maintenance')).toBe('stopped');
    await running.stop();
  });

  it('does not start with a key that does not open what is stored, and closes the database (#620)', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'nova-'));
    try {
      const config = testConfig({ dataDir: path.join(folder, 'data') });
      const first = await launch(config);
      first
        .ctx!.db.prepare(
          "INSERT INTO users (id, name, salt, pw_hash, created) VALUES ('u1', 'Anna', 's', 'h', 0)",
        )
        .run();
      first
        .ctx!.db.prepare(
          "INSERT INTO totp (user_id, secret, created) VALUES ('u1', 'plain', 0)",
        )
        .run();
      await first.stop();
      const logs: string[] = [];
      const second = await launch(config, {
        logger: (message) => logs.push(message),
      });
      // The plain secret is sealed with the key of the config.
      expect(logs).toContain('Sealed 1 stored secrets with the data key.');
      await second.stop();
      await expect(
        launch({ ...config, dataKey: Buffer.alloc(32, 9) }),
      ).rejects.toThrow('The data key does not open');
      // The database was closed: a third start with the right key works.
      await (await launch(config)).stop();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
