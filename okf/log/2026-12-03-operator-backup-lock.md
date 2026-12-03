---
type: log-entry
date: 2026-12-03T18:00
kind: Decision and code
issues: [681, 677]
---

#681 (split from #677; owner, 2026-12-03, option A): `nova backup` against a running server took the copy and then compared its rows with the live database, so any game write in between made a good backup "differ". It now takes the write lock on a second, writing connection (`holdingWriteLock`, the one the startup backup uses) for the copy and the row counts of the source only, and runs the integrity check, the version and the row counts of the copy after the lock is released. A lock that is not free within the busy timeout is told ("The database is busy …") and nothing is written. Gate first: a write between the copy and the check made the backup refuse ("table users has 2 rows, the backup 1"); now the write waits for the lock. Lock time on generated data: 17 ms on 1.4 MB, 266 ms on 67 MB, 1.1 s on 398 MB ([SQLite](/data/sqlite.md)).
