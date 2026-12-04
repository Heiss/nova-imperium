---
type: log-entry
date: 2026-12-03T16:20
kind: Code
issues: [483]
---

#483 (owner, 2026-12-03), per-test times: the first unit run of the CI (the whole suite with coverage, or the selected tests, or all of them) writes the time of every test as JSON besides its normal output (`--reporter=default --reporter=json --outputFile.json`) and uploads it as the artifact `unit-times` for 14 days, also when a test fails. The log of a run gives a time per file only; the list of the slowest tests of 2026-12-03 had to be measured on a laptop. The second run in the other time zone writes no report. `src/test/ci-scope.test.ts` checks the three places and the artifact.
