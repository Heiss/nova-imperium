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
    expect(staleBuild('b1', request({}))).toBe(true);
    expect(staleBuild(null, request({}))).toBe(false);
    expect(BUILD_HEADER).toBe('x-nova-build');
  });

  it('answers a call of another build with 409 and its code, before any route', async () => {
    const { ctx, call } = await start({ build: 'b1' });
    addUser(ctx, 'Anna');
    const login = { name: 'Anna', password: 'secret1' };
    for (const headers of [{}, { [BUILD_HEADER]: 'b0' }] as Record<
      string,
      string
    >[]) {
      const r = await call('POST', '/api/login', login, headers);
      expect(r.status).toBe(409);
      expect(r.json).toEqual({ error: STALE_TEXT, code: STALE_BUILD });
    }
    const ok = await call('POST', '/api/login', login, {
      [BUILD_HEADER]: 'b1',
    });
    expect(ok.status).toBe(200);
    expect(STALE_TEXT).toBe(
      'Eine neue Version ist da – bitte die Seite neu laden.',
    );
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
