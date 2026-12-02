---
type: log-entry
date: 2026-12-02T04:00
kind: Decision
issues: [594]
---

#594 part 3a (owner, 2026-12-01: the operator commands the image without a shell needs): `nova version`, `whoami`, `config check`, `health [--cmdline]`, `backup`, `db check`, `migrations status` and `stats` (`src/server/operator.ts`, routed first in `src/server/cli.ts`). They work on the files and the settings, open the database read-only and run no migration, so they also work while the server is stopped; each writes an audit entry `source: operator` where the database has the table, else a note [V]. The account commands (`user show|suspend|unsuspend|logout-all`, `password-link`) and the exports (`errors export`, `audit export`) are part 3b ([Docker](/architecture/docker.md)).
