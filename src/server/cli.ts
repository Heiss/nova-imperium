// Entry point of the operator command `nova` (see commands.ts).
import './private-files.ts';
import { createVault } from './data-key.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/database.ts';
import { Store } from './db/store.ts';
import { createCtx } from './game/context.ts';
import { createMailer } from './mail.ts';
import { runCommand } from './commands.ts';
import { maintenanceCommand } from './maintenance.ts';
import { operatorCommand } from './operator.ts';
import { databaseFile } from './server.ts';

const loaded = loadConfig(process.env, (f) => readFileSync(f, 'utf8'));
if ('errors' in loaded) {
  for (const e of loaded.errors) console.error(e);
  process.exit(1);
}
const { config } = loaded;
const args = process.argv.slice(2);
// Maintenance works without the database: it may be migrating right now.
if (args[0] === 'maintenance')
  process.exit(
    maintenanceCommand(config.dataDir, args.slice(1), (l) => console.log(l)),
  );
// The commands that work on the files and the settings, not on the game: they
// never migrate, so they also work while the server is stopped (#594).
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const operated = await operatorCommand(
  config,
  args,
  { out: (l) => console.log(l), err: (l) => console.error(l) },
  {
    root,
    uid: () => process.getuid?.(),
    fetch: (url) => fetch(url),
    readFile: (f) => readFileSync(f, 'utf8'),
    now: Date.now,
  },
);
if (operated !== null) process.exit(operated);
const db = openDatabase(databaseFile(config));
const ctx = createCtx(new Store(db), { vault: createVault(config.dataKey) });
const mailer = config.smtp ? createMailer(config.smtp) : null;
const code = await runCommand(ctx, config, mailer, args, {
  out: (l) => console.log(l),
  err: (l) => console.error(l),
});
db.close();
process.exit(code);
