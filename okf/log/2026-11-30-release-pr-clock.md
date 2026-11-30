---
type: log-entry
date: 2026-11-30T23:25
kind: Fix
issues: [537]
---

The tests of `scripts/release-pr.sh` (`src/test/release-pr.test.ts`) depended on the clock. Their fixtures are releases of November 2026, but `nextVersion` takes the month in Europe/Berlin. From 2026-11-30 23:00 UTC, which is already December in Berlin, the next version became 26.12.0 instead of 26.11.x, and two tests failed on `main` and in every pull request (first seen on #537). `scripts/changelog.ts` now reads the release time from `RELEASE_NOW` (an ISO time) when it is set, and the tests set it to a day in November. Without the variable the script works as before ([Release loop](/ops/loop.md)).
