import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './db/database.ts';
import { Store } from './db/store.ts';
import { type Output, runCommand } from './commands.ts';
import { createCtx } from './game/context.ts';
import { testConfig, testCtx } from './test-helpers.ts';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 4, 12);

/** The two channels of the command, filled by name (the names are the contract of `Output`). */
function channels(lines: string[], errors: string[]): Output {
  return Object.fromEntries([
    ['out', (line: string) => lines.push(line)],
    ['err', (line: string) => errors.push(line)],
  ]) as unknown as Output;
}

// A context without a test `now`: the game clock comes from the database, the
// wall clock from the test.
function setup(instance: 'production' | 'demo' | 'test' = 'demo') {
  const wall = { millis: START };
  const game = createCtx(new Store(testCtx().db), {
    wall: () => wall.millis,
  });
  const lines: string[] = [];
  const errors: string[] = [];
  const exec = (...words: string[]) =>
    runCommand(
      game,
      testConfig({ instance }),
      null,
      ['clock', ...words],
      channels(lines, errors),
    );
  return { game, wall, lines, errors, exec };
}

describe('nova clock (#654)', () => {
  it('runs with the wall clock by default', async () => {
    const clock = setup();
    expect(await clock.exec('status')).toBe(0);
    expect(clock.lines[0]).toBe('Game clock: running');
    expect(clock.game.now()).toBe(START);
  });

  it('pauses: the game time stands while the wall time runs, audited', async () => {
    const clock = setup();
    expect(await clock.exec('pause')).toBe(0);
    clock.wall.millis += 5 * HOUR;
    expect(clock.game.now()).toBe(START);
    expect(clock.game.wall()).toBe(START + 5 * HOUR);
    const filter = {
      player: '',
      action: 'clockPause',
      requestId: '',
      reference: '',
      outcome: '',
      since: 0,
      until: Infinity,
      before: Infinity,
    };
    expect(clock.game.admin.auditEvents(filter, 5, 0)).toHaveLength(1);
  });

  it('resumes from the moment of the pause: nobody loses time', async () => {
    const clock = setup();
    await clock.exec('pause');
    clock.wall.millis += 5 * HOUR;
    expect(await clock.exec('resume')).toBe(0);
    expect(clock.game.now()).toBe(START);
    clock.wall.millis += HOUR;
    expect(clock.game.now()).toBe(START + HOUR);
  });

  it('says so when it is already in that state and changes nothing', async () => {
    const clock = setup();
    expect(await clock.exec('resume')).toBe(0);
    expect(clock.lines[0]).toBe('The game clock is already running.');
    await clock.exec('pause');
    expect(await clock.exec('pause')).toBe(0);
    expect(clock.lines.join('\n')).toContain('already paused');
  });

  it('advances a demo or test instance and reports the lead', async () => {
    for (const instance of ['demo', 'test'] as const) {
      const clock = setup(instance);
      expect(await clock.exec('advance', '3h')).toBe(0);
      expect(clock.game.now()).toBe(START + 3 * HOUR);
      expect(clock.lines.join('\n')).toContain('3h ahead of the wall time');
    }
  });

  it('advances a paused clock without starting it', async () => {
    const clock = setup();
    await clock.exec('pause');
    await clock.exec('advance', '1h');
    clock.wall.millis += HOUR;
    expect(clock.game.now()).toBe(START + HOUR);
  });

  it('refuses to advance in production and changes nothing', async () => {
    const clock = setup('production');
    expect(await clock.exec('advance', '3h')).toBe(1);
    expect(clock.errors[0]).toContain('NOVA_INSTANCE=demo or test');
    expect(clock.game.now()).toBe(START);
    expect(await clock.exec('pause')).toBe(0);
  });

  it('refuses a duration that is none', async () => {
    const clock = setup();
    expect(await clock.exec('advance', 'soon')).toBe(1);
    expect(clock.errors[0]).toContain('is not a duration');
    expect(clock.game.now()).toBe(START);
  });

  it('knows no other command', async () => {
    const clock = setup();
    expect(await clock.exec()).toBe(2);
    expect(await clock.exec('rewind', '1h')).toBe(2);
    expect(await clock.exec('pause', 'now')).toBe(2);
    expect(
      clock.errors.every((line) => line.startsWith('Usage: nova clock')),
    ).toBe(true);
  });

  it('is read by another connection to the same file: the server sees what nova wrote', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'nova-clock-'));
    const file = path.join(folder, 'nova.db');
    const nova = openDatabase(file);
    const server = openDatabase(file);
    try {
      const wall = { millis: START };
      const options = { wall: () => wall.millis };
      const novaCtx = createCtx(new Store(nova), options);
      const serverCtx = createCtx(new Store(server), options);
      expect(serverCtx.now()).toBe(START);
      await runCommand(
        novaCtx,
        testConfig(),
        null,
        ['clock', 'pause'],
        channels([], []),
      );
      wall.millis += HOUR;
      // The server notices the commit of the other connection at the start
      // of a request or a beat.
      serverCtx.admin.noticeOtherWriters();
      expect(serverCtx.now()).toBe(START);
    } finally {
      nova.close();
      server.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
