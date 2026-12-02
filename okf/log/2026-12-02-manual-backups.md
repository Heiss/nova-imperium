---
type: log-entry
date: 2026-12-02T19:10
kind: Decision
issues: [657]
---

The owner decided that `nova backup` keeps every copy in `/data/backups`: manual backups accumulate and the operator removes them; only the copies before a migration stay limited to three ([SQLite](/data/sqlite.md)). The command names the count and size of its backups after each run, and the image smoke test of #657 checks the backups, their limit and a restore in the scratch image.
