// The operator commands of #594 (owner, 2026-12-01) that work without a shell
// in the container: `docker compose exec app nova <command>`. They work on
// the files of the data folder, also while the server is stopped after a
// refused migration, and never start a migration themselves. Each one is
// audited as `source: operator` where the database can take the entry.
import {
  closeSync,
  copyFileSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { spawn } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDatabaseBusy, openDatabase } from './db/database.ts';
import { MIGRATIONS } from './db/schema.ts';
import { operatorCommand, type Host } from './operator.ts';
import { SECRETS, SETTINGS } from './config.ts';
import { testConfig } from './test-helpers.ts';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nova-operator-'));
  file = path.join(dir, 'nova.sqlite');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const cfg = () => testConfig({ dataDir: dir, port: 8123 });
const host = (): Host => ({
  root: dir,
  uid: () => 1,
  fetch: async () => ({ ok: true }),
  readFile: () => '',
  now: () => 0,
});

interface Run {
  code: number | null;
  out: string[];
  err: string[];
}

/** The readings of the clock the next run gets first; after them it stands still. */
const ticks: number[] = [];
/** Called at every reading of the clock: the test looks at the state of the lock then. */
let atTick: (() => void) | undefined;
beforeEach(() => {
  ticks.length = 0;
  atTick = undefined;
});

async function run(args: string[], host: Partial<Host> = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await operatorCommand(
    cfg(),
    args,
    { out: (l) => out.push(l), err: (l) => err.push(l) },
    {
      root: dir,
      uid: () => 1000,
      fetch: async () => ({ ok: true }),
      readFile: () => '',
      now: () => {
        atTick?.();
        return ticks.shift() ?? Date.UTC(2026, 11, 2, 3, 4, 5);
      },
      ...host,
    },
  );
  return { code, out, err };
}

/** A database of the current schema with Anna, her planet and a fleet. */
function seed(): void {
  const db = openDatabase(file);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES ('u_Anna', 'Anna', 's', 'h', 1);
  `);
  db.close();
}

const auditActions = (): { action: string; detail: string }[] => {
  const db = new Database(file, { readonly: true });
  try {
    return db
      .prepare('SELECT action, detail FROM audit_events ORDER BY id')
      .all() as { action: string; detail: string }[];
  } finally {
    db.close();
  }
};

describe('commands that need no database', () => {
  it('takes the words after the command as it names them, and leaves the rest', async () => {
    seed();
    expect((await run(['db', 'check', 'more'])).code).toBe(0);
    expect(
      (await run(['health', '--cmdline'], { readFile: () => 'a\0b' })).out,
    ).toEqual(['a b']);
  });

  it('knows its command: anything else is left to the other commands', async () => {
    expect((await run(['admins'])).code).toBeNull();
    // A word of Object.prototype is no command.
    expect((await run(['constructor'])).code).toBeNull();
    expect((await run(['config'])).code).toBeNull();
    expect((await run([])).code).toBeNull();
  });

  it('`nova version` names the version of the image, or says it is a development tree', async () => {
    writeFileSync(path.join(dir, 'VERSION'), '26.12.0\n');
    expect(await run(['version'])).toEqual({
      code: 0,
      out: ['26.12.0'],
      err: [],
    });
    rmSync(path.join(dir, 'VERSION'));
    expect(await run(['version'])).toEqual({
      code: 0,
      out: ['development'],
      err: [],
    });
  });

  it('`nova whoami` prints nothing where the system knows no user id', async () => {
    expect(await run(['whoami'], { uid: () => undefined })).toEqual({
      code: 0,
      out: [''],
      err: [],
    });
  });

  it('`nova whoami` prints the numeric user id the server runs as', async () => {
    expect(await run(['whoami'], { uid: () => 1000 })).toEqual({
      code: 0,
      out: ['1000'],
      err: [],
    });
  });

  it('`nova config check` prints the effective settings and never a secret', async () => {
    const r = await run(['config', 'check']);
    expect(r.code).toBe(0);
    const text = r.out.join('\n');
    expect(text).toContain('NOVA_PORT=8123');
    expect(text).toContain(`NOVA_DATA_DIR=${dir}`);
    expect(text).toContain('SMTP_PASSWORD=unset');
  });

  it('`nova config check` lists every setting with the value of the server', async () => {
    const out: string[] = [];
    await operatorCommand(
      testConfig({
        dataDir: '/data',
        port: 8123,
        host: '0.0.0.0',
        publicUrl: 'https://game.example.org',
        trustProxy: true,
        emailLoginCodes: true,
        webPush: true,
        sessionDays: 11,
        passwordMinLength: 12,
        inviteDays: 5,
        rateLimitAttempts: 7,
        rateLimitMinutes: 3,
        smtp: {
          host: 'mail.example.org',
          port: 587,
          tls: 'starttls',
          username: 'login',
          password: 'geheim',
          from: 'game@example.org',
        },
      }),
      ['config', 'check', 'ignored'],
      { out: (l) => out.push(l), err: () => undefined },
      host(),
    );
    // The order of SETTINGS in config.ts (review of #635).
    expect(out).toEqual([
      'NOVA_PUBLIC_URL=https://game.example.org',
      'NOVA_HOST=0.0.0.0',
      'NOVA_DATA_DIR=/data',
      'NOVA_TRUST_PROXY=1',
      'NOVA_EMAIL_LOGIN_CODES=1',
      'NOVA_WEB_PUSH=1',
      'NOVA_INSTANCE=production',
      'NOVA_PORT=8123',
      'NOVA_SESSION_DAYS=11',
      'NOVA_PASSWORD_MIN_LENGTH=12',
      'NOVA_INVITE_DAYS=5',
      'NOVA_RATE_LIMIT_ATTEMPTS=7',
      'NOVA_RATE_LIMIT_MINUTES=3',
      'SMTP_HOST=mail.example.org',
      'SMTP_PORT=587',
      'SMTP_TLS=starttls',
      'SMTP_USERNAME=set',
      'SMTP_PASSWORD=set',
      'MAIL_FROM=game@example.org',
      'NOVA_DATA_KEY=set',
    ]);
  });

  it('`nova config check` without a mail server names the mail settings empty', async () => {
    const r = await run(['config', 'check']);
    expect(r.out.slice(-7)).toEqual([
      'SMTP_HOST=',
      'SMTP_PORT=',
      'SMTP_TLS=',
      'SMTP_USERNAME=unset',
      'SMTP_PASSWORD=unset',
      'MAIL_FROM=',
      'NOVA_DATA_KEY=set',
    ]);
    expect(r.out).toContain('NOVA_TRUST_PROXY=0');
    expect(r.out).toContain('NOVA_WEB_PUSH=0');
  });

  it('`nova config check` shows that a mail password is set, not what it is', async () => {
    const out: string[] = [];
    await operatorCommand(
      testConfig({
        dataDir: dir,
        smtp: {
          host: 'mail.example.org',
          port: 465,
          tls: 'true',
          username: 'u',
          password: 'geheim',
          from: 'a@b.org',
        },
      }),
      ['config', 'check'],
      { out: (l) => out.push(l), err: () => undefined },
      {
        root: dir,
        uid: () => 1,
        fetch: async () => ({ ok: true }),
        readFile: () => '',
        now: () => 0,
      },
    );
    const text = out.join('\n');
    expect(text).toContain('SMTP_HOST=mail.example.org');
    expect(text).toContain('SMTP_PASSWORD=set');
    expect(text).not.toContain('geheim');
  });

  it('`nova health` asks /healthz of this server and answers by its exit code', async () => {
    const asked: string[] = [];
    const ok = await run(['health'], {
      fetch: async (url) => (asked.push(url), { ok: true }),
    });
    expect(asked).toEqual(['http://127.0.0.1:8123/healthz']);
    expect(ok).toEqual({ code: 0, out: ['ok'], err: [] });
    const down = await run(['health'], { fetch: async () => ({ ok: false }) });
    expect(down).toEqual({
      code: 1,
      out: [],
      err: ['not healthy: /healthz did not answer ok'],
    });
    const refused = await run(['health'], {
      fetch: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(refused).toEqual({
      code: 1,
      out: [],
      err: ['not healthy: ECONNREFUSED'],
    });
  });

  it('`nova health --cmdline` prints the command line of process 1, the check of the CPU test', async () => {
    const r = await run(['health', '--cmdline'], {
      readFile: (f) =>
        f === '/proc/1/cmdline'
          ? '/usr/local/bin/qemu-x86_64-static\0-cpu\0Denverton\0/usr/local/bin/node\0'
          : '',
    });
    expect(r).toEqual({
      code: 0,
      out: [
        '/usr/local/bin/qemu-x86_64-static -cpu Denverton /usr/local/bin/node',
      ],
      err: [],
    });
  });
});

describe('`nova config check` lists the settings of config.ts (review of #635)', () => {
  const lines = async (over: Parameters<typeof testConfig>[0] = {}) => {
    const out: string[] = [];
    await operatorCommand(
      testConfig({ dataDir: dir, ...over }),
      ['config', 'check'],
      { out: (l) => out.push(l), err: () => undefined },
      host(),
    );
    return out;
  };
  const name = (line: string): string => line.slice(0, line.indexOf('='));

  it('prints exactly the names of SETTINGS, in their order, so a new setting is never missing', async () => {
    expect((await lines()).map(name)).toEqual([...SETTINGS]);
  });

  it('prints a secret only as set or unset, and never the key or a password', async () => {
    const full = await lines({
      smtp: {
        host: 'mail.example.org',
        port: 587,
        tls: 'starttls',
        username: 'login',
        password: 'geheim',
        from: 'game@example.org',
      },
    });
    const bare = await lines();
    for (const secret of SECRETS) {
      const shown = (all: string[]) =>
        all.find((l) => name(l) === secret)!.slice(secret.length + 1);
      expect(['set', 'unset'], secret).toContain(shown(full));
      expect(['set', 'unset'], secret).toContain(shown(bare));
    }
    expect(full.find((l) => l.startsWith('NOVA_DATA_KEY='))).toBe(
      'NOVA_DATA_KEY=set',
    );
    const text = full.join('\n');
    expect(text).not.toContain('geheim');
    expect(text).not.toContain(Buffer.alloc(32, 7).toString('base64'));
    expect(text).not.toContain('login');
    expect(
      (await lines({ dataKey: Buffer.alloc(0) })).find((l) =>
        l.startsWith('NOVA_DATA_KEY='),
      ),
    ).toBe('NOVA_DATA_KEY=unset');
  });
});

describe('the audit entry of a command while the server holds the database (review of #635)', () => {
  /** Holds the write lock of the database in another process for `ms`. */
  async function holdLock(ms: number): Promise<() => Promise<void>> {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `const D = require('better-sqlite3'); const d = new D(${JSON.stringify(file)}); d.exec('BEGIN IMMEDIATE'); console.log('locked'); setTimeout(() => { d.exec('COMMIT'); d.close(); }, ${ms});`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    await new Promise<void>((resolve) =>
      child.stdout.once('data', () => resolve()),
    );
    return () => new Promise((resolve) => child.once('exit', () => resolve()));
  }

  it('waits for the lock and then writes the entry', async () => {
    seed();
    const released = await holdLock(400);
    const r = await run(['stats'], { busyMs: 5000 });
    await released();
    expect(r.code).toBe(0);
    expect(r.err).toEqual([]);
    expect(auditActions().map((a) => a.action)).toEqual(['operatorStats']);
  });

  it('names the real cause when the lock does not go in time, not a missing table', async () => {
    seed();
    const released = await holdLock(1500);
    const r = await run(['stats'], { busyMs: 50 });
    await released();
    expect(r.code).toBe(0);
    const text = r.err.join(' ');
    expect(text).toContain('not audited');
    expect(text).toMatch(/database is locked/i);
    expect(text).not.toContain('no audit table');
  });
});

describe('commands on the database file', () => {
  it('`nova migrations status` lists the pending migrations and never runs one', async () => {
    openDatabase(file, MIGRATIONS.slice(0, MIGRATIONS.length - 1)).close();
    const r = await run(['migrations', 'status']);
    expect(r.code).toBe(0);
    expect(r.out[0]).toBe(`${MIGRATIONS.length - 1} applied, 1 pending`);
    expect(r.out).toContain(
      `pending: ${MIGRATIONS[MIGRATIONS.length - 1]!.id}`,
    );
    // Still the older schema: the command migrated nothing.
    const db = new Database(file, { readonly: true });
    expect(
      db.prepare('SELECT count(*) FROM schema_migrations').pluck().get(),
    ).toBe(MIGRATIONS.length - 1);
    db.close();
  });

  it('`nova migrations status` of a current database has nothing pending', async () => {
    seed();
    const r = await run(['migrations', 'status']);
    expect(r.out).toEqual([`${MIGRATIONS.length} applied, 0 pending`]);
  });

  it('`nova migrations status` refuses a database a newer version has migrated', async () => {
    seed();
    const db = new Database(file);
    db.prepare(
      "INSERT INTO schema_migrations (id) VALUES ('99991231T2359-future')",
    ).run();
    db.close();
    const r = await run(['migrations', 'status']);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('99991231T2359-future');
  });

  it('say that there is no database where the server never ran', async () => {
    for (const args of [
      ['db', 'check'],
      ['migrations', 'status'],
      ['backup'],
      ['stats'],
    ]) {
      const r = await run(args);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.err, args.join(' ')).toEqual([`No database at ${file}.`]);
    }
  });

  it('`nova db check` reports the integrity and the foreign keys', async () => {
    seed();
    expect(await run(['db', 'check'])).toEqual({
      code: 0,
      out: ['integrity_check: ok', 'foreign_key_check: ok'],
      err: [],
    });
    const db = new Database(file);
    db.pragma('foreign_keys = OFF');
    db.exec(
      "INSERT INTO account_tokens (token_hash, user_id, purpose, expires) VALUES ('t', 'nobody', 'reset', 1)",
    );
    db.close();
    const bad = await run(['db', 'check']);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain(
      'foreign_key_check: account_tokens row 1 refers to users',
    );
  });

  it('`nova backup` writes a verified, private copy into the folder of the backups', async () => {
    seed();
    const r = await run(['backup']);
    expect(r.code).toBe(0);
    const target = path.join(dir, 'backups', 'nova-20261202T030405.sqlite');
    // One open file for the size and the mode: no look at the name before it is opened.
    const fd = openSync(target, 'r');
    try {
      const { mode, size } = fstatSync(fd);
      expect(mode & 0o777).toBe(0o600);
      expect(r.out).toEqual([
        `Backup written: ${target}`,
        'backups: 1',
        `backup bytes: ${size}`,
        'Write lock held: 0 ms',
      ]);
    } finally {
      closeSync(fd);
    }
    const copy = new Database(target, { readonly: true });
    expect(copy.prepare('SELECT name FROM users').pluck().all()).toEqual([
      'Anna',
    ]);
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    copy.close();
    expect(readdirSync(path.join(dir, 'backups'))).toEqual([
      'nova-20261202T030405.sqlite',
    ]);
  });

  // #681 (owner, 2026-12-03, option A): the copy and the row counts of the
  // source are taken under the write lock, so a game write cannot fall between
  // them and make a good backup "differ"; the checks of the copy run after the
  // lock is released.
  describe('`nova backup` against a running server', () => {
    /** A connection of the "server" that writes, and does not wait for a lock. */
    function writer(): { write: () => unknown; close: () => void } {
      const connection = new Database(file);
      connection.pragma('busy_timeout = 0');
      let number = 0;
      return {
        write: () => {
          try {
            connection
              .prepare(
                "INSERT INTO users (id, name, salt, pw_hash, created) VALUES (?, ?, 's', 'h', 1)",
              )
              .run(`u_w${++number}`, `Writer${number}`);
            return null;
          } catch (error) {
            return error;
          }
        },
        close: () => connection.close(),
      };
    }

    /** Calls `action` right after the statement that matches `source` ran. */
    function after(match: RegExp, action: () => void) {
      const probe = new Database(':memory:');
      const statement = Object.getPrototypeOf(probe.prepare('SELECT 1')) as {
        run: (...args: unknown[]) => unknown;
        source: string;
      };
      probe.close();
      const original = statement.run;
      return vi.spyOn(statement, 'run').mockImplementation(function (
        this: typeof statement,
        ...args
      ) {
        const result = original.apply(this, args);
        if (match.test(this.source)) action();
        return result;
      });
    }

    it('holds the lock from the copy to the row counts of the source: a write in between waits, and the backup is not red', async () => {
      seed();
      const server = writer();
      let during: unknown = 'not tried';
      const patched = after(/VACUUM INTO/, () => {
        during = server.write();
      });
      try {
        const result = await run(['backup']);
        expect(result.err).toEqual([]);
        expect(result.code).toBe(0);
      } finally {
        patched.mockRestore();
      }
      // The write found the lock taken, and is possible again afterwards.
      expect(isDatabaseBusy(during)).toBe(true);
      expect(server.write()).toBeNull();
      server.close();
    });

    it('checks the copy after the lock is released: the server can write meanwhile', async () => {
      seed();
      const server = writer();
      const pragma = Database.prototype.pragma;
      let during: unknown = 'not tried';
      const patched = vi
        .spyOn(Database.prototype, 'pragma')
        .mockImplementation(function (this: Database.Database, ...args) {
          if (args[0] === 'integrity_check') during = server.write();
          return pragma.apply(this, args);
        });
      try {
        const result = await run(['backup']);
        expect(result.code).toBe(0);
      } finally {
        patched.mockRestore();
      }
      expect(during).toBeNull();
      server.close();
    });

    it('prints how long the write lock was held, measured on the clock of the host (owner, 2026-12-03)', async () => {
      seed();
      // The clock is read for the name of the file, then before and after the lock.
      ticks.push(Date.UTC(2026, 11, 2, 3, 4, 5), 10_000, 10_234);
      const result = await run(['backup']);
      expect(result.code).toBe(0);
      expect(result.out.at(-1)).toBe('Write lock held: 234 ms');
    });

    it('measures the time the lock is held, not the wait for it (review of #695)', async () => {
      seed();
      const probe = new Database(file);
      probe.pragma('busy_timeout = 0');
      const seen: string[] = [];
      atTick = () => {
        try {
          probe.exec('BEGIN IMMEDIATE');
          probe.exec('ROLLBACK');
          seen.push('free');
        } catch (error) {
          seen.push(isDatabaseBusy(error) ? 'held' : 'other');
        }
      };
      ticks.push(Date.UTC(2026, 11, 2, 3, 4, 5), 10_000, 10_234);
      const result = await run(['backup']);
      probe.close();
      expect(result.code).toBe(0);
      // The clock is read for the name of the file (nothing held), when the
      // lock has been taken (held), after its release (free), and for the audit.
      expect(seen.slice(0, 3)).toEqual(['free', 'held', 'free']);
      expect(result.out.at(-1)).toBe('Write lock held: 234 ms');
    });

    it('tells that the database is busy when the lock cannot be taken in time', async () => {
      seed();
      const other = new Database(file);
      other.exec('BEGIN IMMEDIATE');
      try {
        const result = await run(['backup'], { busyMs: 50 });
        expect(result.code).toBe(1);
        expect(result.err.join(' ')).toContain('busy');
        expect(readdirSync(path.join(dir, 'backups'))).toEqual([]);
      } finally {
        other.exec('ROLLBACK');
        other.close();
      }
    });
  });

  it('`nova backup` does not overwrite a backup of the same second', async () => {
    seed();
    await run(['backup']);
    const again = await run(['backup']);
    expect(again.code).toBe(1);
    expect(again.err[0]).toContain('exists');
  });

  // #657 (owner, 2026-12-02): manual backups accumulate and the operator
  // removes them, so every run says how many lie there and what they take.
  it('`nova backup` names the count and the size of all backups, older ones too', async () => {
    seed();
    const folder = path.join(dir, 'backups');
    mkdirSync(folder);
    // Two older backups and a file that is no backup of `nova backup`.
    copyFileSync(file, path.join(folder, 'nova-20261101T000000.sqlite'));
    copyFileSync(file, path.join(folder, 'nova-20261102T000000.sqlite'));
    writeFileSync(path.join(folder, 'notes.txt'), 'x'.repeat(5000));
    // Names that only look like a backup: a prefix, a suffix.
    copyFileSync(file, path.join(folder, 'old-nova-20261103T000000.sqlite'));
    copyFileSync(file, path.join(folder, 'nova-20261104T000000.sqlite.bak'));
    const third = await run(['backup']);
    expect(third.code).toBe(0);
    const names = readdirSync(folder).filter(
      (name) => name.startsWith('nova-') && name.endsWith('.sqlite'),
    );
    expect(names).toHaveLength(3);
    const bytes = names.reduce(
      (total, name) => total + statSync(path.join(folder, name)).size,
      0,
    );
    expect(third.out.slice(1)).toEqual([
      'backups: 3',
      `backup bytes: ${bytes}`,
      'Write lock held: 0 ms',
    ]);
  });

  it('`nova backup` skips a backup that is gone between the listing and the size, and ends as usual', async () => {
    seed();
    const folder = path.join(dir, 'backups');
    mkdirSync(folder);
    // A link to nothing: the name is listed, its size cannot be read (ENOENT).
    symlinkSync(
      path.join(folder, 'removed.sqlite'),
      path.join(folder, 'nova-20261105T000000.sqlite'),
    );
    const found = await run(['backup']);
    expect(found.code).toBe(0);
    expect(found.out.slice(1)).toEqual([
      'backups: 1',
      expect.stringMatching(/^backup bytes: [1-9]\d*$/),
      'Write lock held: 0 ms',
    ]);
    expect(found.err).toEqual([]);
  });

  it('`nova backup` names the count and the size when it refuses a second one of the same second', async () => {
    seed();
    await run(['backup']);
    const only = path.join(dir, 'backups', 'nova-20261202T030405.sqlite');
    const again = await run(['backup']);
    expect(again.code).toBe(1);
    expect(again.out).toEqual([
      'backups: 1',
      `backup bytes: ${statSync(only).size}`,
    ]);
  });

  it('`nova stats` counts what the world holds and the size of the file', async () => {
    seed();
    const r = await run(['stats']);
    expect(r.code).toBe(0);
    const lines = Object.fromEntries(
      r.out.map((l) => l.split(': ') as [string, string]),
    );
    expect(lines).toMatchObject({
      players: '1',
      admins: '0',
      planets: '0',
      fleets: '0',
    });
    expect(lines.schema).toBe(String(MIGRATIONS.length));
    expect(Number(lines['database bytes'])).toBeGreaterThan(1000);
  });

  it('write the audit entry of what they did, as the operator, where the database takes it', async () => {
    seed();
    await run(['backup']);
    await run(['db', 'check']);
    await run(['stats']);
    await run(['migrations', 'status']);
    expect(auditActions().map((a) => a.action)).toEqual([
      'operatorBackup',
      'operatorDbCheck',
      'operatorStats',
      'operatorMigrationsStatus',
    ]);
    for (const a of auditActions())
      expect(JSON.parse(a.detail)).toEqual({ source: 'operator', exit: 0 });
  });

  it('go on without an audit entry where the database is too old to take one', async () => {
    openDatabase(file, MIGRATIONS.slice(0, 3)).close();
    const db = new Database(file);
    db.exec('DROP TABLE IF EXISTS audit_events');
    db.close();
    const r = await run(['db', 'check']);
    expect(r.code).toBe(0);
    expect(r.err.join(' ')).toContain('not audited');
  });
});
