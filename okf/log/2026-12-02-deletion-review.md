---
type: log-entry
date: 2026-12-02T11:50
kind: Fix
issues: [590, 578, 618]
---

Review of #590 (#578): the deleted name in the admin's server messages is now matched by the rule of the names (`nameKey`, #618) instead of case-sensitively [V], in the stored reports and in the pushes still waiting (every server message is read, the match is by folded clusters of letters, `src/server/announcements.ts`); the existing tests that expected „anna“ to stay now expect it to go. The refusal „Der eingegebene Name stimmt nicht mit dem Spieler überein.“ of the admin deletion is marked [V] in the code and in `okf/features/admin.md`.
