---
type: Policy
title: Code checks as ratchets
description: The machine checks of #546 against short names, single-feature code in src/core, wide feature changes and the older patterns; ratchet files that may only shrink.
tags: [ci, lint, ratchet, names, boundaries]
status: draft
generated: { by: claude-code/web, at: 2026-12-01T03:00:00Z }
---

# Decisions

* **[E]** Owner, 2026-11-30, #546, before the first move of #542 and #543:
  names of at least 4 characters, folder names under `src/features/` and
  catalog keys too, as a ratchet; a file in `src/core` that only one
  feature imports is an error, with a ratchet list of today's cases; a
  feature imports only `src/core` and its own folder, `*.server.ts` never
  reaches the client, `*.client.ts` holds only browser code; a hint, not a
  gate, on a feature pull request that changes production files in many
  directories outside its feature's folder
  ([Boundaries](/architecture/patterns/11-boundaries.md)).

# Built (#546, part A)

* **[V]** A ratchet file lists today's findings per key, `<key> <count>`
  or `<key>` alone for one (`scripts/ratchet.ts`). The check is tight: a
  key has exactly the findings its line says, so a new finding fails and a
  removed one is taken off the list in the same change (`--write` lowers
  the file, never above a line). Against the base of the change (the CI
  passes `HEAD^1`, locally the merge base with `origin/main`) no line may
  be higher; a moved file keeps the line of its old path (git's rename
  detection). Only the owner raises a line. When a list is empty the check
  says so, and the rule becomes a hard error.
* **[E]** A raised line passes only with the label `owner-review` on the
  pull request, like #555 (owner, 2026-12-01, #546 question 3). **[V]** As
  built: the CI passes the labels of the pull request (`PR_LABELS`); the
  check then names each raise as allowed, and a finding above its line
  still fails. A push carries no labels: its raise passed the pull request
  already and counts as allowed.
* **[V]** Short names, `name-floors.txt` (`pnpm lint:names`,
  `scripts/name-ratchet.ts`): ESLint's `id-length` with a minimum of 4 and
  the exceptions `i`, `j`, `k` and `id`, over the files `eslint .` checks,
  tests and their helpers included, generated files (`*.gen.ts`) left out;
  and each folder under `src/features/` and `src/features/missions/` whose
  key is shorter than 4, as `src/features/<key>/`. **[E]** Property names
  are counted too (owner, 2026-12-01, #546 question 1; a change from the
  recommendation): the names a property is defined with, not its use
  (`record.ab`). On 2026-12-01: 39,346 findings in 1,396 lines, 23 of
  them short keys. The guard test
  `src/test/name-ratchet.test.ts` checks that the short keys of the
  checkout and of the list are the same.
* **[E]** Names fixed from outside are exempt (owner, 2026-12-02, #540,
  #546): the migrations `src/server/db/migrations/` are not checked, and
  an explicit allow-list file holds the property names that a shared
  contract (`sql` of a migration, `key` of `repos/contract.ts` and of the
  options contract), a stored database column (`due`), the wire format
  (`ok`, `msg`), a third-party API (nodemailer `to`) or the game's short
  type keys (`g`/`s`/`p`, `m`/`c`/`d`, `dep`/`arr`/`ret`) prescribe. The
  allow-list is a ratchet in the other direction: a new entry needs the
  label `owner-review`. Computed keys (`['key']`) that only dodge the
  check are reverted. Property names the author chooses still count.
* **[E]** The loop adds a name to the allow-list itself when it is shown
  to be fixed from outside: a stored column, a key of the wire format, a
  field of an existing game type, a contract or a third-party API; the
  pull request names the source and carries `owner-review`, so that each
  addition stays visible. A name the author chooses never goes on the list
  and is renamed (owner, 2026-12-03, #546). Added that way: `tag`
  (`guilds.tag`, `GuildProfile`), `toC` (Fleet), `url` (Fetch `Request`);
  renamed: `t` (`setClock()`), `tab` (`activeTab`), `add` (`addReport`).
* **[V]** Core files of one feature, `core-single-use.txt`
  (`pnpm lint:core`, `scripts/core-single-use.ts`): a file of `src/core`,
  no test and not generated, that exactly one feature
  (`src/features/<key>/` or `src/features/missions/<key>/`) imports, in the
  import graph of `dependency-cruiser` with type-only imports; tests and
  the imports of the core, the server and the browser do not count, as in
  [pattern 1](/architecture/patterns/01-catalog.md) a rule stays with its
  entry until a second one needs it. On 2026-12-01: 14 files. Read
  strictly, „only one feature imports“ (no other importer at all) found
  none. It runs as its own script, not inside `pnpm lint:deps`, because it
  needs the base.
* **[V]** Boundaries (`.dependency-cruiser.cjs`, `pnpm lint:deps`): the
  rules `feature-not-feature`, `feature-stays-pure`,
  `server-parts-on-server` and `server-not-client` were there; new are
  `client-parts-browser-only` (a `*.client.ts` part imports no server code
  and no `*.server.ts` part) and `client-parts-in-browser` (only
  `src/client`, other client parts and tests import a `*.client.ts` part).
  No `*.client.ts` file exists yet (#542).
* **[V]** The width of a change (`scripts/change-width.ts`, step „Width of
  the change (a hint)“ of „Detect changes“ in a pull request): a pull
  request that changes a feature folder and production files (`src/`
  without tests) in more than 4 directories outside its feature folders
  gets a warning of GitHub Actions and a line in the summary of the job,
  never a failure; the limit is `LIMIT` in the script. A warning instead of
  a comment on the pull request: a comment would need write access in a
  job that runs the code of the pull request.
* **[V]** `pnpm check` runs `lint:names` and `lint:core`; the CI runs both
  in the job „Lint, types, unit tests with coverage, build“ against
  `HEAD^1`.

# Built (#546, part B): the older patterns

* **[E]** Owner, 2026-11-30, #546: the older patterns are checked in the CI
  too, as ratchets where today's code has findings; every page in
  `okf/architecture/patterns/` names under „Checked by“ the checks that
  hold it, and a meta-test fails when a named check file does not exist.
  Pattern 7 is held by the guard of #544, patterns 10 to 16 by their
  existing checks.
* **[E]** No value in the text of SQL (owner, 2026-12-04, #720): every value
  reaches SQL through a `?` placeholder of a prepared statement.
  `scripts/sql-text.ts` (`pnpm lint:sql`, in `pnpm check` and the CI) reads
  `src/server` (the repositories and the migrations included, no test) and
  refuses a template literal handed to `.prepare(` or `.exec(` whose `${…}`
  part is not a constant of the code. **[V]** A constant is a `const` of the
  file or the function bound to text, a number, or a template or sum of such;
  any other part needs a comment `// sql-constant: <why>` in its statement.
  No ratchet: the finding count is zero (`src/test/sql-text.test.ts` tests
  the forms and the repository). **[U]** A statement whose whole text is a
  variable (`prepare(sql)`) is not read yet; the statement cache of #699 and
  its text count (`budgets.json`, `sql.texts`) bound it for now.
* **[V]** `scripts/pattern-checks.ts` (`pnpm lint:patterns`, in
  `pnpm check` and in the CI against `HEAD^1`): one pass of the TypeScript
  parser over the production files of `src/` (no tests, no `src/test/`, no
  generated files, not `src/server/test-helpers.ts`), for pattern 2 the
  Svelte files of `src/` too. A ratchet file per pattern in `ratchets/`,
  today's findings per file:
  * 2, texts (`ratchets/pattern-02-texts.txt`, 992 in 210 files): a string
    or template part with a German letter or a German function word
    (`der`, `die`, `und`, `nicht`, `ist`, `ein`, `mit`, …, lower case,
    whole words) outside `*.de.ts`, `*-texts.ts`, `src/core/lexicon/` and
    the migrations `src/server/db/migrations/`. **[E]** Migrations are
    exempt like in pattern 8: they are frozen and match stored data as it
    was written, e.g. the report titles of #578 (owner, 2026-12-02).
    A capitalised German word alone is not recognised. **[E]** The Svelte
    files count too (owner, 2026-12-01, #546 question 6): their texts,
    attribute values and the strings of their scripts, parsed with
    `svelte/compiler`; no comment and no module name.
  * 3, economy (`ratchets/pattern-03-economy.txt`, 14 in 5 files): an
    assignment, `++`/`--` or `Object.assign` on `x.res`, `x.res.m` or
    `x.res[k]` outside `src/core/economy.ts` and `src/core/settle.ts`
    (owner, 2026-12-01, #546 question 7). A write through another name of
    the stock is not recognised. The booking of every change of a stock is
    #575 (Production, Pricing and Stock as bounded contexts); [V] once the
    Stock context is built, the check counts the writes outside it.
  * 4, missions (`ratchets/pattern-04-missions.txt`, 5 in 3 files):
    `switch` on `mission` or a comparison of `mission` with a string
    outside `src/features/missions/`.
  * 5, battle (`ratchets/pattern-05-battle.txt`, 2 in
    `src/core/battle.ts`): `Math.random` in `src/core` and `src/features`.
  * 6, places (`ratchets/pattern-06-places.txt`, none): outside
    `src/core/place.ts`, `.split('_')`, a template with two `_` between
    its parts, or a regular expression with `\d` and `_`. The ids are
    `p1_2_3`, `m…`, `d…`, so the `.split(':')` of the decision would never
    match.
  * 8, store (`ratchets/pattern-08-store.txt`, 166 in 20 files): `ctx.db`
    and `.prepare(` outside the repositories `src/server/db/repos/` and
    the migrations `src/server/db/migrations/` (owner, 2026-12-01, #546
    question 9); the rest of `src/server/db/`, `database.ts` too, is
    checked.
* **[V]** Every numbered pattern page ends with the section
  „Checked by“; `src/test/pattern-pages.test.ts` checks that each page
  has it, names at least one file, that every named file exists, and that
  the pages of patterns 2, 3, 4, 5, 6 and 8 name their ratchet. Page 7
  names the guard of #544 as not built yet.


* **[V]** The feature pages without the section „Abuse potential“ are a ratchet too (`scripts/abuse-review.ts`, `ratchets/abuse-review.txt`; owner, 2026-12-05, [Abuse review](/ops/abuse-review.md)).
