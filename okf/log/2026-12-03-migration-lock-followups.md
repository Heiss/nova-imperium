---
type: log-entry
date: 2026-12-03T16:00
kind: Fix
issues: [683, 677]
---

Follow-ups of the review of #682 (#677), gate first: a failing `ROLLBACK` of the lock connection no longer hides the error that made the open fail and no longer skips `lock.close()` (test: `ROLLBACK` made to fail, the first error is told and another connection gets the lock). The test "two connections migrating at once" now says what it proves: the worker's `BEGIN IMMEDIATE` is announced before the first connection commits (its messages are queued, so none is lost), and the worker copies and checks only after the commit. Whether the wait of a second process should grow with the size of the file stays [U] ([SQLite](/data/sqlite.md)).
