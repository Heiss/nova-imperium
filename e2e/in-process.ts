// What the E2E helpers do to the server under test without a process of
// their own (#483, D3): the Playwright worker opens the SQLite file of the
// server (WAL, as `e2e/seed.ts` and `nova` do) once and calls the same code
// the commands call: the seed frame (e2e/seed-frame.ts), the operator
// command `invite` and the read of the planets of an area. No test endpoint
// in the server. Before, each call started `node` and loaded the game's
// modules: `invite` 0.6 to 0.8 s, `area-planets` 0.3 s, `seed` the same,
// for almost every `register`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createVault } from '../src/server/data-key.ts';
import { loadConfig } from '../src/server/config.ts';
import { openDatabase } from '../src/server/db/database.ts';
import { Store } from '../src/server/db/store.ts';
import { createCtx } from '../src/server/game/context.ts';
import { audited } from '../src/server/audit.ts';
import { createInvitation } from '../src/server/auth.ts';
import { E2E_ENV } from './env.ts';
import { type Area, inArea } from './ledger.ts';
import { applySeed, loadParts } from './seed-frame.ts';
import type { SeedData } from './seed/lib/types.ts';

// The parts of the seed command, loaded once for the worker (the modules of
// the two parts that need the game load here, not at the first seed).
const parts = await loadParts();
for (const part of parts) await part.prepare?.({});

const loaded = loadConfig({ ...process.env, ...E2E_ENV }, (file) =>
  readFileSync(file, 'utf8'),
);
if ('errors' in loaded) throw new Error(loaded.errors.join('\n'));
const { config } = loaded;

// The file of `databaseFile()` in src/server/server.ts, as in e2e/seed.ts.
const DB_FILE = 'nova.sqlite';
let opened: Store | undefined;
/** The store of the server under test, opened at the first call. */
const store = (): Store =>
  (opened ??= new Store(openDatabase(path.join(config.dataDir, DB_FILE))));

/** `seed` of e2e/helpers.ts: the seed frame on the database of the server. */
export function seedInProcess(data: SeedData): void {
  applySeed(store(), data, parts);
}

/** The planets in `area`, as "g:s:p" (the read of e2e/own-data.ts). */
export const planetsInProcess = (area: Area): string[] =>
  store()
    .repos.planets.all()
    .filter((planet) => inArea(area, planet))
    .map((planet) => `${planet.g}:${planet.s}:${planet.p}`);

/** The invitation link `nova invite <email>` prints, with its audit entry. */
export function inviteInProcess(email: string): string {
  const context = createCtx(store(), { vault: createVault(config.dataKey) });
  // The entry of `invite` in src/server/commands.ts.
  const entry = {
    category: 'admin.write',
    action: 'invite',
    detail: { source: 'operator' },
  } as const;
  return audited(context, entry, () => {
    const created = createInvitation(context, config, null, email);
    Object.assign(entry.detail, { invitation: created.invitation.id });
    return created;
  }).link;
}
