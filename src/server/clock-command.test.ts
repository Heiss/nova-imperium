import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCommand } from './commands.ts';
import { createCtx } from './game/context.ts';
import { openDatabase } from './db/database.ts';
import { Store } from './db/store.ts';
import { testConfig, testCtx } from './test-helpers.ts';

const HOUR = 3_600_000;

// A context without a test `now`: the game clock comes from the database, the
// wall clock from the test.
function setup(instance: 'production' | 'demo' | 'test' = 'demo') {
  const wall = { t: Date.UTC(2026, 11, 4, 12) };
  const ctx = createCtx(new Store(testCtx().db), { wall: () => wall.t });
  const out: string[] = [];
  const err: string[] = [];
  const exec = (...args: string[]) =>
    runCommand(ctx, testConfig({ instance }), null, ['clock', ...args], {
      out: (l) => out.push(l),
      err: (l) => err.push(l),
    });
  return { ctx, wall, out, err, exec };
}

describe('nova clock (#654)', () => {
  it('runs with the wall clock by default', async () => {
    const s = setup();
    expect(await s.exec('status')).toBe(0);
    expect(s.out[0]).toBe('Game clock: running');
    expect(s.ctx.now()).toBe(s.wall.t);
  });

  it('pauses: the game time stands while the wall time runs, audited', async () => {
    const s = setup();
    const at = s.wall.t;
    expect(await s.exec('pause')).toBe(0);
    s.wall.t += 5 * HOUR;
    expect(s.ctx.now()).toBe(at);
    expect(s.ctx.wall()).toBe(at + 5 * HOUR);
    expect(
      s.ctx.admin.auditEvents(
        {
          player: '',
          action: 'clockPause',
          requestId: '',
          reference: '',
          outcome: '',
          since: 0,
          until: Infinity,
          before: Infinity,
        },
        5,
        0,
      ),
    ).toHaveLength(1);
  });

  it('resumes from the moment of the pause: nobody loses time', async () => {
    const s = setup();
    const at = s.wall.t;
    await s.exec('pause');
    s.wall.t += 5 * HOUR;
    expect(await s.exec('resume')).toBe(0);
    expect(s.ctx.now()).toBe(at);
    s.wall.t += HOUR;
    expect(s.ctx.now()).toBe(at + HOUR);
  });

  it('says so when it is already in that state and changes nothing', async () => {
    const s = setup();
    expect(await s.exec('resume')).toBe(0);
    expect(s.out[0]).toBe('The game clock is already running.');
    await s.exec('pause');
    expect(await s.exec('pause')).toBe(0);
    expect(s.out.join('\n')).toContain('already paused');
  });

  it('advances a demo or test instance and reports the lead', async () => {
    for (const instance of ['demo', 'test'] as const) {
      const s = setup(instance);
      expect(await s.exec('advance', '3h')).toBe(0);
      expect(s.ctx.now()).toBe(s.wall.t + 3 * HOUR);
      expect(s.out.join('\n')).toContain('3h ahead of the wall time');
    }
  });

  it('advances a paused clock without starting it', async () => {
    const s = setup();
    const at = s.wall.t;
    await s.exec('pause');
    await s.exec('advance', '1h');
    s.wall.t += HOUR;
    expect(s.ctx.now()).toBe(at + HOUR);
  });

  it('refuses to advance in production and changes nothing', async () => {
    const s = setup('production');
    expect(await s.exec('advance', '3h')).toBe(1);
    expect(s.err[0]).toContain('NOVA_INSTANCE=demo or test');
    expect(s.ctx.now()).toBe(s.wall.t);
    expect(await s.exec('pause')).toBe(0);
  });

  it('refuses a duration that is none', async () => {
    const s = setup();
    expect(await s.exec('advance', 'soon')).toBe(1);
    expect(s.err[0]).toContain('is not a duration');
    expect(s.ctx.now()).toBe(s.wall.t);
  });

  it('knows no other command', async () => {
    const s = setup();
    expect(await s.exec()).toBe(2);
    expect(await s.exec('rewind', '1h')).toBe(2);
    expect(await s.exec('pause', 'now')).toBe(2);
    expect(s.err.every((l) => l.startsWith('Usage: nova clock'))).toBe(true);
  });

  it('is read by another connection to the same file: the server sees what nova wrote', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nova-clock-'));
    const file = path.join(dir, 'nova.db');
    const nova = openDatabase(file);
    const server = openDatabase(file);
    try {
      const wall = { t: Date.UTC(2026, 11, 4, 12) };
      const options = { wall: () => wall.t };
      const novaCtx = createCtx(new Store(nova), options);
      const serverCtx = createCtx(new Store(server), options);
      expect(serverCtx.now()).toBe(wall.t);
      const at = wall.t;
      const io = { out: () => undefined, err: () => undefined };
      await runCommand(novaCtx, testConfig(), null, ['clock', 'pause'], io);
      wall.t += HOUR;
      // The server notices the commit of the other connection at the start
      // of a request or a beat.
      serverCtx.admin.noticeOtherWriters();
      expect(serverCtx.now()).toBe(at);
    } finally {
      nova.close();
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
