---
type: Policy
title: Code checks as ratchets
description: The machine checks of #546 against short names, single-feature code in src/core and wide feature changes; ratchet files that may only shrink.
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
