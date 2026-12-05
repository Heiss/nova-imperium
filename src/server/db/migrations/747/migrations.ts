// The migrations of #747. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261204T2300-sonar-mission: the mission Sondenschiff stationieren (`sonar`) of the
// Auspex-Sondenschiff. The CHECK of fleets.mission needs a rebuild of fleets
// and fleet_ships, as in 93; it runs after every earlier change of `fleets`,
// lists every mission and every state of the game and keeps every column
// (`fuel`, `gift`, `hold`, `aim`, `union_id`, `seq`, `due`), the index
// `fleets_owner`, the index `fleets_due` and the trigger `fleets_seq`. Every
// fleet in flight keeps its values, its ships and its order of events. The run
// time of a ship that stands is its `hold`, the state of a standing ship
// 'hold': no new column.
import type { Migration } from '../../migration-files.ts';

const migrations: Migration[] = [
  {
    id: '20261204T2300-sonar-mission',
    // Rebuilds `fleets` and `fleet_ships` with every row and every column: nothing is lost or changed.
    changes: [],
    sql: `
    DROP TRIGGER fleets_seq;
    DROP INDEX fleets_due;
    DROP INDEX fleets_owner;
    ALTER TABLE fleet_ships RENAME TO old_fleet_ships;
    ALTER TABLE fleets RENAME TO old_fleets;

    CREATE TABLE fleets (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_planet TEXT NOT NULL,
      from_g INTEGER NOT NULL,
      from_s INTEGER NOT NULL,
      from_p INTEGER NOT NULL,
      to_planet TEXT NOT NULL,
      to_g INTEGER NOT NULL,
      to_s INTEGER NOT NULL,
      to_p INTEGER NOT NULL,
      mission TEXT NOT NULL CHECK (mission IN ('attack', 'transport', 'spy', 'colonize', 'deploy', 'harvest', 'hold', 'moonbreak', 'survey', 'missile', 'expedition', 'sonar')),
      cargo_m REAL NOT NULL,
      cargo_c REAL NOT NULL,
      cargo_d REAL NOT NULL,
      dep INTEGER NOT NULL,
      arr INTEGER NOT NULL,
      ret INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('out', 'hold', 'back')),
      recalled INTEGER NOT NULL DEFAULT 0,
      fuel INTEGER NOT NULL DEFAULT 0,
      gift INTEGER NOT NULL DEFAULT 0 CHECK (gift IN (0, 1)),
      hold INTEGER NOT NULL DEFAULT 0 CHECK (hold >= 0),
      aim TEXT,
      union_id TEXT,
      seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0),
      due INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX fleets_owner ON fleets(owner);
    CREATE INDEX fleets_due ON fleets (due);

    CREATE TABLE fleet_ships (
      fleet_id TEXT NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (fleet_id, key)
    ) STRICT;

    INSERT INTO fleets (id, owner, from_planet, from_g, from_s, from_p, to_planet,
      to_g, to_s, to_p, mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state,
      recalled, fuel, gift, hold, aim, union_id, seq, due)
    SELECT id, owner, from_planet, from_g, from_s, from_p, to_planet,
      to_g, to_s, to_p, mission, cargo_m, cargo_c, cargo_d, dep, arr, ret, state,
      recalled, fuel, gift, hold, aim, union_id, seq, due
    FROM old_fleets;
    INSERT INTO fleet_ships (fleet_id, key, count)
      SELECT fleet_id, key, count FROM old_fleet_ships;
    DROP TABLE old_fleet_ships;
    DROP TABLE old_fleets;

    CREATE TRIGGER fleets_seq AFTER INSERT ON fleets
    BEGIN
      UPDATE fleets SET seq = (SELECT COALESCE(MAX(seq), 0) + 1 FROM fleets)
      WHERE id = NEW.id;
    END;
  `,
  },
];

export default migrations;
