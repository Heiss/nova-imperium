---
type: log-entry
date: 2026-12-02T05:00
kind: Decision
issues: [594]
---

#594 part 3b (owner, 2026-12-01): the account commands and the exports of `nova` for an image without a shell: `user show|suspend|unsuspend|logout-all <name>`, `password-link <name>`, `errors export [--days N]` and `audit export [--days N]` (`src/server/operator-accounts.ts`). Each is audited as `source: operator` (a suspension under the action names `ban` / `unban` of the panel, so the audit filter finds it); no token is in an entry; the operator may manage admin accounts, which the panel refuses; a link of `password-link` is made once a minute and never mailed [V]; exports go into `/data/exports` as 0600 files and are never overwritten [V] ([Docker](/architecture/docker.md)).
