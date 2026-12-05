// The migrations of #377. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261205T0300-due-jobs: the due jobs of the game clock (owner, 2026-11-30,
// #377): a feature with a deadline of its own stores a row with its kind, its
// due time and its data, and the clock runs it in time order with the fleets,
// also after a pause or a restart of the server. The table starts empty: no
// feature registers a job yet, so nothing changes for a running round.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261205T0300-due-jobs',
    sql: `
    CREATE TABLE due_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      due_at INTEGER NOT NULL,
      data TEXT NOT NULL DEFAULT 'null'
    ) STRICT;
    CREATE INDEX due_jobs_due ON due_jobs(due_at, id);
  `,
    changes: [],
  },
];

export default migrations;
