// The migrations of #551. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0100-action-keys: the outcomes of the action keys of #450 are
// stored, so a restart of the server between an action and its repetition
// does not run it twice (owner, 2026-12-01, #551). One row per player, route
// and key: the outcome of the first run as JSON (an answer, or the refusal of
// the game) and when it ended. Kept 10 minutes, swept by the hourly sweep
// [V]. A deleted account takes its keys with it.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0100-action-keys',
    sql: `
    CREATE TABLE action_keys (
      player TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      route TEXT NOT NULL,
      key TEXT NOT NULL,
      outcome TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (player, route, key)
    ) STRICT;
    CREATE INDEX action_keys_at ON action_keys (at);
  `,
  },
];

export default migrations;
