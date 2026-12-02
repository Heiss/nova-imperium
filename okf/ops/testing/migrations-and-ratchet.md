---
type: Policy
title: 'Append-only migrations and the dropped size ratchet'
description: 'The job that keeps migrations append-only; the size ratchet of src/client/main.ts is dropped (owner, 2026-12-02).'
---

# Append-only migrations and the dropped size ratchet

* **[E]** Migrations are append-only: the job "Migrations append-only"
  compares `MIGRATIONS` with the base of the pull request (or the previous
  tip of `main` on a push) and blocks when a released migration was moved,
  removed or changed, whitespace included, or when its ID changed (#213),
  and the same against the last release tag. It also blocks a list that is
  not in strict order of valid IDs and a new migration with an ID older
  than the newest migration of the last release, the newest CalVer tag of
  all refs (owner, 2026-11-16); unreleased migrations may be merged in any
  order. On a hotfix branch it blocks every new migration (O19). It reads
  the migrations from their files (`src/server/db/migrations/`) and older
  layouts of a base from `schema.ts`. `pnpm check` runs the same gate
  offline against the local `origin/main` (`pnpm check:migrations`; a
  warning without `origin/main`), so a changed migration of `main` fails
  before the push (owner, 2026-11-16). It runs
  for every change. A schema
  snapshot (`src/server/db/schema.snapshot.sql`) shows the resulting schema in
  the review. See [SQLite storage](/data/sqlite.md).

* **[E]** Size ratchet of `src/client/main.ts` (#242, owner, 2026-11-16;
  form of 2026-11-19, #317 part 4): `main.ts` must not have more lines than on
  its base. **Dropped by the owner on 2026-12-02 (#546)**: the script, the CI
  step and `pnpm lint:size` are gone, and `main.ts` is limited by the review
  only. `scripts/size-ratchet.ts` stays as the home of what the other ratchets
  share (the commit a change is measured against, `baseOf`, a git command, the
  command line of a check); every other ratchet and budget is kept.
