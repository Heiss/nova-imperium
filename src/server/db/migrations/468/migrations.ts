// The migrations of #468. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261128T1530-bot-stage: the switch of #181 becomes a stage control (#468,
// owner, 2026-11-28, decision 3): 1 „Prüfen“, 2 „Prüfen + leichte Bremse“,
// 3 „Prüfen + starke Bremse“; no row stays „Aus“. A check that is on today
// becomes „Prüfen“ and keeps its `since`.
//
// 20261128T1700-bot-list: the list „auffällige Spieler“ (#468, S2; owner,
// 2026-11-28, decisions 1 and 8). One row per player while he is on the
// list: since when, and the signals over their thresholds at the last check
// (JSON). It stays over a new round and goes with the account. `bot_checks`
// learns whether the list set the stage („Prüfen“ by the list, `auto`); the
// admin's change of the stage clears it.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261128T1530-bot-stage',
    sql: `
    ALTER TABLE bot_checks
      ADD COLUMN stage INTEGER NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3);
  `,
  },
  {
    id: '20261128T1700-bot-list',
    sql: `
    ALTER TABLE bot_checks
      ADD COLUMN auto INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1));
    CREATE TABLE bot_list (
      player TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      since INTEGER NOT NULL,
      signals TEXT NOT NULL
    ) STRICT;
  `,
  },
];

export default migrations;
