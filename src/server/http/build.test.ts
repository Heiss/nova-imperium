// The build check (#560): a call of another build than the served one is a
// 409 that tells the client to load again; /healthz and a server without a
// build check nothing.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { start } from '../../test/http.ts';
import { addUser } from '../test-helpers.ts';
import {
  BUILD_HEADER,
  readBuild,
  STALE_BUILD,
  STALE_TEXT,
  staleBuild,
} from './build.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A root with `dist/build-id` holding `text`, or without it for undefined. */
function root(text?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'build-'));
  made.push(dir);
  if (text !== undefined) {
    mkdirSync(path.join(dir, 'dist'));
    writeFileSync(path.join(dir, 'dist/build-id'), text);
  }
  return dir;
}

const request = (headers: Record<string, string>) =>
  ({ headers }) as unknown as IncomingMessage;

describe('the build check (#560)', () => {
  it('reads the build id of the built client, none without one', () => {
    expect(readBuild(root('b1\n'))).toBe('b1');
    expect(readBuild(root('  \n'))).toBeNull();
    expect(readBuild(root())).toBeNull();
  });

  it('finds a call of another build stale, and none without a build', () => {
    expect(staleBuild('b1', request({ [BUILD_HEADER]: 'b1' }))).toBe(false);
    expect(staleBuild('b1', request({ [BUILD_HEADER]: 'b0' }))).toBe(true);
    // A tab of before this deploy sends no header and has no way to recover:
    // only another build id is stale ([V], review of #592).
    expect(staleBuild('b1', request({}))).toBe(false);
    expect(staleBuild(null, request({}))).toBe(false);
    expect(BUILD_HEADER).toBe('x-nova-build');
  });

  it('answers a call of another build with 409 and its code, before any route', async () => {
    const { ctx, call } = await start({ build: 'b1' });
    addUser(ctx, 'Anna');
    const login = { name: 'Anna', password: 'secret1' };
    const r = await call('POST', '/api/login', login, {
      [BUILD_HEADER]: 'b0',
    });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: STALE_TEXT, code: STALE_BUILD });
    const ok = await call('POST', '/api/login', login, {
      [BUILD_HEADER]: 'b1',
    });
    expect(ok.status).toBe(200);
    expect(STALE_TEXT).toBe('Eine neue Version ist da.');
  });

  describe('the line of the log that counts the stale builds (#482 D1, Q39)', () => {
    const served = 'nova-build-0123456789abcdef';
    const previous = 'nova-build-fedcba9876543210';
    const other = 'nova-build-00000000000000aa';

    it('logs the first refused call of a pair of build ids and no later one', async () => {
      const logs: string[] = [];
      const { call } = await start({ build: served, logs });
      await call('GET', '/api/state', undefined, { [BUILD_HEADER]: previous });
      await call('GET', '/api/state', undefined, { [BUILD_HEADER]: previous });
      await call('POST', '/api/action', {}, { [BUILD_HEADER]: previous });
      expect(logs).toEqual([
        `Stale build: GET /api/state (page ${previous}, served ${served})`,
      ]);
    });

    it('logs a new pair once more', async () => {
      const logs: string[] = [];
      const { call } = await start({ build: served, logs });
      await call('GET', '/api/state', undefined, { [BUILD_HEADER]: previous });
      await call('POST', '/api/action', {}, { [BUILD_HEADER]: other });
      await call('POST', '/api/action', {}, { [BUILD_HEADER]: other });
      expect(logs).toEqual([
        `Stale build: GET /api/state (page ${previous}, served ${served})`,
        `Stale build: POST /api/action (page ${other}, served ${served})`,
      ]);
    });

    it('logs a header that has not the shape of an id as unknown, once, whatever it says', async () => {
      const logs: string[] = [];
      const { call } = await start({ build: served, logs });
      await call('GET', '/api/state', undefined, {
        [BUILD_HEADER]: 'forged value; another line',
      });
      await call('GET', '/api/state', undefined, {
        [BUILD_HEADER]: 'something else',
      });
      expect(logs).toEqual([
        `Stale build: GET /api/state (page unknown, served ${served})`,
      ]);
    });

    it('logs nothing for a call of this build, without the header, or of /healthz', async () => {
      const logs: string[] = [];
      const { call } = await start({ build: served, logs });
      await call('GET', '/healthz');
      // /healthz is no call of the game: another build is no reason to refuse it.
      const health = await call('GET', '/healthz', undefined, {
        [BUILD_HEADER]: previous,
      });
      expect(health.status).toBe(200);
      await call('GET', '/api/account/policy');
      await call('GET', '/api/account/policy', undefined, {
        [BUILD_HEADER]: served,
      });
      expect(logs).toEqual([]);
    });

    it('keeps at most 50 pairs: ids forged in the right shape cannot grow the set or the log, one line says so', async () => {
      const logs: string[] = [];
      const { call } = await start({ build: served, logs });
      for (let index = 0; index < 80; index++)
        await call('GET', '/api/state', undefined, {
          [BUILD_HEADER]: `nova-build-${index.toString(16).padStart(16, '0')}`,
        });
      expect(logs).toHaveLength(51);
      expect(logs[49]).toContain(
        'Stale build: GET /api/state (page nova-build-',
      );
      expect(logs[50]).toBe(
        'Stale build: more than 50 pairs of builds seen, no more lines until the server restarts',
      );
    });
  });

  it('lets a call without the header pass: a tab of before the deploy, and a browser that reports on its own', async () => {
    const { ctx, call } = await start({ build: 'b1' });
    addUser(ctx, 'Anna');
    const login = await call('POST', '/api/login', {
      name: 'Anna',
      password: 'secret1',
    });
    expect(login.status).toBe(200);
    // The browser sends a report of the content security policy by itself,
    // without the header of our client (#623): it is recorded, not a 409.
    const report = await call(
      'POST',
      '/api/csp-report',
      {
        'csp-report': {
          'document-uri': 'https://nova.example/',
          'violated-directive': 'script-src-elem',
          'blocked-uri': 'inline',
        },
      },
      { 'user-agent': 'TestBrowser/1', origin: null },
    );
    expect(report).toMatchObject({ status: 200, json: { ok: true } });
    expect(
      ctx.db
        .prepare("SELECT COUNT(*) FROM error_events WHERE action = 'csp'")
        .pluck()
        .get(),
    ).toBe(1);
  });

  it('checks no /healthz, no unknown path and no foreign call first', async () => {
    const { call } = await start({ build: 'b1' });
    expect((await call('GET', '/healthz')).status).toBe(200);
    expect((await call('GET', '/api/none')).status).toBe(404);
    const foreign = await call(
      'POST',
      '/api/login',
      {},
      {
        origin: 'https://evil.example',
      },
    );
    expect(foreign.status).toBe(403);
  });

  it('checks nothing without a build', async () => {
    const { call } = await start();
    expect((await call('GET', '/api/own-activity')).status).toBe(401);
  });
});
