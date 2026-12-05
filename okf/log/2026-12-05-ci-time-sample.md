---
type: log-entry
date: 2026-12-05T17:30
kind: Code
issues: [655, 788]
---

The check of the pull request CI time (#655) judged the median of the last 10 green pull request runs, which on the day of release 26.12.1 held the release run (217 minutes, the complete mutation run by design) and two runs that waited 83 and 90 minutes for a runner behind its 12 shards (#788): median 9.6 minutes against the budget of 6. `scripts/ci-timing.ts check` now leaves out the release pull request (`release/main`) and every run whose slowest job waited more than 10 minutes for a runner, and its log says how many it left out; the budget stays at 6 minutes ([V], only the owner raises it). The rule is the pure function `measured` with a test in `src/test/ci-timing.test.ts`. Open point: without those runs the median of the sample was still 6.6 minutes, so the budget is near its limit on its own; the owner decides whether to work on the time or on the budget.
