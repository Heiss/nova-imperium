// The migrations of #480. The list may hold more than one; each
// migration is never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261203T1346-fleet-due: the time of the next event of a fleet, stored and
// indexed (#480, D4), so that the tick finds the due fleets by an index and
// not by a scan of the table with a computed time. The repository writes it
// with every save from `dueAt` (src/core/holding.ts), the one place of the
// rule; the backfill here is the rule as it stands today: the arrival of a
// fleet on its way, the end of the holding time of one that holds, the return
// of one that is on its way back.
//
// A raw write or a later rebuild of the table that leaves `due` out gives the
// fleet the default 0 and it is due at once: every SQL that changes `arr`, `ret`,
// `hold` or `state` of a fleet, and every rebuild (`CREATE TABLE … AS`, a copy
// into a new table), sets `due` with it (src/test/fleet-due-writes.test.ts
// finds the writes in the code and in the seeds of the E2E tests).
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261203T1346-fleet-due',
    sql: `
    ALTER TABLE fleets ADD COLUMN due INTEGER NOT NULL DEFAULT 0;
    UPDATE fleets SET due = CASE state WHEN 'out' THEN arr WHEN 'hold' THEN arr + hold ELSE ret END;
    CREATE INDEX fleets_due ON fleets (due);
  `,
  },
];

export default migrations;
