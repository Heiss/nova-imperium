---
type: log-entry
date: 2026-12-01T01:30
kind: Code
issues: [552, 539]
---

#552 built with the owner's decision of 2026-12-01: tests no longer read the real clock or depend on the time zone. A lint rule refuses `Date.now()` and `new Date()` without an argument in test files and E2E specs (the specs read the real clock through `wallClock()` of `e2e/helpers.ts`), and the CI runs the unit suite once more with `TZ=Pacific/Kiritimati` and every test fixed at 2026-12-31 23:59 UTC. The test files that read the clock are converted, and so are four client tests that assumed a time zone near UTC and two upgrade tests that compared the clock of the test with the one of SQLite. With the fix of #539 reverted, the second run is red.
