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
* **[E]** The deletion of an account (owner, 2026-12-01, #578): every table
  declares what the deletion of an account does to it, in its module, like
  the round reset (`cascade | setNull | deleteWhere | keepUntilRoundEnd |
  keepUntilPurge | keepAnonymised`); a test seeds a row of the account in every table of the
  schema, deletes it and fails with „table X still holds a row of the
  deleted account; declare accountDeletion in its module“. Every report
  that names a player stores the ids of the players it names
  (`participants`); the deletion finds reports only by them, never by a
  title or a name.
* **[V]** `keepUntilPurge` (#540, #578): the rows stay with the account in
  them until a purge by age removes them; the schema test exempts such a
  table like one that is `keepUntilRoundEnd`. Used by the cases of the
  account watch: an open case is anonymised at once (`forgetAccount`), a
  closed one keeps the id until it is purged 30 days after its closing
  (owner, 2026-12-02: open cases only).
* **[V]** As built (#578): a file of `src/server` exports `accountDeletion`,
  a list of `{ table, how, why, holds? }` (`src/server/db/account-deletion.ts`);
  `deleteWhere` adds `order` and `where` (SQL with `@id`, `@name`,
  `@email`), `setNull` optional `columns` without a foreign key; `holds`
  names the columns that hold a player without a foreign key (`id`, `name`,
  `email`, or `participants` in a JSON body). The list is
  `src/server/account-deletion.gen.ts` (`ACCOUNT_DELETIONS`);
  `removeAccount` (`src/server/delete-account.ts`) turns the fleets of
  others to the account's planets home by the core rule (`turnHomeAt`), runs
  `runDeletion` (the deletions by their order, then the columns set to NULL)
  and deletes the account; it names no table. Orders: push jobs of the
  reports 5, reports 10, guilds 20, invitations 30, audit 40, last targets
  50, mail queue 60, passkey challenges 70.
  `src/server/delete-account.schema.test.ts` seeds a marked row in every
  table twice, once linked to the deleted account and once linked to the
  other player with only the `holds` columns naming it, and requires that
  no row still holds the account unless its table is `keepUntilRoundEnd`
  (today `score_pass`), and that every table of the schema is declared
  once. `ReportInput` requires `participants` (`[]` for a report that names
  nobody else); the context of the tests refuses a report that names a
  player besides its recipient without them in `participants`
  (`src/server/test-helpers.ts`), so a producer that forgets one fails its
  own tests.
* **[V]** A new kind of report that names a player (review of #590, coordinator,
  2026-12-02): the context of the tests (`src/server/test-helpers.ts`) runs
  every report a test writes through the backfill of the reports stored before
  #578 (migration `20261201T0800-report-participants`, inside a savepoint that
  is rolled back) and fails when a player the report names would not be among
  the participants it gives. A kind that never existed before #578 has no
  stored report to find, but the guard cannot know that: the author adds the
  title to `NEW_REPORT_KINDS` in `test-helpers.ts`; the migration of #578
  itself is not changed once it is on main.
* **[V]** The admin's server messages (#590, coordinator for the owner,
  2026-12-01): their text is the admin's free text, so it names a player by
  the name only and has no `participants`. `removeAccount` replaces the
  deleted player's name, as it was at the deletion, by the rule of the names
  (`nameKey`, #618: „anna“ and „ANNA“ are „Anna“ [V]) and as a whole word
  (no letter, digit or `_` right before or after it), by
  „Gelöschter Spieler“ in every report titled „Servernachricht“ and in every
  push of one still waiting (`src/server/announcements.ts`). The guard of the
  tests lets a server message name a player.

## Checked by

* `src/server/db/repos/index.test.ts`, `src/server/db/round-reset.test.ts` and `src/server/game/round-reset.test.ts`: the repositories and the round reset.
