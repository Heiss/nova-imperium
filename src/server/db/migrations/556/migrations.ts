// The migrations of #556. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0600-fleet-seq: the sequence number of a fleet, the last key of
// the order of fleet events at the same second (#556, 3; owner, 2026-12-01):
// a column of its own, not the rowid, which SQLite may renumber on VACUUM
// for a table without an INTEGER PRIMARY KEY. A fleet in flight gets the
// order it was written in today (its rowid at the upgrade); a new fleet gets
// one more than the highest of the table from the trigger `fleets_seq`, so
// every writer numbers it, and an update (the upsert of the repository)
// keeps it.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261201T0600-fleet-seq',
    sql: `
    ALTER TABLE fleets ADD COLUMN seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0);
    UPDATE fleets SET seq = rowid;
    CREATE TRIGGER fleets_seq AFTER INSERT ON fleets
    BEGIN
      UPDATE fleets SET seq = (SELECT COALESCE(MAX(seq), 0) + 1 FROM fleets)
      WHERE id = NEW.id;
    END;
  `,
  },
];

export default migrations;
