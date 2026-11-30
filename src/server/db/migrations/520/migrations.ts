// The migrations of #520. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261130T2330-debris-cargo: a Trümmerfeld keeps apart how much of it came
// from lost attacker cargo (#505; owner, 2026-11-30, #520), because only the
// wreckage of ships counts for the moon chance. `res_m` and `res_c` stay the
// whole field; `cargo_m` and `cargo_c` are the part of it from cargo, 0 for
// every field there is (all of them are wreckage).
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261130T2330-debris-cargo',
    sql: `
    ALTER TABLE debris ADD COLUMN cargo_m REAL NOT NULL DEFAULT 0;
    ALTER TABLE debris ADD COLUMN cargo_c REAL NOT NULL DEFAULT 0;
  `,
  },
];

export default migrations;
