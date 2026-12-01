// The migrations of #549. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0100-error-reports: the error reports to GitHub (#549; owner,
// 2026-11-30 and 2026-12-01).
// - `github_connection`: the one connection of the GitHub App an admin made,
//   shared by every admin: the tokens, sealed with a key of the server
//   (never in clear), when the access token expires, who connected it (kept
//   when that account goes) and since when. Disconnecting deletes the row.
// - `error_reports`: per fingerprint of a kind of error, its issue, when this
//   instance first reported it (the daily limit of new kinds), the last
//   occurrence the reports cover and when the issue was last written to (at
//   most one comment an hour).
// - `instance_mark`: the random, anonymous mark of this instance in every
//   report, made once.
// All three are kept over a new round.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0100-error-reports',
    sql: `
    CREATE TABLE github_connection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      tokens TEXT NOT NULL,
      expires INTEGER,
      by TEXT REFERENCES users(id) ON DELETE SET NULL,
      since INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE error_reports (
      fingerprint TEXT PRIMARY KEY,
      issue INTEGER NOT NULL,
      first INTEGER NOT NULL,
      covered INTEGER NOT NULL,
      written INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE instance_mark (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mark TEXT NOT NULL
    ) STRICT;
  `,
  },
];

export default migrations;
