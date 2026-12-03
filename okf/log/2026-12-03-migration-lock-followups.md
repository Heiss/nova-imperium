---
type: log-entry
date: 2026-12-03T15:00
kind: Fix
issues: [683, 682]
---

#683 (follow-ups of the review of #682): if the `ROLLBACK` of the connection that holds the migration lock failed, `lock.close()` was skipped and the error of the migration was lost; the `ROLLBACK` now has its own `try`, the connection is always closed and the first error is the one reported (gate first: a test lets the `ROLLBACK` throw, before the fix it got "rollback failed" instead of the migration error). The test "two connections migrating at once / lets the second wait …" did not prove that the worker waits (it may not be at `BEGIN IMMEDIATE` yet, and nothing observes it without a sleep); it is renamed for what it shows, and its comment names the test that proves the lock ([SQLite](/data/sqlite.md)). The wait of 5 s is not changed (whether it should scale with the file is [U]).
