---
type: Policy
title: 'Risks'
description: 'What is unverified about the CI workflows and the cost of the mutation tests.'
---

# Risks

* **[U]** The CI workflows were written after muffelblog and checked locally
  step by step (lint, types, tests, coverage, Stryker, Playwright, image
  build, Compose stack with smoke test, gitleaks); the first run on GitHub is
  the proof.

* Mutation tests take minutes; the partial run of the changed files keeps
  pull requests fast, and a push to `main` runs none since #370. Stryker's incremental mode only notices changes in
  mutated files and tests, not in helpers or configuration; the complete
  nightly run catches what it misses.

## Estimating and reporting changes

* **[V]** Inspect the existing entry points and what can be reused before
  quoting a range. Separate the first working code, review and regression
  work, and CI turnaround. Report each as it is verified.
* **[V]** A passing desktop flow says little about reaching controls on a
  phone. For interactive changes, keep a browser regression for the actual
  user task, including focus and actions at the supported widths.
* **[V]** Changed-file mutation runs can still take hours when static
  mutants repeatedly run multiple test suites. Use the configured set and
  measured progress when discussing delivery time. See the
  [union-planning review](/log/2026-11-29-union-planning-review.md).
