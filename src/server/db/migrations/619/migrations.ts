// The migrations of #619. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T2300-login-failures: the wrong codes of the second factor are
// counted per account and no longer per sign-in, so a new login with the
// password does not give five more guesses (#619, audit of 2026-12-01). One
// row at most per account: the failures since the last success or since a
// day without one, the time of the last, and the end of a lock.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T2300-login-failures',
    sql: `
    CREATE TABLE login_failures (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      failures INTEGER NOT NULL,
      at INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `,
  },
];

export default migrations;
