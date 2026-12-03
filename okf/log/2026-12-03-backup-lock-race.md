---
type: log-entry
date: 2026-12-03T14:00
kind: Fix
issues: [677, 675]
---

#677 (found on #675): the startup backup of `openDatabase` ran outside the write lock of the migration, so a second process that migrated at the same time made a good start fail ("No good backup … table schema_migrations has 2 rows, the backup no") or left a copy named `nova.sqlite.v<N>.bak` that held version N+1. The write lock is now taken first, by a second connection to the file, and held through the decision, the copy, its check and the migration ([SQLite](/data/sqlite.md)). Gate first: a test injects the moment between the copy and its check and lets another connection (busy timeout 0) try to migrate, which must find the lock taken; before the fix it failed with the error of #675. The test "two connections migrating at once" no longer sleeps 300 ms, and its worker's check fails if it ever ran before the first connection committed. The operator command `backup` against a running server (same gap) is not changed here.
