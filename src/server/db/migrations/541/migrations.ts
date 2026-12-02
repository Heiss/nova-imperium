// The migrations of #541. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0700-mail-queue: mails that could not be sent at once, tried
// again later (owner, 2026-12-01, PR #570: the mail to a player whose account
// the admin deleted is retried, like the push queue). One row per mail: the
// address, subject and text, what it is for (`purpose`, e.g.
// `deleteAccount`), when it was made, when it is tried next and how often it
// was tried. A row goes when the mail is sent or given up.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0700-mail-queue',
    ['sql']: `
    CREATE TABLE mail_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      text TEXT NOT NULL,
      purpose TEXT NOT NULL,
      created INTEGER NOT NULL,
      due INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
    ) STRICT;
    CREATE INDEX mail_queue_due ON mail_queue(due);
  `,
  },
];

export default migrations;
