// The files of the server are private (#622, owner, 2026-12-01). Importing
// this module first in an entry point sets the umask of the process to 0077,
// so every file it makes (the database, its journal, the backup before a
// migration, the exports) is readable for its user only, whatever the
// container or the shell sets. `tightenDataFiles` does the same for the
// files an earlier version made with the default umask.
import { chmodSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { SALT_FILE } from './address-salt.ts';

// Only in the main thread: `process.umask()` throws in a worker thread
// (Stryker's Vitest runner, tests; #641), and the umask belongs to the whole
// process, so a worker of the real server (the migration) has it from the
// main thread anyway. A guard here, not a call in `main.ts` and `cli.ts`,
// keeps what #633 relies on: this import comes first, so the umask is set
// before any other module of the process is loaded.
if (isMainThread) process.umask(0o077);

/**
 * Makes the database files of `dir` (and their backups) and the salt file of
 * the account watch 0600; how many it handled.
 */
export function tightenDataFiles(dir: string): number {
  let changed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !(entry.name.startsWith('nova.sqlite') || entry.name === SALT_FILE)
    )
      continue;
    chmodSync(path.join(dir, entry.name), 0o600);
    changed++;
  }
  return changed;
}
