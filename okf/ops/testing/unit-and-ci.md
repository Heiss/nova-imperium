---
type: Policy
title: 'Rules and CI runs'
description: 'The rules of muffelblog this project follows, which pushes run the full suite, unit tests first, and the property tests of the migrations.'
---

# Rules and CI runs

* **[E]** The rules of muffelblog apply (round 1: "exactly muffelblog, at
  once"): only a green "CI Gate" goes to review. No test is skipped or
  disabled to make the CI green.

* **[E]** Every push to `main` and `hotfix/**` runs the full suite, except
  an expensive job that already succeeded on the identical tree in the pull
  request the push merged (owner, 2026-11-21, #342, [Proofs of a push
  run](/ops/testing/push-proofs.md)), and except the mutation jobs of a
  push to `main`, which never run there: the nightly run tests `main`
  (owner, 2026-11-26, #370, 195a, 200a); a pull request runs what its changes
  need (owner, 2026-11-12): a change of
  documentation only (`okf/`, `docs/`, `changes/`, `website/`, Markdown
  at the top level) skips the code checks (lint, unit, E2E and mutation
  tests); the Docker image, Trivy and the Compose stack with the upgrade
  test run only when the pull request changes one of
  `Dockerfile`, `.dockerignore`, `compose*.yaml`, `docker/`, `package.json`,
  `pnpm-lock.yaml`, `.node-version`, `src/server/db/`, the server start
  (`main.ts`, `server.ts`, `config.ts`, `cli.ts`, `maintenance.ts` in
  `src/server/`) or `.github/workflows/ci.yml` – game code
  alone (for example `src/server/game/`) does not build the image – and
  always in a pull request into `hotfix/**`
  (job „Detect changes“ in `.github/workflows/ci.yml`). Until #387 they also
  ran in a release pull request, in that of `main` only in its full run
  (#147); since #387 a release pull request runs no unit tests, E2E,
  mutation, image or website (it changes only the metadata files). This replaces
  the earlier rule of round 1 that the whole suite runs on every pull
  request. The mutation tests run in a pull request only when it changes
  what they test (#146, below), and then only for the files it changes
  (#309, below).

* **[E]** A pull request into `main` whose head does not contain the base
  commit of its event fails in „Detect changes“, before any expensive job
  (owner, 2026-11-27, #431, 203b and 205a): `git merge-base --is-ancestor
  <base> <head>` with the base and the head commit of the `pull_request`
  event, not the merge commit. The error says how to fix it: `git fetch
  origin && git merge origin/main`, then push. Why: the strict ruleset of
  `main` needs an up-to-date branch before the merge, so such a head would
  run its CI again after the update (#417: up to 170 minutes a run).
  **[V]** (#431): the checkout of „Detect changes“ has the whole history,
  and an error of the check (exit code other than 0 or 1) fails it too;
  pull requests into `hotfix/**` and release pull requests (`release/*`)
  keep their own rules; a run started before `main` moved compares with
  the base of its own event; pull requests of Dependabot and Renovate are
  included. Tests: `src/test/ci-release.test.ts`. The loop rule stays: `main`
  is merged into a branch only when it is the next to merge, on a conflict,
  or when it needs code from `main`, for pull requests nobody pushes to;
  whoever pushes takes in `main` first.
* **[E]** Unit tests with Vitest; tests come first for new logic and check
  behavior, not markup.

* **[E]** Property-based upgrade tests of every migration on generated data
  (fast-check), and an own upgrade test for every migration that changes
  existing tables or data; see [SQLite storage](/data/sqlite.md).

## Tests without the real clock (#552)

* **[E]** Tests do not depend on the real clock or the time zone of the
  machine (owner, 2026-12-01, #552, after `main` was red from the first of
  December in Berlin, #539): a lint rule refuses `Date.now()` and `new
  Date()` without an argument in test files (the time comes through the
  injected clock or a fixed value), and the CI runs the unit suite once more
  in another time zone with a fixed date at a month and year boundary.
* **[V]** As built:
  * `no-restricted-syntax` in `eslint.config.js` for `**/*.test.ts` and the
    files at the top of `e2e/`. The E2E server and the browser run on the
    real clock: the specs read it through `wallClock()` and `browserClock()`
    of `e2e/helpers.ts`, the one place allowed to. `e2e/seed/` is no test,
    it writes the database of the running server on its clock, and is left
    out.
  * `src/test/fixed-clock.ts`, a setup file of `vitest.config.ts`: with
    `NOVA_TEST_NOW` (an ISO time) every test starts at that time
    (`vi.setSystemTime`); without it nothing changes. The job „Lint, types,
    unit tests with coverage, build“ runs `pnpm test` once more with
    `TZ=Pacific/Kiritimati` (UTC+14) and `NOVA_TEST_NOW=2026-12-31T23:59:00Z`,
    which is already 1 January in Berlin.
  * The date is faked only in the test process: a script a test starts
    reads the real clock, so such a test passes the time on (`RELEASE_NOW` of
    `scripts/changelog.ts`, #539; `release-guards.test.ts` too). A migration
    that dates a row with `strftime('%s', 'now')` is checked against the
    clock of SQLite (`sqliteNow` of `src/test/migrations.ts`).
  * A view that shows the browser's local date is tested with a time of the
    local day (`new Date(2026, 10, 1, 12).getTime()`), so the test holds in
    every time zone.

# The pull request in about five minutes (#655, #610)

* **[E]** Owner, 2026-12-02, #655 (replaces #387 on these points): a pull
  request runs lint, types and build; the unit tests its changes reach; an E2E
  smoke test and the specs of the touched areas; secrets and the fast
  security checks; CodeQL beside them. Everything runs at night (the whole
  unit suite with coverage, the whole E2E suite, the image with the upgrade
  test, mutation, the migration tests) and in the release pull request when
  no complete night run exists for it. The target is about 5 minutes.
* **[V]** Unit tests: `node scripts/ci-scope.ts unit <base>` (the tables in
  `ci-scope.json`). A test runs when the import graph of
  dependency-cruiser (static, dynamic imports and type imports included, so
  more than `vitest related`) leads from a changed file to it. Four tables:
  `everything` (a change of `src/core`, the database, the configuration, the
  test setup, the tool chain, the generators runs all tests), `always` (tests
  that read the tree by fs, git or a dynamic import: the meta tests, the
  workflow tests, run on every pull request), `reads` (tests that run for the
  globs they read) and `isolated` (fs only on a temporary folder of their own).
  `src/test/ci-scope.test.ts` fails when a test that uses fs, a process or
  a dynamic import (it or a helper in `src/test`, `scripts`, `e2e`) is in none
  of them, when a test is reached by no source file, and when an entry names
  nothing. The base is the base of the pull request; a missing or shallow
  base, an error or a path of `everything` runs everything, never nothing.
  The coverage thresholds (90 / 85) are measured on the whole suite, at night,
  in a push without a proof and into a hotfix branch (owner, 2026-12-02,
  #655: „the whole unit suite with coverage“ is the night's).
* **[V]** Two Vitest projects (#483, D5; owner, 2026-12-03): the test files of
  `vitest-isolated.txt` run each in a worker of their own with fresh modules
  (project `isolated`), all others share their worker and its modules
  (`isolate: false`, project `shared`), which saves loading the same modules
  for each of about 600 files. A file belongs on the list when it replaces a
  module (`vi.mock`, `vi.doMock`, `vi.hoisted`; `src/test/vitest-isolation.test.ts`
  finds every such file in the syntax tree and fails for one that is missing, for
  a line that names no file, and for a file that would run in none or both
  projects) or when it keeps state that the next file sees (listed with the
  reason; found by running the suite without isolation and in a random order).
  Stryker runs as one project (`vitest.stryker.config.ts`, from
  `vitest.base.ts`). `unit-nightly.yml` (04:23 UTC) runs the `shared` project
  with the files in a random order and prints the seed; a file that fails
  there is moved to the list. It shuffles the order of the files only, not of
  the tests inside a file: some files rely on their own order (a second test
  that uses what the first wrote).
* **[V]** The second unit run in another time zone (#552) runs the same
  selection.
* **[V]** Where the time goes (measured, #610, 2026-12-01): the E2E parts
  (8 to 10 minutes each), then lint, types, tests and build (3 to 4 minutes),
  and the waiting for a runner. The selection takes the parts away from the
  pull request; `scripts/ci-timing.ts` measures the wall time, the longest
  wait for a runner and the runner minutes of a run, and the workflow
  `ci-time.yml` compares the median of the last ten green pull request
  runs with the budget of six minutes [V] in `budgets.json` (`ciTime.prMinutes`, a ratchet: only the owner raises it) every day.
* **[V]** The night: `ci.yml` 01:07, `mutation.yml` 02:23 and
  `migrations-nightly.yml` 03:41 UTC, one after the other (#610), and `unit-nightly.yml` 04:23 UTC (#483, D5: the shared unit tests in a random order of the files; it counts for the night proof and the loop like the others). A red night
  run of `ci.yml` or the migration tests starts `night-culprit.yml`
  (`scripts/night-culprit.ts`): it halves the merges since the last green night
  run, runs only the tests that failed at each step, and opens or updates one
  issue naming the pull request. It only reports; it pushes, reverts and
  quarantines nothing.
* **[V]** #610: the small jobs „Secrets and dependencies“, „Workflow lint“ and
  „ReDoS lint“ are one job (`static` in `ci.yml`: one runner, one checkout,
  one install); CodeQL and the website stay their own (the website's proof
  says that it was built). `flaky-report.yml` (Mondays) reads the runs of
  `ci.yml` that needed another attempt and then succeeded, and writes one
  table with the test files into the job summary and one issue
  (`scripts/flaky-report.ts`); it changes nothing else (report only).
