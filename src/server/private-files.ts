// The files of the server are private (#622, owner, 2026-12-01). Importing
// this module first in an entry point sets the umask of the process to 0077,
// so every file it makes (the database, its journal, the backup before a
// migration, the exports) is readable for its user only, whatever the
// container or the shell sets. `tightenDataFiles` does the same for the
// files an earlier version made with the default umask.
import { chmodSync, readdirSync } from 'node:fs';
import path from 'node:path';

process.umask(0o077);

/** Makes the database files of `dir` (and their backups) 0600; how many were looser. */
export function tightenDataFiles(dir: string): number {
  let changed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.startsWith('nova.sqlite')) continue;
    chmodSync(path.join(dir, entry.name), 0o600);
    changed++;
  }
  return changed;
}
