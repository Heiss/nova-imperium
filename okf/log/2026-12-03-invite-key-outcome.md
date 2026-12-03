---
type: log-entry
date: 2026-12-03T23:30
kind: Code
issues: [551]
---

#551 Q32 (owner, 2026-12-03, Geklärt: close only the invitation gap): an invitation that was mailed is kept in the table of action keys as `{ ok, msg, mailed }` without its link (`unkept` of the reply, `mailed` in `STORED_FIELDS`), so a repeat of its key after a restart of the server makes no second invitation, revokes none and sends no second mail; before, the outcome had a link and stayed in memory only, and the repeat made a second invitation (the first link dead) and sent a second mail. The answer to such a repeat has no link, and the admin form shows none then (`src/client/features/admin.ts`). An invitation that was not mailed stays in memory only [V]: its link is all the admin has. The other gaps stay and are documented in the header of `src/server/http/action-keys.ts` and in [Server actions](/architecture/patterns/07-server-actions.md): reads with `data` answer again, a refusal of the limit or the brake did not run the action, so its repeat runs it once, the counters of the limit stay in memory, and an outcome above `MAX_OUTCOME` runs again. Tests: `src/server/http/action-keys.restart.test.ts` (invite, restart, repeat) and `action-keys.routes.test.ts`.
