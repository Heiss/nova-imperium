// Changes the database of the running E2E server directly, for situations the
// UI would need hours to reach (ships in the hangar). Usage:
//   node e2e/seed.ts '<json>'   with { name, … }
// The frame (e2e/seed-frame.ts) reads the call and runs the parts of
// `e2e/seed/` in one transaction. Every file there handles its own fields and
// lists them: a feature that needs a new field adds a file (`order` says when
// it runs, see `lib/types.ts`), and a field no part lists is refused. The
// helper `seed()` of the specs runs the frame in the process of the worker
// (e2e/in-process.ts, #483); this command stays for the mail server.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openDatabase } from '../src/server/db/database.ts';
import { Store } from '../src/server/db/store.ts';
import { loadConfig } from '../src/server/config.ts';
import { applySeed, loadParts, prepareParts } from './seed-frame.ts';

const parts = await loadParts();
const config = loadConfig(process.env, (f) => readFileSync(f, 'utf8'));
if ('errors' in config) throw new Error(config.errors.join('\n'));
// The file of `databaseFile()` in src/server/server.ts, which this command
// does not import: the whole game server loads with it.
const DB_FILE = 'nova.sqlite';
const store = new Store(
  openDatabase(path.join(config.config.dataDir, DB_FILE)),
);
const d = JSON.parse(process.argv[2] ?? '{}');
await prepareParts(parts, d);
applySeed(store, d, parts);
store.db.close();
