// The migrations of #540. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0300-account-watch: the watch of account sharing and multiple
// accounts (owner, 2026-11-30 and 2026-12-01). Every address, session and
// device is kept only as a keyed hash (src/server/game/account-device.ts),
// and every row of access_marks and account_contacts is gone after 30 days.
//   access_marks         an action of a player in one minute: the hashes of
//                        the session, the address and the device
//   account_contacts     a fleet of one player that reached the planet of
//                        another (a transport, an attack, a missile attack,
//                        a deployment, a hold),
//                        kept when it happened; `reported` once a case holds it
//   account_cases        a detection for the admin: the kind, the accounts
//                        (`members`, the ids sorted and joined by a space),
//                        the first and the last time, how often, the details
//   shared_connections   two players who share a connection: asked by one,
//                        agreed by the other, confirmed by the admin, or
//                        refused by the other (a new request after 24 hours)
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0300-account-watch',
    ['sql']: `
    CREATE TABLE access_marks (
      player TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      minute INTEGER NOT NULL,
      session TEXT NOT NULL,
      address TEXT NOT NULL,
      device TEXT NOT NULL,
      PRIMARY KEY (player, minute, session, address, device)
    ) STRICT;
    CREATE INDEX access_marks_address ON access_marks (address, player);
    CREATE INDEX access_marks_minute ON access_marks (minute);
    CREATE TABLE account_contacts (
      sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receiver TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      at INTEGER NOT NULL,
      reported INTEGER,
      CHECK (sender <> receiver)
    ) STRICT;
    CREATE INDEX account_contacts_at ON account_contacts (at);
    CREATE TABLE account_cases (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('sharing', 'multiple')),
      members TEXT NOT NULL,
      first INTEGER NOT NULL,
      last INTEGER NOT NULL,
      times INTEGER NOT NULL CHECK (times >= 1),
      detail TEXT NOT NULL,
      closed INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX account_cases_open
      ON account_cases (kind, members) WHERE closed IS NULL;
    CREATE TABLE shared_connections (
      low TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      high TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      asker TEXT NOT NULL,
      asked INTEGER NOT NULL,
      agreed INTEGER,
      confirmed INTEGER,
      refused INTEGER,
      PRIMARY KEY (low, high),
      CHECK (low < high),
      CHECK (asker IN (low, high))
    ) STRICT;
  `,
  },
];

export default migrations;
