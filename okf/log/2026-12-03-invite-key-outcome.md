---
type: log-entry
date: 2026-12-03T23:30
kind: Code
issues: [551]
---

#551 Q32 [V], prepared (no owner decision yet): an invitation that was mailed is kept in the table of action keys as `{ ok, msg, mailed }` without its link (`unkept` of the reply, `mailed` in `STORED_FIELDS`), so a repeat of its key after a restart of the server makes no second invitation, revokes none and sends no second mail; before, the outcome had a link and stayed in memory only, and the repeat made a second invitation (the first link dead) and sent a second mail. The answer to such a repeat has no link, and the admin form shows none then (`src/client/features/admin.ts`). An invitation that was not mailed stays in memory only: its link is all the admin has. Tests: `src/server/http/action-keys.restart.test.ts` (invite, restart, repeat) and `action-keys.routes.test.ts`.
