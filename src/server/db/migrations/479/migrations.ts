// The migrations of #479. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0700-daily-reward-days: the median of the daily reward, fixed
// once a day at 00:05 UTC (owner, 2026-11-28 and 2026-11-30), so a restart
// does not change it ([V]): per day of the reward (whole days since the
// epoch, each from 00:05 UTC) the median hourly production of each resource,
// when it was fixed, how many players counted, how many were left out and
// the share of the setting. A new round empties it.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0700-daily-reward-days',
    sql: `
    CREATE TABLE daily_reward_days (
      day INTEGER PRIMARY KEY,
      m REAL NOT NULL,
      c REAL NOT NULL,
      d REAL NOT NULL,
      at INTEGER NOT NULL,
      counted INTEGER NOT NULL,
      left_out INTEGER NOT NULL,
      weakest INTEGER NOT NULL
    ) STRICT;
    `,
  },
];

export default migrations;
