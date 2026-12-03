---
type: log-entry
date: 2026-12-03T16:00
kind: Code
issues: [480, 555]
---

The settings are read once and kept until one is written (#480, D5): a state build asked for them 134 times (`setting` and `universe`). A write through the repository (`saveUniverse`, `putSettings`) drops what is kept; settings are never kept while a transaction is open, whose writes may still be rolled back. A write of another connection (the `nova` CLI, the seed of the E2E tests) is noticed by `PRAGMA data_version`, which changes only for the commits of other connections: `noticeOtherWriters` runs at the start of each request and of each beat of the clock and drops what is kept when it changed. `announceUpdate` writes through the repository now (it ran its own SQL on `settings`, which would have left a stale copy). In the budget of a state build (#555) the statements run fall from 1095 to 962 (no shown system), 1913 to 1779 (shown system) and 2205 to 2071 (heavier universe); prepares and settles are unchanged.
