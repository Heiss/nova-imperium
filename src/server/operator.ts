// The operator commands that need no shell in the container (#594, owner,
// 2026-12-01): `docker compose exec app nova <command>`. They work on the
// files of the data folder and on the settings, also while the server is
// stopped after a refused migration, and never start a migration themselves.
// Each one that touches the database writes an audit entry `source: operator`
// where the database can take it; an old schema without the table goes on
// with a note.
import { chmodSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { type Config, SETTINGS } from './config.ts';
import {
  type Db,
  holdingWriteLock,
  isDatabaseBusy,
  openExisting,
  pendingMigrations,
  rowCounts,
  verifyCopy,
} from './db/database.ts';
import { MIGRATIONS } from './db/schema.ts';
import { DB_FILE } from './server.ts';
import { loadNews } from './news.ts';

export interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** What the commands read of the machine; the tests give their own. */
export interface Host {
  /** The folder of the application with its VERSION file. */
  root: string;
  uid: () => number | undefined;
  fetch: (url: string) => Promise<{ ok: boolean }>;
  readFile: (file: string) => string;
  now: () => number;
  /** How long a write waits for a busy database, in ms (5000 by default). */
  busyMs?: number;
}

const secret = (value: string | undefined): string => (value ? 'set' : 'unset');

const flag = (on: boolean): number => (on ? 1 : 0);

const NO_MAIL = {
  host: '',
  port: '',
  tls: '',
  username: '',
  password: '',
  from: '',
};

/**
 * What `nova config check` prints for each name of `SETTINGS`: the value of
 * the setting, a secret only as set or unset. The names come from
 * `SETTINGS` (config.ts), so a setting that is added there and has no entry
 * here prints `?`, and a test fails.
 */
const VALUES: Readonly<Record<string, (cfg: Config) => string | number>> = {
  NOVA_PUBLIC_URL: (c) => c.publicUrl,
  NOVA_HOST: (c) => c.host,
  NOVA_DATA_DIR: (c) => c.dataDir,
  NOVA_TRUST_PROXY: (c) => flag(c.trustProxy),
  NOVA_EMAIL_LOGIN_CODES: (c) => flag(c.emailLoginCodes),
  NOVA_WEB_PUSH: (c) => flag(c.webPush),
  NOVA_INSTANCE: (settings) => settings.instance,
  NOVA_PORT: (c) => c.port,
  NOVA_SESSION_DAYS: (c) => c.sessionDays,
  NOVA_PASSWORD_MIN_LENGTH: (c) => c.passwordMinLength,
  NOVA_INVITE_DAYS: (c) => c.inviteDays,
  NOVA_RATE_LIMIT_ATTEMPTS: (c) => c.rateLimitAttempts,
  NOVA_RATE_LIMIT_MINUTES: (c) => c.rateLimitMinutes,
  SMTP_HOST: (c) => (c.smtp ?? NO_MAIL).host,
  SMTP_PORT: (c) => (c.smtp ?? NO_MAIL).port,
  SMTP_TLS: (c) => (c.smtp ?? NO_MAIL).tls,
  SMTP_USERNAME: (c) => secret((c.smtp ?? NO_MAIL).username),
  SMTP_PASSWORD: (c) => secret((c.smtp ?? NO_MAIL).password),
  MAIL_FROM: (c) => (c.smtp ?? NO_MAIL).from,
  NOVA_DATA_KEY: (c) => secret(c.dataKey.length ? 'key' : ''),
};

/** The effective settings of the server, in the order of `SETTINGS`. */
function configLines(cfg: Config): string[] {
  return SETTINGS.map((name) => `${name}=${VALUES[name]?.(cfg) ?? '?'}`);
}

async function health(
  cfg: Config,
  args: readonly string[],
  o: Output,
  host: Host,
): Promise<number> {
  if (args[0] === '--cmdline') {
    // The command line of process 1: the check of the CPU test reads it (#456).
    o.out(
      host.readFile('/proc/1/cmdline').split('\0').filter(Boolean).join(' '),
    );
    return 0;
  }
  try {
    const answer = await host.fetch(`http://127.0.0.1:${cfg.port}/healthz`);
    if (!answer.ok) {
      o.err('not healthy: /healthz did not answer ok');
      return 1;
    }
    o.out('ok');
    return 0;
  } catch (e) {
    o.err(`not healthy: ${(e as Error).message}`);
    return 1;
  }
}

/**
 * The audit entry of an operator command. A database that is busy (the server
 * writes) is waited for; a database without the audit table (too old) and any
 * other failure are told with their own reason, the command itself has run.
 */
function audit(
  file: string,
  action: string,
  detail: Record<string, unknown>,
  o: Output,
  host: Host,
): void {
  const unaudited = (why: string): void =>
    o.err(`The command ran, but it is not audited: ${why}`);
  let db: Db | undefined;
  try {
    db = openExisting(file, false);
    db.pragma(`busy_timeout = ${host.busyMs ?? 5000}`);
    const table = db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'audit_events'",
      )
      .get();
    if (!table) return unaudited('the database has no audit table.');
    db.prepare(
      `INSERT INTO audit_events (time, actor, category, action, outcome, target, request_id, detail)
       VALUES (?, NULL, 'admin.read', ?, 'ok', NULL, NULL, ?)`,
    ).run(
      host.now(),
      action,
      JSON.stringify({ source: 'operator', ...detail }),
    );
  } catch (e) {
    unaudited(`${(e as Error).message}.`);
  } finally {
    db?.close();
  }
}

const stamp = (ms: number): string =>
  new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15);

/** Whether the error says that a file is not there (ENOENT). */
const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

/** The files `nova backup` wrote: `nova-<date>T<time>.sqlite`. */
const BACKUP_FILE = /^nova-\d{8}T\d{6}\.sqlite$/;

/** How many backups lie in the folder and what they take (#657 [V]). */
function backupTotals(folder: string, output: Output): void {
  // A file the operator removes while this runs is no backup any more: it is
  // skipped, so a verified backup never ends with an error (#657, review of #702).
  const sizes = readdirSync(folder)
    .filter((name) => BACKUP_FILE.test(name))
    .flatMap((name) => {
      try {
        return [statSync(path.join(folder, name)).size];
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
    });
  output.out(`backups: ${sizes.length}`);
  output.out(`backup bytes: ${sizes.reduce((total, size) => total + size, 0)}`);
}

/**
 * A backup of a database a server may be writing to (#681, owner,
 * 2026-12-03): a second, writing connection holds the lock only for the copy
 * and the row counts of the source, so no write falls between them; the
 * checks of the copy (integrity, version, rows) run after the lock is
 * released. `VACUUM INTO` gives one consistent, compacted file.
 */
function backup(
  db: Db,
  file: string,
  dataDir: string,
  o: Output,
  host: Host,
): number {
  const dir = path.join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, `nova-${stamp(host.now())}.sqlite`);
  const busyMs = host.busyMs ?? 5000;
  let source: { version: number; counts: Record<string, number> };
  let heldMs: number;
  // No look at the file first: `VACUUM INTO` refuses an existing target itself,
  // and a check before it would leave a gap between the look and the write.
  try {
    ({ result: source, heldMs } = holdingWriteLock(
      file,
      busyMs,
      () => {
        db.prepare('VACUUM INTO ?').run(target);
        // Private whatever the umask of the process is (#622).
        chmodSync(target, 0o600);
        return {
          version: db.pragma('user_version', { simple: true }) as number,
          counts: rowCounts(db),
        };
      },
      false,
      host.now,
    ));
  } catch (e) {
    if (/already exists/i.test((e as Error).message)) {
      o.err(`A backup of this second exists: ${target}.`);
      backupTotals(dir, o);
      return 1;
    }
    if (isDatabaseBusy(e)) {
      o.err(
        `The database is busy: the write lock for the backup was not free within ${busyMs} ms. Nothing was written.`,
      );
      return 1;
    }
    throw e;
  }
  verifyCopy(target, source.version, source.counts);
  o.out(`Backup written: ${target}`);
  backupTotals(dir, o);
  // What the owner asked to see after every run (#681, 2026-12-03): the time
  // game writes waited.
  o.out(`Write lock held: ${heldMs} ms`);
  return 0;
}

function dbCheck(db: Db, o: Output): number {
  const integrity = db.pragma('integrity_check') as {
    integrity_check: string;
  }[];
  const found = integrity.map((r) => r.integrity_check);
  const broken = db.pragma('foreign_key_check') as {
    table: string;
    rowid: number;
    parent: string;
  }[];
  const ok = found.length === 1 && found[0] === 'ok';
  o.out(`integrity_check: ${ok ? 'ok' : found.join('; ')}`);
  o.out(
    `foreign_key_check: ${
      broken.length
        ? broken
            .map((r) => `${r.table} row ${r.rowid} refers to ${r.parent}`)
            .join('; ')
        : 'ok'
    }`,
  );
  return ok && !broken.length ? 0 : 1;
}

function migrationsStatus(db: Db, o: Output): number {
  try {
    const pending = pendingMigrations(db);
    o.out(
      `${MIGRATIONS.length - pending.length} applied, ${pending.length} pending`,
    );
    for (const m of pending) o.out(`pending: ${m.id}`);
    return 0;
  } catch (e) {
    o.err((e as Error).message);
    return 1;
  }
}

function stats(db: Db, file: string, o: Output): number {
  const count = (sql: string): number =>
    db.prepare(sql).pluck().get() as number;
  o.out(`players: ${count('SELECT count(*) FROM users')}`);
  o.out(`admins: ${count('SELECT count(*) FROM users WHERE admin = 1')}`);
  o.out(`planets: ${count('SELECT count(*) FROM planets')}`);
  o.out(`fleets: ${count('SELECT count(*) FROM fleets')}`);
  o.out(`schema: ${db.pragma('user_version', { simple: true }) as number}`);
  o.out(`database bytes: ${statSync(file).size}`);
  return 0;
}

/** The commands on the database file: opened read-only, so none migrates or changes data. */
function onDatabase(
  cfg: Config,
  command: string,
  o: Output,
  host: Host,
): number {
  const file = path.join(cfg.dataDir, DB_FILE);
  let db: Db;
  try {
    db = openExisting(file, true);
  } catch {
    o.err(`No database at ${file}.`);
    return 1;
  }
  let code: number;
  try {
    code =
      command === 'backup'
        ? backup(db, file, cfg.dataDir, o, host)
        : command === 'dbCheck'
          ? dbCheck(db, o)
          : command === 'migrationsStatus'
            ? migrationsStatus(db, o)
            : stats(db, file, o);
  } finally {
    db.close();
  }
  const action = `operator${command[0]!.toUpperCase()}${command.slice(1)}`;
  audit(file, action, { exit: code }, o, host);
  return code;
}

type Handler = (
  cfg: Config,
  args: readonly string[],
  o: Output,
  host: Host,
) => number | Promise<number>;

/** The commands by their words; `nova health` takes the rest of the words. */
const COMMANDS: ReadonlyMap<string, Handler> = new Map<string, Handler>(
  Object.entries({
    version: (_cfg, _args, o, host) => {
      o.out(loadNews(host.root).version ?? 'development');
      return 0;
    },
    whoami: (_cfg, _args, o, host) => {
      o.out(String(host.uid() ?? ''));
      return 0;
    },
    'config check': (cfg, _args, o) => {
      for (const line of configLines(cfg)) o.out(line);
      return 0;
    },
    health: (cfg, args, o, host) => health(cfg, args.slice(1), o, host),
    backup: (cfg, _args, o, host) => onDatabase(cfg, 'backup', o, host),
    'db check': (cfg, _args, o, host) => onDatabase(cfg, 'dbCheck', o, host),
    'migrations status': (cfg, _args, o, host) =>
      onDatabase(cfg, 'migrationsStatus', o, host),
    stats: (cfg, _args, o, host) => onDatabase(cfg, 'stats', o, host),
  } satisfies Record<string, Handler>),
);

/**
 * Runs the command if it is one of these; `null` when it is not, so the
 * commands that need the game (accounts, invitations) take it.
 */
export async function operatorCommand(
  cfg: Config,
  args: readonly string[],
  o: Output,
  host: Host,
): Promise<number | null> {
  const handler =
    COMMANDS.get(args.slice(0, 2).join(' ')) ?? COMMANDS.get(args[0] ?? '');
  return handler ? handler(cfg, args, o, host) : null;
}
