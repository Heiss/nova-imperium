---
type: Policy
title: 'Budgets of speed and size'
description: 'The ratchets of the cost of a state build and of the size of the client bundle (budgets.json).'
---

# Budgets of speed and size

* **[E]** Two budgets as ratchets in the CI (#555, owner, 2026-12-01): the
  time of a state build of a fixed synthetic universe, and the size of the
  client bundle. A change worse than its budget turns the CI red; a budget
  may only fall, and raising it needs the owner.

* **[V]** Built (#555):
  * `budgets.json` holds the budgets. `state.plain` and `state.shown` are
    what one `stateFor` costs without and with a shown system of the
    Sternenkarte: statements prepared, statements run, and calls of
    `settle`/`settleR`. `state.ms` is the milliseconds of the fastest of 5
    builds with a shown system. `bundle` is the gzip size (zlib default
    level) of every `.js` and `.css` of `dist/public`, by its name without
    the hash of a chunk.
  * The universe is the one of the audit of 2026-11-28 (#480): 20 players
    with 9 planets each, no fleets, reports or chat; the user is the first
    player, the shown system `1:2`. The statement cache of the tests is off,
    as in the server.
  * `src/server/game/state-budget.test.ts` (part of the unit suite, so of
    the job „Lint, types, unit tests with coverage, build“) fails when a
    count is above its budget, and when the milliseconds are above 5 times
    their budget. The counts are the same on any machine; the time only
    gates with that wide margin. It prints the counts for `budgets.json`.
  * `node scripts/budgets.ts bundle` (in the same job, after `pnpm build`)
    fails a file more than 2 % above its budget, and a file without one.
    `node scripts/budgets.ts measure` prints the sizes for `budgets.json`.
  * `node scripts/budgets.ts ratchet HEAD^1` (pull requests only) fails
    when a value of `budgets.json` is above its value on the base. A new
    file of the bundle is fine while the bundle in total does not grow (a
    chunk split off `app.js`); a removed one is fine. The owner raises a
    budget with the label `owner-review`; the label reruns the workflow.
  * Lower is fine and needs nothing, as for the size ratchet of `main.ts`
    (#317 part 4): whoever lowers a value in `budgets.json` lowers it for
    every later change.
  * Values of 2026-12-01: state 1834 prepares / 1833 statements / 381
    settles, with a shown system 2652 / 2651 / 401; `ms` 40 (31 ms measured
    in the sandbox); `app.js` 179555 bytes gzip.
