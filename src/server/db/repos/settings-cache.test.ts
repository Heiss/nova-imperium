// The settings are kept until one is written (#480, D5): a state build asked
// for them over a hundred times. A write through the repository drops them, a
// write of another connection (the `nova` CLI, the seed of the E2E tests)
// shows from the next `noticeOtherWriters` (`PRAGMA data_version`), and what a
// transaction writes is never kept before it is committed.
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../database.ts';
import { testCtx } from '../../test-helpers.ts';

const PROBE = 'cache-probe';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

/** A context on a database file, and a second connection to it, as the CLI has. */
function onAFile() {
  const folder = mkdtempSync(path.join(tmpdir(), 'nova-settings-'));
  folders.push(folder);
  const file = path.join(folder, 'game.db');
  const context = testCtx(1_000_000, 42, openDatabase(file));
  const other = new Database(file);
  other.pragma('busy_timeout = 5000');
  return { context, other };
}

/** A write that does not go through the repository: it cannot drop what is kept. */
function writeBehind(
  connection: { exec: (query: string) => unknown },
  value: number,
): void {
  connection.exec(
    `INSERT INTO settings (key, value) VALUES ('${PROBE}', ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
}

describe('the kept settings (#480, D5)', () => {
  it('are read once: a second read asks the database nothing', () => {
    const context = testCtx();
    context.admin.putSettings([[PROBE, 1]]);
    expect(context.admin.setting(PROBE)).toBe(1);
    writeBehind(context.db, 2);
    expect(context.admin.setting(PROBE)).toBe(1);
    expect(context.admin.universe()).toEqual(context.admin.universe());
  });

  it('are dropped by a write through the repository', () => {
    const context = testCtx();
    context.admin.putSettings([[PROBE, 1]]);
    expect(context.admin.setting(PROBE)).toBe(1);
    context.admin.putSettings([[PROBE, 3]]);
    expect(context.admin.setting(PROBE)).toBe(3);
    const universe = context.admin.universe();
    expect(context.admin.universe().speed).toBe(universe.speed);
    context.admin.saveUniverse({ ...universe, speed: universe.speed + 1 });
    expect(context.admin.universe().speed).toBe(universe.speed + 1);
  });

  it('give a copy of the universe that its caller may change', () => {
    const context = testCtx();
    const first = context.admin.universe();
    const speed = first.speed;
    first.speed = speed + 5;
    // The change of the caller reaches neither the next universe nor the kept settings.
    const second = context.admin.universe();
    expect(second).not.toBe(first);
    expect(second.speed).toBe(speed);
    second.speed = speed + 9;
    expect(context.admin.universe().speed).toBe(speed);
  });

  it('do not keep what a rolled-back transaction wrote', () => {
    const context = testCtx();
    context.admin.putSettings([[PROBE, 1]]);
    expect(context.admin.setting(PROBE)).toBe(1);
    expect(() =>
      context.tx(() => {
        context.admin.putSettings([[PROBE, 2]]);
        expect(context.admin.setting(PROBE)).toBe(2);
        throw new Error('rolled back');
      }),
    ).toThrow('rolled back');
    expect(context.admin.setting(PROBE)).toBe(1);
  });

  it('are not kept when they are read inside a transaction', () => {
    const context = testCtx();
    context.tx(() => {
      expect(context.admin.setting(PROBE)).toBeUndefined();
      writeBehind(context.db, 4);
      expect(context.admin.setting(PROBE)).toBe(4);
    });
    expect(context.admin.setting(PROBE)).toBe(4);
  });

  it('show the write of a second connection from the next notice, not before', () => {
    const { context, other } = onAFile();
    context.admin.noticeOtherWriters();
    context.admin.putSettings([[PROBE, 1]]);
    expect(context.admin.setting(PROBE)).toBe(1);
    writeBehind(other, 7);
    // Kept: nobody asked whether another connection wrote.
    expect(context.admin.setting(PROBE)).toBe(1);
    context.admin.noticeOtherWriters();
    expect(context.admin.setting(PROBE)).toBe(7);
    other.close();
    context.db.close();
  });

  it('show the write of a second connection inside a transaction too, as a read of the database does', () => {
    const { context, other } = onAFile();
    context.admin.noticeOtherWriters();
    context.admin.putSettings([[PROBE, 1]]);
    expect(context.admin.setting(PROBE)).toBe(1);
    writeBehind(other, 2);
    // A transaction reserves the writer first and sees what is committed.
    expect(context.tx(() => context.admin.setting(PROBE))).toBe(2);
    other.close();
    context.db.close();
  });

  it('keep what they are when no other connection has written', () => {
    const { context, other } = onAFile();
    context.admin.putSettings([[PROBE, 1]]);
    context.admin.noticeOtherWriters();
    expect(context.admin.setting(PROBE)).toBe(1);
    writeBehind(context.db, 2);
    context.admin.noticeOtherWriters();
    // A write of this connection does not change `data_version`.
    expect(context.admin.setting(PROBE)).toBe(1);
    other.close();
    context.db.close();
  });
});
