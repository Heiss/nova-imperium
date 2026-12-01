---
type: Architecture
title: '15. Repositories and the round reset register themselves'
description: 'A repository exports repository, the tables a new round empties or keeps are declared as roundReset next to their owner; no shared list names a feature (#317).'
---

# 15. Repositories and the round reset register themselves (#317)

* **[E]** Decided by the owner (2026-11-20, #317): `src/server/db/repos/index.ts`,
  its test and the `DELETE` lines of `newRound` in `src/server/game/admin.ts`
  name no feature any more.
* **[V]** Repositories (main agent's proposal): a module in
  `src/server/db/repos/` exports `repository = { key, make } as const
  satisfies RepositoryModule` (`contract.ts`). `key` is the name on `Ctx`
  (`ctx.market`), `make(db)` builds the repository and its return type is the
  type of `ctx.<key>`: the interface, not the class (the classes are no longer
  exported). `scripts/gen-features.ts` writes the git-ignored
  `repositories.gen.ts` (`REPOSITORIES`, `[file, repository]` pairs); the type
  `Repositories` is derived from it, so every repository keeps its type
  without a line in a shared file. `assembleRepositories` (`index.ts`) throws
  when a key exists twice, naming both files; the guard is
  `src/server/db/repos/index.test.ts`.
* **[V]** The round reset: a file of `src/server` that owns tables exports
  `roundReset`, a list of steps (`src/server/db/round-reset.ts`):
  `{ order, clears: [tables], when? }` empties the tables with `DELETE FROM`
  in the order of the numbers (a table whose parent deletes it by cascade
  needs no entry; the referring table comes first where there is no cascade),
  and `{ keeps: [tables], when? }` says that a new round leaves them on
  purpose (accounts, settings, the round archive, the buddy list, the
  playtime). `when` takes the rules of the new round (the guilds are emptied
  only in a round with guilds off). The list is `src/server/round-reset.gen.ts`
  (`ROUND_RESETS`); `newRound` calls `clearRound(ctx.db, rules, ROUND_RESETS)`
  and keeps only what is not a table of a feature: the player loop (research,
  main planet, vacation, reports of the player, the new home planet).
  `src/server/db/round-reset.test.ts` checks the rules (a number or a table
  twice, a name that is no table of the schema);
  `src/server/game/round-reset.test.ts` writes one marked row into every table
  of the schema and runs a reset: the row of a table that is neither emptied
  nor declared as kept survives and fails the test, so a new table cannot be
  forgotten and no list has to be edited.
* **[V]** The orders are the ones of the old code, ten apart: planets 10,
  guilds 20 (guilds off) and their chats 30, fleets 40, debris 50, last
  targets 60, surveys 70, market 80, push jobs 90, attack union invites 100,
  achievements 110.
* **[E]** Row types (owner, 2026-12-01, #583, part 1): the types of the rows
  are generated from the migrated database, `src/server/db/schema.gen.ts`,
  one interface per table, written by `scripts/gen-features.ts`; the
  repositories read rows through typed getters instead of `as Row`, so a
  column the table does not have fails the type check („Property 'pw_hsh'
  does not exist on type 'UsersRow'“).
* **[V]** How it is built: `scripts/schema-types.ts` migrates a database in
  memory with every migration (`openDatabase(':memory:')`), reads `PRAGMA
  table_info` of each table and types each column by its declared type
  (every table is STRICT): INTEGER and REAL a number, TEXT a string, BLOB a
  `Uint8Array`; `| null` where the column has no NOT NULL (SQLite reports
  the key of a STRICT table and the row id as NOT NULL). The file is
  git-ignored like the other `.gen.ts` files, `Tables` maps every table to
  its interface. `getRow<R>(stmt, …)` and `allRows<R>(stmt, …)`
  (`repos/rows.ts`) read one row or all rows as `R`: a row of the schema,
  a part of one (`Pick<FleetShipsRow, 'key' | 'count'>`) or a shape built
  from them for a computed column (`FleetsRow & { at: number }`);
  `countOf` reads a `COUNT(*) AS n`. The casts of the fields
  (`r.id as string`) are gone where the column has that type; a cast that
  narrows a text to a union of the game (`r.state as Fleet['state']`) stays.
  `src/test/schema-types.test.ts` checks the types, the nullability and
  that every table has its interface.
* **[E]** (owner, 2026-12-01, the questions of #583) The generated types
  follow the declared type of SQLite plus overrides per column (0/1 flags
  as `0 | 1`, the columns of a closed list of values as that list); the
  generator reads a database in memory migrated with the real migrations.
  Parts 1 and 2 come before #480/#481.
* **[V]** The overrides: a file `<owner>.columns.ts` next to the module
  that writes the table (`src/server/db/repos/fleets.columns.ts`,
  `src/server/authenticator.columns.ts`, …) exports `columnTypes`, plain
  data (`ColumnTypes`, `repos/contract.ts`); `scripts/gen-features.ts`
  imports every such file before it writes. The schema has no lookup
  tables: the list of a column is its `CHECK (… IN (…))`, and
  `src/test/schema-types.test.ts` checks that every such column has an
  override equal to its list and that every override names a column of
  the schema; `fleets.recalled` is a flag without a CHECK and has one too.
  With them the casts of a text to a union of the game
  (`r.state as Fleet['state']`) are gone.
* **[V]** Part 2, the column maps (`src/server/db/repos/column-map.ts`): a
  `ColumnMap` names the table, the key of the upsert and the value each
  written column takes from the object of the game; it builds the INSERT
  with its column list and the upsert whose SET is every written column
  that is no key. `kept` columns are written by the insert and kept by an
  update (the creation, the place of a planet, the route of a fleet),
  `optional` ones only while the object has a value (the aim of a
  missile), `merge` gives an update of its own (debris and the daily
  amount of the marketplace add up), and `read` turns the row back into the
  object. `rowMap` is the map of a table whose object is its row. The maps
  of users, planets, fleets, attack unions, the score pass, the last
  targets, the market prices and amounts, debris, jump gates, position
  locks, message options, settings, suspensions and bot checks replace
  their hand-written upserts. `column-map.test.ts` checks every map
  against `PRAGMA table_info`: each column is written or named in
  `elsewhere` (`active_at` of users and planets, written by `markActive`),
  never both. The upserts with a condition stay written by hand: the
  devices of Web Push (only the own account), the login codes (a partial
  index), the progress and the streak of the rewards, the authenticator.

