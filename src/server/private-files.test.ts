// The files of the server are private (#622, owner, 2026-12-01): the database,
// its journal and the backup before a migration are readable for the user of
// the server only (0600), whatever umask the process was started with. The
// real processes run, as the umask belongs to a process.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './db/database.ts';
import { MIGRATIONS } from './db/schema.ts';
import { SALT_FILE } from './address-salt.ts';
import { tightenDataFiles } from './private-files.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nova-private-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const env = (port: number): NodeJS.ProcessEnv => ({
  ...process.env,
  NOVA_PUBLIC_URL: `http://localhost:${port}`,
  NOVA_PORT: String(port),
  NOVA_HOST: '127.0.0.1',
  NOVA_DATA_DIR: dir,
  NOVA_EMAIL_LOGIN_CODES: '0',
  NOVA_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
});

/** The permission bits of every file of the data folder. */
const modes = (): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir).map((name) => [
      name,
      (statSync(path.join(dir, name)).mode & 0o777).toString(8),
    ]),
  );

describe('the files of an earlier version (review of #574)', () => {
  it('are tightened: the database and its backups, and the salt of the account watch', () => {
    for (const name of [
      'nova.sqlite',
      'nova.sqlite-wal',
      SALT_FILE,
      'other.txt',
    ]) {
      writeFileSync(path.join(dir, name), 'x');
      chmodSync(path.join(dir, name), 0o644);
    }
    expect(tightenDataFiles(dir)).toBe(3);
    expect(modes()).toEqual({
      'nova.sqlite': '600',
      'nova.sqlite-wal': '600',
      [SALT_FILE]: '600',
      'other.txt': '644',
    });
    expect(tightenDataFiles(dir)).toBe(3);
  });
});

describe('the files of the data folder', () => {
  it('are 0600 after a start of the server with a permissive umask, the backup of a migration too', async () => {
    // An older database: the start migrates it and keeps a backup first.
    const file = path.join(dir, 'nova.sqlite');
    openDatabase(file, MIGRATIONS.slice(0, MIGRATIONS.length - 1)).close();
    const child = spawn(
      'sh',
      ['-c', 'umask 022 && exec node src/server/main.ts'],
      { env: env(8099) },
    );
    let stdout = '';
    child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
    try {
      for (let i = 0; i < 300 && !stdout.includes('listens on'); i++)
        await new Promise((r) => setTimeout(r, 100));
      expect(stdout).toContain('listens on');
      const found = modes();
      expect(Object.keys(found).some((n) => n.endsWith('.bak'))).toBe(true);
      for (const [name, mode] of Object.entries(found))
        expect(mode, name).toBe('600');
    } finally {
      child.kill();
      await new Promise((r) => child.once('exit', r));
    }
  }, 60_000);

  it('are 0600 when the operator command `nova` creates them', () => {
    const result = spawnSync(
      'sh',
      ['-c', 'umask 022 && exec node src/server/cli.ts admins'],
      { env: env(8100), encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(0);
    const found = modes();
    expect(Object.keys(found)).toContain('nova.sqlite');
    for (const [name, mode] of Object.entries(found))
      expect(mode, name).toBe('600');
  }, 60_000);
});
