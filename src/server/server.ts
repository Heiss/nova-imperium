// Starts the game: database, HTTP server and the background clock that lands
// fleets and removes old sessions while nobody is online.
import { addressSalt } from './address-salt.ts';
import { createVault } from './data-key.ts';
import { tightenDataFiles } from './private-files.ts';
import { secretsForStart } from './seal-stored.ts';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Config } from './config.ts';
import { openDatabase } from './db/database.ts';
import { Store } from './db/store.ts';
import { type Ctx, createCtx } from './game/context.ts';
import { createApp } from './http/app.ts';
import { createMailer, type Mailer } from './mail.ts';
import {
  maintenanceReply,
  plannedMaintenance,
  type Phase,
} from './maintenance.ts';
import type { StartEnv } from './game/feature.ts';

type News = StartEnv['news'];

export const DB_FILE = 'nova.sqlite';
const TICK_MS = 1000;
const SWEEP_MS = 3600000;

export interface Running {
  server: Server;
  /** Null while the server is stopped after a refused migration. */
  ctx: Ctx | null;
  port: number;
  stop: () => Promise<void>;
}

export interface StartOptions {
  cfg: Config;
  publicDir: string;
  dbFile?: string;
  mailer?: Mailer | null;
  log?: (msg: string, e?: unknown) => void;
  /** Backs up and migrates the database; by default in a worker thread. */
  migrate?: (file: string) => Promise<void>;
  /** CHANGELOG.md and VERSION of the image (news.ts); none in tests. */
  news?: News;
  /** The build id of the client it serves (http/build.ts); none in tests. */
  build?: string | null;
}

export function databaseFile(cfg: Config): string {
  mkdirSync(cfg.dataDir, { recursive: true });
  // What an earlier version made with the default umask becomes private (#622).
  tightenDataFiles(cfg.dataDir);
  return path.join(cfg.dataDir, DB_FILE);
}

type Log = NonNullable<StartOptions['log']>;

import { clockBeat, hourlySweep, startParts } from './jobs.ts';

// Where the tests and the commands find them (#614).
export { clockBeat, hourlySweep, jobFailure, pushFailure } from './jobs.ts';

function startGameClock(
  ctx: Ctx,
  sweepApp: () => void,
  log: Log,
  version: string | null,
): () => void {
  const clock = setInterval(() => clockBeat(ctx, log, version), TICK_MS);
  const sweep = setInterval(
    () => hourlySweep(ctx, sweepApp, log, version),
    SWEEP_MS,
  );
  return () => {
    clearInterval(clock);
    clearInterval(sweep);
  };
}

/**
 * Backs up and migrates in a worker thread, so the main thread keeps
 * answering "Wartung" meanwhile. Rejects with the reason when it refuses.
 */
export function migrateInWorker(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('./db/migrate-worker.ts', import.meta.url),
      { workerData: { file } },
    );
    worker.once('message', (m: { ok: boolean; message?: string }) => {
      if (m.ok) resolve();
      else reject(new Error(m.message));
    });
    worker.once('error', reject);
    worker.once('exit', (code) =>
      reject(new Error(`The migration stopped with code ${code}.`)),
    );
  });
}

const noMigration = (): Promise<void> => Promise.resolve();

function listen(server: Server, cfg: Config): Promise<number> {
  return new Promise((resolve) =>
    server.listen(cfg.port, cfg.host, () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : cfg.port);
    }),
  );
}

function closer(server: Server): () => Promise<void> {
  return async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}

/**
 * Listens at once and answers "Wartung" until the database is backed up and
 * migrated. A refused migration leaves the server in the "stopped" state: it
 * keeps answering, never opens the database and stays unhealthy, so there is
 * no restart loop and the database stays as it was.
 */
export async function startServer(o: StartOptions): Promise<Running> {
  const log =
    o.log ?? ((msg: string, e?: unknown) => console.error(msg, e ?? ''));
  const file = o.dbFile ?? databaseFile(o.cfg);
  const migrate =
    o.migrate ?? (file === ':memory:' ? noMigration : migrateInWorker);
  let phase: Phase | null = 'update';
  let game: ((req: IncomingMessage, res: ServerResponse) => void) | null = null;
  const server = createServer(
    { requestTimeout: 30000, headersTimeout: 20000 },
    (req, res) => {
      const current =
        phase ?? (plannedMaintenance(o.cfg.dataDir) ? 'planned' : null);
      if (current || !game)
        maintenanceReply(res, current ?? 'update', req.url ?? '/');
      else game(req, res);
    },
  );
  const port = await listen(server, o.cfg);
  try {
    await migrate(file);
  } catch (e) {
    phase = 'stopped';
    log(`Nova Imperium stays in maintenance: ${(e as Error).message}`);
    return { server, ctx: null, port, stop: closer(server) };
  }
  let opened: ReturnType<typeof openGame>;
  try {
    opened = openGame(o, file, log);
  } catch (e) {
    await closer(server)();
    throw e;
  }
  game = opened.handle;
  phase = null;
  const close = closer(server);
  // Background work first, then the connections, the database last.
  const stop = async (): Promise<void> => {
    await opened.stopBackground();
    await close();
    opened.closeDatabase();
  };
  return { server, ctx: opened.ctx, port, stop };
}

/** Opens the migrated database and starts the game, its clock and push. */
function openGame(
  o: StartOptions,
  file: string,
  log: NonNullable<StartOptions['log']>,
) {
  const db = openDatabase(file);
  const ctx = createCtx(new Store(db), { vault: createVault(o.cfg.dataKey) });
  try {
    secretsForStart(ctx, log);
  } catch (e) {
    db.close();
    throw e;
  }
  const news = o.news ?? { version: null, versions: [] };
  // The update notice, the startup beat that lands what came due during the
  // downtime, the check of the holds after it (#440) and the push delivery
  // are parts of the start the modules declare (jobs.ts, #614).
  const stopParts = startParts({
    context: ctx,
    config: o.cfg,
    logger: log,
    news,
    version: news.version,
  });
  const app = createApp({
    ctx,
    cfg: o.cfg,
    mailer: mailerOf(o),
    publicDir: o.publicDir,
    log,
    news,
    salt: addressSalt(o.cfg.dataDir),
    build: o.build ?? null,
  });
  const stopClock = startGameClock(ctx, app.sweep, log, news.version);
  return {
    ctx,
    handle: requestsOf(ctx, app),
    stopBackground: async (): Promise<void> => {
      stopClock();
      await stopParts();
    },
    closeDatabase: (): void => {
      db.close();
    },
  };
}

/** A request first notices the writes of other connections (the `nova` CLI) to the settings (#480, D5). */
function requestsOf(context: Ctx, application: ReturnType<typeof createApp>) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    context.admin.noticeOtherWriters();
    void application.handle(request, response);
  };
}

function mailerOf(o: StartOptions): Mailer | null {
  if (o.mailer !== undefined) return o.mailer;
  return o.cfg.smtp ? createMailer(o.cfg.smtp) : null;
}
