---
type: log-entry
date: 2026-12-04T23:19
kind: Code
issues: [480, 481]
---

#480, slice D7 (owner, 2026-11-28; the last open one after D1 to D5): the SQL that the state and action paths ran through `ctx.db` outside the repositories moves into repositories, so a statement is kept like all others. New: `achievements` (progress, claims, the streak and its claim; was game/achievements.ts, 8 statements), `totp` (the authenticator row; was authenticator.ts) and `pushOff` (the switched-off push kinds; was push-options.ts). Added to existing ones: `playtime` (the journal and audit counts and the first journal action, was game/playtime.ts) and `fleets.flightsAt` (was game/abandon.ts). Sealing and opening of the TOTP secret stay with the caller. No change of behaviour: the SQL is the same text. The prepares of a state build in `budgets.json` fall from 5 to 0 (the ratchet only goes down) and the ratchet of pattern 8 loses the 4 files and their 36 accesses. Not moved (not on the state or action path, left to #481): the admin diagnostics (`game/diagnostics.ts`), `scores.ts`, the accounts, passkeys, operator and web-push modules.
