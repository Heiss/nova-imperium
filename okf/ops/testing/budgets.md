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

* **[E]** The answers to the questions of the build (#555, owner,
  2026-12-01): raising a budget needs the label `owner-review`; lowering
  needs nothing; the time budget is 40 ms, the median of 5 runs; the bundle
  budget holds every `.js` and `.css` file, +2 % gzip; and a second,
  heavier universe as well, with fleets, reports and chat, the parts the
  audit did not measure, with budgets of its own (sizes [V], by the loop).

* **[V]** Built (#555):
  * `budgets.json` holds the budgets. `state.plain` and `state.shown` are
    what one `stateFor` costs without and with a shown system of the
    Sternenkarte: statements prepared, statements run, and calls of
    `settle`/`settleR`; `state.heavy` the same, with a shown system, in the
    heavier universe. `state.ms` and `state.heavyMs` are the median of 5
    builds with a shown system, in milliseconds. `bundle` is the gzip size (zlib default
    level) of every `.js` and `.css` of `dist/public`, by its name without
    the hash of a chunk.
  * The universe is the one of the audit of 2026-11-28 (#480): 20 players
    with 9 planets each, no fleets, reports or chat; the user is the first
    player, the shown system `1:2`. The statement cache of the tests is off,
    as in the server. The heavier universe adds [V]: a guild of the first
    10 players (the first one founded it) with 200 chat messages, 5
    transports of every player in flight to the next player's first
    planet, 50 reports of the first player and 100 private messages
    between him and the others.
  * `src/server/game/state-budget.test.ts` (part of the unit suite, so of
    the job „Lint, types, unit tests with coverage, build“) fails when a
    count is above its budget, and when a median is above 5 times its
    budget. The counts are the same on any machine; the time only
    gates with that wide margin. It prints the counts for `budgets.json`.
  * `image` (#484; owner, 2026-12-03): `fullBytes` is the compressed size of the
    four layers of the runtime image, `updateBytes` the compressed bytes that a
    release changes against the last one when only the application and
    Debian's libraries change. `scripts/image-layers.ts` checks them with 10 %
    above the value (and an update of at most 15 MB); see
    [Docker](/architecture/docker.md). Values of 2026-12-03, measured on a
    build in the sandbox: 58,944,095 bytes in 5 layers (16 layers and
    104,148,826 bytes before), an update of the code 1,071,915 bytes,
    with the libraries 3,629,256.
  * `sql.texts` is the number of distinct SQL texts that the repositories
    prepare in a fixed session (a login, looks, orders, a demolition, a claim,
    a tick and the state of 3 players): `src/server/db/repos/sql-texts.test.ts`
    (#699; owner, 2026-12-03: the cache of the statements by text stays on the
    condition that a check counts the texts and bounds their growth). The count
    is exact, so more and fewer are red, and the test also fails when a session
    of 2 players and one of 8 prepare different texts, which a text built per
    input would do. A ratchet like the others: only the owner raises it.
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
    settles, with a shown system 2652 / 2651 / 401, in the heavier universe
    2944 / 2943 / 401; `ms` 40 (31 ms measured in the sandbox), `heavyMs`
    60 [V] (32 to 40 ms measured, the higher under load); `app.js` 179555
    bytes gzip.
