// The migrations of #468. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261128T1530-bot-stage: the switch of #181 becomes a stage control (#468,
// owner, 2026-11-28, decision 3): 1 „Prüfen“, 2 „Prüfen + leichte Bremse“,
// 3 „Prüfen + starke Bremse“; no row stays „Aus“. A check that is on today
// becomes „Prüfen“ and keeps its `since`.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261128T1530-bot-stage',
    sql: `
    ALTER TABLE bot_checks
      ADD COLUMN stage INTEGER NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3);
  `,
  },
];

export default migrations;
